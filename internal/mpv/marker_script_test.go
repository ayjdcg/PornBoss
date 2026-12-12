package mpv

import (
	"strings"
	"testing"
)

func TestBuildMarkerScriptArgs(t *testing.T) {
	args, err := buildMarkerScriptArgs(PlayOptions{
		VideoID: 42,
		APIBase: "http://127.0.0.1:17654",
	})
	if err != nil {
		t.Fatalf("buildMarkerScriptArgs: %v", err)
	}
	joined := strings.Join(args, "\n")
	if !strings.Contains(joined, "pornboss_marker.lua") {
		t.Fatalf("expected marker script path, got %v", args)
	}
	if !strings.Contains(joined, "pornboss_marker-video_id=42") {
		t.Fatalf("expected video id script opt, got %v", args)
	}
	if !strings.Contains(joined, "pornboss_marker-api_base=http://127.0.0.1:17654") {
		t.Fatalf("expected api base script opt, got %v", args)
	}
	if strings.Contains(joined, "pornboss_marker-note=") {
		t.Fatalf("did not expect custom note script opt for default, got %v", args)
	}
}

func TestBuildMarkerScriptArgsSkipsWithoutVideo(t *testing.T) {
	args, err := buildMarkerScriptArgs(PlayOptions{
		APIBase: "http://127.0.0.1:17654",
	})
	if err != nil {
		t.Fatalf("buildMarkerScriptArgs: %v", err)
	}
	if args != nil {
		t.Fatalf("expected nil args, got %v", args)
	}
}

func TestMarkerScriptSupportsInPlayerNotesAndLiveChapters(t *testing.T) {
	for _, expected := range []string{
		`pcall(require, "mp.input")`,
		`input.get({`,
		`mp.set_property_native("pause", true)`,
		`mp.set_property_native("chapter-list", chapters)`,
		`add_live_chapter(time_pos, note)`,
	} {
		if !strings.Contains(pornbossMarkerLua, expected) {
			t.Fatalf("marker script does not contain %q", expected)
		}
	}
}
