package filepicker

import (
	"context"
	"fmt"
	"runtime"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

func pickVideoPlatform(ctx context.Context) (string, error) {
	if ctx != nil {
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		default:
		}
	}

	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	inited := false
	if err := windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED); err == nil {
		inited = true
	} else if errno, ok := err.(syscall.Errno); ok && errno == syscall.Errno(windows.S_FALSE) {
		inited = true
	}
	if inited {
		defer windows.CoUninitialize()
	}

	filter := utf16Filter(videoFilterLabel, videoFilterPattern)
	title, err := windows.UTF16PtrFromString("选择要链接的视频")
	if err != nil {
		return "", fmt.Errorf("encode dialog title: %w", err)
	}
	fileBuf := make([]uint16, 32768)

	ofn := openFileName{
		Filter:  &filter[0],
		File:    &fileBuf[0],
		MaxFile: uint32(len(fileBuf)),
		Title:   title,
		Flags:   ofnFileMustExist | ofnPathMustExist | ofnExplorer | ofnNoChangeDir | ofnHideReadOnly,
	}
	ofn.StructSize = uint32(unsafe.Sizeof(ofn))

	ret, _, _ := procGetOpenFileNameW.Call(uintptr(unsafe.Pointer(&ofn)))
	if ret == 0 {
		ext, _, _ := procCommDlgExtendedError.Call()
		if ext == 0 {
			return "", ErrFilePickerCanceled
		}
		return "", fmt.Errorf("open file dialog failed: code=%d", ext)
	}
	path := windows.UTF16ToString(fileBuf)
	if path == "" {
		return "", ErrFilePickerCanceled
	}
	return path, nil
}

func utf16Filter(label, pattern string) []uint16 {
	encodedLabel, err := windows.UTF16FromString(label)
	if err != nil {
		encodedLabel = []uint16{0}
	}
	encodedPattern, err := windows.UTF16FromString(pattern)
	if err != nil {
		encodedPattern = []uint16{0}
	}
	out := append(append([]uint16{}, encodedLabel...), encodedPattern...)
	return append(out, 0)
}

const (
	videoFilterLabel   = "Video"
	videoFilterPattern = "*.mp4;*.mkv;*.avi;*.wmv;*.mov;*.flv;*.webm;*.m4v;*.mpg;*.mpeg;*.ts;*.m2ts;*.mts;*.rmvb;*.3gp;*.ogv;*.vob"
	ofnHideReadOnly    = 0x00000004
	ofnNoChangeDir     = 0x00000008
	ofnPathMustExist   = 0x00000800
	ofnFileMustExist   = 0x00001000
	ofnExplorer        = 0x00080000
)

type openFileName struct {
	StructSize      uint32
	Owner           uintptr
	Instance        uintptr
	Filter          *uint16
	CustomFilter    *uint16
	MaxCustomFilter uint32
	FilterIndex     uint32
	File            *uint16
	MaxFile         uint32
	FileTitle       *uint16
	MaxFileTitle    uint32
	InitialDir      *uint16
	Title           *uint16
	Flags           uint32
	FileOffset      uint16
	FileExtension   uint16
	DefExt          *uint16
	CustData        uintptr
	Hook            uintptr
	TemplateName    *uint16
	Reserved        unsafe.Pointer
	Reserved2       uint32
	FlagsEx         uint32
}

var (
	modcomdlg32              = windows.NewLazySystemDLL("comdlg32.dll")
	procGetOpenFileNameW     = modcomdlg32.NewProc("GetOpenFileNameW")
	procCommDlgExtendedError = modcomdlg32.NewProc("CommDlgExtendedError")
)
