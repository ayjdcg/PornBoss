package filepicker

import (
	"context"
	"errors"
	"os/exec"
)

func pickVideoPlatform(ctx context.Context) (string, error) {
	path, err := runPickerCommand(ctx, "osascript", "-e", `POSIX path of (choose file with prompt "选择要链接的视频")`)
	if err == nil || !errors.Is(err, exec.ErrNotFound) {
		return path, err
	}
	return "", errors.New("osascript not available for file picker")
}
