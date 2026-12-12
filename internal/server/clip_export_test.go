package server

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestEstimateClipBytes(t *testing.T) {
	got, ok := estimateClipBytes(8*1024*1024*1024, 8791, 1934, 2815)
	if !ok {
		t.Fatal("expected estimate")
	}
	// 881/8791 of 8 GiB is about 820 MiB.
	if got < 700*1024*1024 || got > 950*1024*1024 {
		t.Fatalf("estimate = %d, want roughly 820 MiB", got)
	}
	if _, ok := estimateClipBytes(0, 100, 1, 2); ok {
		t.Fatal("missing size should not estimate")
	}
	if _, ok := estimateClipBytes(100, 0, 1, 2); ok {
		t.Fatal("missing duration should not estimate")
	}
}

func TestClipExceedsDisk(t *testing.T) {
	if clipExceedsDisk(1000, 2000) {
		t.Fatal("1100 bytes needed should fit in 2000")
	}
	if !clipExceedsDisk(1000, 1099) {
		t.Fatal("1100 bytes needed should exceed 1099")
	}
}

func TestClipFileName(t *testing.T) {
	name := clipFileName(32*60+14, 46*60+55, ".MP4")
	if name != "clip_32m14s-46m55s.mp4" {
		t.Fatalf("name = %s", name)
	}
	name = clipFileName(1*3600+38*60+16, 1*3600+52*60+46, ".mkv")
	if name != "clip_1h38m16s-1h52m46s.mkv" {
		t.Fatalf("name = %s", name)
	}
}

func TestUniqueClipPath(t *testing.T) {
	dir := t.TempDir()
	first := uniqueClipPath(dir, "clip_1m00s-2m00s.mp4")
	if err := os.WriteFile(first, []byte("a"), 0o644); err != nil {
		t.Fatal(err)
	}
	second := uniqueClipPath(dir, "clip_1m00s-2m00s.mp4")
	if second == first || !strings.HasSuffix(second, "clip_1m00s-2m00s_2.mp4") {
		t.Fatalf("second = %s", second)
	}
	if filepath.Dir(second) != dir {
		t.Fatalf("dir = %s", filepath.Dir(second))
	}
}

func TestBuildFFmpegClipArgs(t *testing.T) {
	args := buildFFmpegClipArgs(10.5, 25, "in.mp4", "out.mp4")
	joined := strings.Join(args, " ")
	for _, part := range []string{"-ss 10.500", "-i in.mp4", "-t 14.500", "-c copy", "out.mp4"} {
		if !strings.Contains(joined, part) {
			t.Fatalf("args %q missing %q", joined, part)
		}
	}
}
