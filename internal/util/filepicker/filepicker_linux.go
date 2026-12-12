package filepicker

import (
	"context"
	"errors"
	"os/exec"
)

func pickVideoPlatform(ctx context.Context) (string, error) {
	path, err := runPickerCommand(ctx, "zenity", "--file-selection", "--title=选择要链接的视频", "--file-filter=Video | *.mp4 *.mkv *.avi *.wmv *.mov *.flv *.webm *.m4v *.mpg *.mpeg *.ts *.m2ts *.mts")
	if err == nil || !errors.Is(err, exec.ErrNotFound) {
		return path, err
	}
	path, err = runPickerCommand(ctx, "kdialog", "--getopenfilename", ".", "Video (*.mp4 *.mkv *.avi *.wmv *.mov *.flv *.webm *.m4v *.mpg *.mpeg *.ts)")
	if err == nil || !errors.Is(err, exec.ErrNotFound) {
		return path, err
	}
	return "", errors.New("no supported file picker found (zenity/kdialog)")
}
