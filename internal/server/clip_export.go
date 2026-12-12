package server

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"pornboss/internal/common"
	"pornboss/internal/common/logging"
	dbpkg "pornboss/internal/db"
	"pornboss/internal/util"
)

func exportVideoClip(c *gin.Context) {
	videoID, ok := parseVideoIDParam(c)
	if !ok {
		return
	}
	var req struct {
		StartSec float64 `json:"start_sec"`
		EndSec   float64 `json:"end_sec"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid payload", "code": "invalid_payload"})
		return
	}
	if req.StartSec < 0 || req.EndSec <= req.StartSec {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid range", "code": "invalid_range"})
		return
	}

	video, err := dbpkg.GetVideo(c.Request.Context(), videoID)
	if err != nil {
		logging.Error("export clip get video: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error", "code": "internal"})
		return
	}
	if video == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "video not found", "code": "video_not_found"})
		return
	}
	fullPath, err := resolveVideoPrimaryPath(c.Request.Context(), video)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "video file missing", "code": "file_missing"})
		return
	}
	info, err := os.Stat(fullPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			c.JSON(http.StatusNotFound, gin.H{"error": "video file missing", "code": "file_missing"})
			return
		}
		logging.Error("export clip stat source: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error", "code": "internal"})
		return
	}

	dataDir, err := appDataDir()
	if err != nil {
		logging.Error("export clip data dir: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error", "code": "internal"})
		return
	}
	clipDir := filepath.Join(dataDir, "video", strconv.FormatInt(videoID, 10), "clips")
	if err := os.MkdirAll(clipDir, 0o755); err != nil {
		logging.Error("export clip mkdir: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error", "code": "internal"})
		return
	}

	fileSize := video.Size
	if fileSize <= 0 {
		fileSize = info.Size()
	}
	estimated, hasEstimate := estimateClipBytes(fileSize, video.DurationSec, req.StartSec, req.EndSec)
	if hasEstimate {
		if avail, err := availableDiskBytes(clipDir); err != nil {
			logging.Error("export clip disk space: %v", err)
		} else if clipExceedsDisk(estimated, avail) {
			c.JSON(http.StatusBadRequest, gin.H{
				"error":          "insufficient disk",
				"code":           "insufficient_disk",
				"estimated_size": estimated,
				"available":      avail,
			})
			return
		}
	}

	if err := http.NewResponseController(c.Writer).SetWriteDeadline(time.Now().Add(30 * time.Minute)); err != nil {
		logging.Error("export clip extend write deadline: %v", err)
	}

	ffmpegPath, err := util.ResolveFFmpegPath()
	if err != nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": err.Error(), "code": "ffmpeg_not_found"})
		return
	}
	output := uniqueClipPath(clipDir, clipFileName(req.StartSec, req.EndSec, filepath.Ext(fullPath)))
	cmd := exec.CommandContext(c.Request.Context(), ffmpegPath, buildFFmpegClipArgs(req.StartSec, req.EndSec, fullPath, output)...)
	out, err := cmd.CombinedOutput()
	if err != nil {
		_ = os.Remove(output)
		detail := strings.TrimSpace(string(out))
		if len(detail) > 400 {
			detail = detail[len(detail)-400:]
		}
		logging.Error("export clip ffmpeg: %v: %s", err, detail)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "export failed", "code": "export_failed"})
		return
	}
	written, err := os.Stat(output)
	if err != nil || written.Size() == 0 {
		_ = os.Remove(output)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "export failed", "code": "export_failed"})
		return
	}

	payload := gin.H{
		"path":     output,
		"dir_path": filepath.Dir(output),
		"filename": filepath.Base(output),
		"size":     written.Size(),
	}
	if hasEstimate {
		payload["estimated_size"] = estimated
	}
	c.JSON(http.StatusOK, payload)
}

func appDataDir() (string, error) {
	if common.AppConfig == nil {
		return "", errors.New("config unavailable")
	}
	dataDir := filepath.Dir(strings.TrimSpace(common.AppConfig.DatabasePath))
	if dataDir == "" || dataDir == "." {
		return "", errors.New("data dir unavailable")
	}
	return dataDir, nil
}

func estimateClipBytes(fileSize, durationSec int64, start, end float64) (int64, bool) {
	if fileSize <= 0 || durationSec <= 0 || end <= start {
		return 0, false
	}
	span := end - start
	ratio := span / float64(durationSec)
	if ratio > 1 {
		ratio = 1
	}
	return int64(float64(fileSize)*ratio + 0.5), true
}

func clipExceedsDisk(estimated int64, available uint64) bool {
	if estimated <= 0 {
		return false
	}
	need := estimated + estimated/10
	if need < estimated {
		need = estimated
	}
	return uint64(need) > available
}

func clipFileName(start, end float64, ext string) string {
	ext = strings.ToLower(strings.TrimSpace(ext))
	if ext == "" || ext == "." {
		ext = ".mp4"
	}
	return fmt.Sprintf("clip_%s-%s%s", formatClipStamp(start), formatClipStamp(end), ext)
}

func formatClipStamp(sec float64) string {
	if sec < 0 {
		sec = 0
	}
	total := int(sec + 0.5)
	h := total / 3600
	m := (total % 3600) / 60
	s := total % 60
	if h > 0 {
		return fmt.Sprintf("%dh%02dm%02ds", h, m, s)
	}
	return fmt.Sprintf("%dm%02ds", m, s)
}

func uniqueClipPath(dir, name string) string {
	ext := filepath.Ext(name)
	base := strings.TrimSuffix(name, ext)
	candidate := filepath.Join(dir, name)
	for i := 2; ; i++ {
		if _, err := os.Stat(candidate); errors.Is(err, os.ErrNotExist) {
			return candidate
		}
		candidate = filepath.Join(dir, fmt.Sprintf("%s_%d%s", base, i, ext))
	}
}

func buildFFmpegClipArgs(start, end float64, input, output string) []string {
	duration := end - start
	return []string{
		"-nostdin",
		"-hide_banner",
		"-loglevel", "error",
		"-y",
		"-ss", strconv.FormatFloat(start, 'f', 3, 64),
		"-i", input,
		"-t", strconv.FormatFloat(duration, 'f', 3, 64),
		"-map", "0",
		"-c", "copy",
		"-avoid_negative_ts", "make_zero",
		output,
	}
}
