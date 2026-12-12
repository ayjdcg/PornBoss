//go:build !linux && !darwin && !windows

package filepicker

import (
	"context"
	"errors"
)

func pickVideoPlatform(ctx context.Context) (string, error) {
	_ = ctx
	return "", errors.New("file picker not supported on this platform")
}
