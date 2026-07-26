package mpv

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFormatFFMetadataChaptersCoversTimeline(t *testing.T) {
	got := formatFFMetadataChapters([]Chapter{
		{TimeSec: 125.5, Title: "start"},
		{TimeSec: 200, Title: `a=b;c#d\e`},
	}, 300)

	wantParts := []string{
		";FFMETADATA1\n",
		"START=0\n",
		"END=125500\n",
		"START=125500\n",
		"END=200000\n",
		"title=start\n",
		"START=200000\n",
		"END=300000\n",
		`title=a\=b\;c\#d\\e`,
	}
	for _, part := range wantParts {
		if !strings.Contains(got, part) {
			t.Fatalf("expected %q in chapters content:\n%s", part, got)
		}
	}
}

func TestFormatFFMetadataChaptersKeepsAllUserMarkersVisible(t *testing.T) {
	// modernz skips drawing the first chapter nibble; filler at 0 keeps both user marks.
	got := formatFFMetadataChapters([]Chapter{
		{TimeSec: 10, Title: "one"},
		{TimeSec: 20, Title: "two"},
	}, 60)
	if !strings.Contains(got, "START=0\n") {
		t.Fatalf("expected leading filler chapter, got:\n%s", got)
	}
	if !strings.Contains(got, "title=one\n") || !strings.Contains(got, "title=two\n") {
		t.Fatalf("expected both marker titles, got:\n%s", got)
	}
}

func TestBuildPlaybackChaptersArgsWritesFile(t *testing.T) {
	dataDir := t.TempDir()
	args, err := buildPlaybackChaptersArgs(PlayOptions{
		DataDir:     dataDir,
		VideoID:     7,
		DurationSec: 120,
		Chapters: []Chapter{
			{TimeSec: 12, Title: "mark"},
		},
	})
	if err != nil {
		t.Fatalf("buildPlaybackChaptersArgs: %v", err)
	}
	if len(args) != 1 || !strings.HasPrefix(args[0], "--chapters-file=") {
		t.Fatalf("unexpected args: %v", args)
	}
	path := strings.TrimPrefix(args[0], "--chapters-file=")
	expected := filepath.Join(dataDir, "video", "7", "chapters.ffmetadata")
	if path != expected {
		t.Fatalf("expected chapters path %q, got %q", expected, path)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read chapters file: %v", err)
	}
	content := string(raw)
	if !strings.Contains(content, "START=12000\n") || !strings.Contains(content, "END=120000\n") {
		t.Fatalf("unexpected chapters file content:\n%s", content)
	}
}

func TestBuildPlaybackChaptersArgsSkipsWhenEmpty(t *testing.T) {
	args, err := buildPlaybackChaptersArgs(PlayOptions{
		DataDir:  t.TempDir(),
		VideoID:  1,
		Chapters: nil,
	})
	if err != nil {
		t.Fatalf("buildPlaybackChaptersArgs: %v", err)
	}
	if args != nil {
		t.Fatalf("expected nil args, got %v", args)
	}
}
