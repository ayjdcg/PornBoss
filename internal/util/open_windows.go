//go:build windows

package util

import (
	"net/url"
	"os/exec"
	"strings"
	"syscall"
)

func buildOpenCommand(path string, reveal bool) (*exec.Cmd, error) {
	if reveal {
		selectArg := "/select,\"" + path + "\""
		cmd := exec.Command("explorer")
		cmd.SysProcAttr = &syscall.SysProcAttr{CmdLine: "explorer " + selectArg}
		return cmd, nil
	}
	if isHTTPURL(path) {
		// explorer.exe is unreliable for http(s) URLs (often opens a blank Explorer
		// window). rundll32 uses the system URL association / default browser.
		cmd := exec.Command("rundll32", "url.dll,FileProtocolHandler", path)
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
		return cmd, nil
	}
	return exec.Command("explorer", path), nil
}

func isHTTPURL(raw string) bool {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return false
	}
	parsed, err := url.Parse(raw)
	if err != nil {
		return false
	}
	switch strings.ToLower(parsed.Scheme) {
	case "http", "https":
		return parsed.Host != ""
	default:
		return false
	}
}
