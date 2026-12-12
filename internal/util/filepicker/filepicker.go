package filepicker

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
)

var ErrFilePickerCanceled = errors.New("file selection canceled")

// PickVideo opens a system file dialog and returns the selected path.
func PickVideo(ctx context.Context) (string, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	path, err := pickVideoPlatform(ctx)
	if err != nil {
		return "", err
	}
	path = strings.TrimSpace(path)
	if path == "" {
		return "", ErrFilePickerCanceled
	}
	return filepath.Clean(path), nil
}
