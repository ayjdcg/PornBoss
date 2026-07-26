package mpv

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

const (
	markerScriptName  = "pornboss_marker.lua"
	defaultMarkerNote = "标记"
)

// Kept as a Go string (not go:embed) so the script ships with the binary
// without depending on embed file discovery quirks on Windows.
const pornbossMarkerLua = `local options = {
    api_base = "http://127.0.0.1:17654",
    video_id = "0",
    note = "标记",
}

require("mp.options").read_options(options, "pornboss_marker")

local utils = require("mp.utils")
local busy = false

local function trim(s)
    return (tostring(s or ""):gsub("^%s+", ""):gsub("%s+$", ""))
end

local function format_time(sec)
    sec = math.floor((tonumber(sec) or 0) + 0.5)
    if sec < 0 then
        sec = 0
    end
    local h = math.floor(sec / 3600)
    local m = math.floor((sec % 3600) / 60)
    local s = sec % 60
    if h > 0 then
        return string.format("%d:%02d:%02d", h, m, s)
    end
    return string.format("%d:%02d", m, s)
end

local function json_string(value)
    local text = tostring(value or "")
    text = text:gsub("\\", "\\\\")
    text = text:gsub('"', '\\"')
    text = text:gsub("\n", "\\n")
    text = text:gsub("\r", "\\r")
    return '"' .. text .. '"'
end

local function mark_at_current()
    if busy then
        return
    end

    local video_id = tonumber(options.video_id) or 0
    if video_id <= 0 then
        mp.osd_message("无法打点：未绑定视频", 2)
        return
    end

    local time_pos = mp.get_property_number("time-pos")
    if time_pos == nil then
        mp.osd_message("无法打点：无播放进度", 2)
        return
    end

    local api_base = trim(options.api_base):gsub("/+$", "")
    if api_base == "" then
        mp.osd_message("无法打点：API 未配置", 2)
        return
    end

    local note = trim(options.note)
    if note == "" then
        note = "标记"
    end

    local url = string.format("%s/videos/%d/markers", api_base, video_id)
    local body = string.format('{"time_sec":%.3f,"note":%s}', time_pos, json_string(note))
    local args = {
        "curl",
        "-sS",
        "-f",
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json; charset=utf-8",
        "--data-binary",
        body,
        url,
    }

    busy = true
    mp.osd_message("打点中…", 1)
    local res = utils.subprocess({
        args = args,
        cancellable = false,
    })
    busy = false

    if res == nil or res.error ~= nil or res.status ~= 0 then
        local detail = ""
        if res ~= nil then
            if res.error and res.error ~= "" then
                detail = res.error
            elseif res.stderr and res.stderr ~= "" then
                detail = res.stderr
            elseif res.stdout and res.stdout ~= "" then
                detail = res.stdout
            end
        end
        if detail ~= "" then
            mp.osd_message("打点失败：" .. tostring(detail):sub(1, 80), 3)
        else
            mp.osd_message("打点失败", 2)
        end
        return
    end

    mp.osd_message(string.format("已标记 %s", format_time(time_pos)), 2)
end

mp.add_key_binding(nil, "mark", mark_at_current)
`

func ensureMarkerScript() (string, error) {
	configDir, err := sessionPath("config")
	if err != nil {
		return "", err
	}
	path := filepath.Join(configDir, "scripts", markerScriptName)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return "", fmt.Errorf("create marker script dir: %w", err)
	}
	if existing, err := os.ReadFile(path); err == nil && string(existing) == pornbossMarkerLua {
		return path, nil
	}
	if err := os.WriteFile(path, []byte(pornbossMarkerLua), 0o644); err != nil {
		return "", fmt.Errorf("write marker script: %w", err)
	}
	return path, nil
}

func buildMarkerScriptArgs(options PlayOptions) ([]string, error) {
	if options.VideoID <= 0 {
		return nil, nil
	}
	apiBase := strings.TrimSpace(options.APIBase)
	if apiBase == "" {
		return nil, nil
	}
	scriptPath, err := ensureMarkerScript()
	if err != nil {
		return nil, err
	}
	note := strings.TrimSpace(options.MarkerNote)
	args := []string{
		"--script=" + scriptPath,
		"--script-opt=pornboss_marker-api_base=" + apiBase,
		"--script-opt=pornboss_marker-video_id=" + strconv.FormatInt(options.VideoID, 10),
	}
	if note != "" && note != defaultMarkerNote {
		args = append(args, "--script-opt=pornboss_marker-note="+note)
	}
	return args, nil
}
