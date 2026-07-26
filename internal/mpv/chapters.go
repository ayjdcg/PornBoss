package mpv

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

// Chapter is a named playback marker shown on the MPV seekbar via chapters-file.
type Chapter struct {
	TimeSec float64
	Title   string
}

func buildPlaybackChaptersArgs(options PlayOptions) ([]string, error) {
	path, err := writePlaybackChaptersFile(options)
	if err != nil {
		return nil, err
	}
	if path == "" {
		return nil, nil
	}
	return []string{"--chapters-file=" + path}, nil
}

func writePlaybackChaptersFile(options PlayOptions) (string, error) {
	if len(options.Chapters) == 0 {
		return "", nil
	}
	dir, err := ensurePlaybackMarkerDir(options)
	if err != nil {
		return "", err
	}
	if dir == "" {
		return "", nil
	}

	content := formatFFMetadataChapters(options.Chapters, options.DurationSec)
	path := filepath.Join(dir, "chapters.ffmetadata")
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		return "", fmt.Errorf("write mpv chapters file: %w", err)
	}
	return path, nil
}

func ensurePlaybackMarkerDir(options PlayOptions) (string, error) {
	dataDir := strings.TrimSpace(options.DataDir)
	if dataDir == "" || options.VideoID <= 0 {
		return "", nil
	}
	dir := filepath.Join(dataDir, "video", strconv.FormatInt(options.VideoID, 10))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", fmt.Errorf("create mpv marker directory: %w", err)
	}
	return dir, nil
}

type chapterPoint struct {
	startMs int64
	title   string
}

// formatFFMetadataChapters builds an ffmpeg ffmetadata chapter list for --chapters-file.
//
// Chapters are continuous from 0 through the media duration. A leading filler
// chapter at t=0 is always included so modernz seekbar nibbles (which skip the
// first chapter marker) still show every user marker.
func formatFFMetadataChapters(chapters []Chapter, durationSec float64) string {
	points := normalizeChapterPoints(chapters)
	if len(points) == 0 {
		return ";FFMETADATA1\n"
	}

	starts := make([]int64, 0, len(points)+1)
	titles := make([]string, 0, len(points)+1)
	if points[0].startMs > 0 {
		starts = append(starts, 0)
		titles = append(titles, "")
	}
	for _, p := range points {
		starts = append(starts, p.startMs)
		titles = append(titles, p.title)
	}

	endMs := chapterFileEndMs(starts[len(starts)-1], durationSec)

	var b strings.Builder
	b.WriteString(";FFMETADATA1\n")
	for i, startMs := range starts {
		nextEnd := endMs
		if i+1 < len(starts) {
			nextEnd = starts[i+1]
		}
		if nextEnd <= startMs {
			nextEnd = startMs + 1
		}
		title := titles[i]
		b.WriteString("\n[CHAPTER]\n")
		b.WriteString("TIMEBASE=1/1000\n")
		b.WriteString("START=")
		b.WriteString(strconv.FormatInt(startMs, 10))
		b.WriteByte('\n')
		b.WriteString("END=")
		b.WriteString(strconv.FormatInt(nextEnd, 10))
		b.WriteByte('\n')
		if title != "" {
			b.WriteString("title=")
			b.WriteString(escapeFFMetadataValue(title))
			b.WriteByte('\n')
		}
	}
	return b.String()
}

func normalizeChapterPoints(chapters []Chapter) []chapterPoint {
	points := make([]chapterPoint, 0, len(chapters))
	for _, ch := range chapters {
		if ch.TimeSec < 0 {
			continue
		}
		title := strings.TrimSpace(ch.Title)
		if title == "" {
			title = "marker"
		}
		points = append(points, chapterPoint{
			startMs: int64(ch.TimeSec * 1000),
			title:   title,
		})
	}
	sort.SliceStable(points, func(i, j int) bool {
		return points[i].startMs < points[j].startMs
	})
	if len(points) == 0 {
		return nil
	}
	out := make([]chapterPoint, 0, len(points))
	for _, p := range points {
		if len(out) > 0 && out[len(out)-1].startMs == p.startMs {
			// Keep the first title when times collide.
			continue
		}
		out = append(out, p)
	}
	return out
}

func chapterFileEndMs(lastStartMs int64, durationSec float64) int64 {
	if durationSec > 0 {
		durationMs := int64(durationSec * 1000)
		if durationMs > lastStartMs {
			return durationMs
		}
	}
	// Fallback when duration is unknown: keep a visible trailing span.
	return lastStartMs + 1000
}

func escapeFFMetadataValue(value string) string {
	var b strings.Builder
	for _, r := range value {
		switch r {
		case '\n', '\r':
			b.WriteByte(' ')
		case '\\', '=', ';', '#':
			b.WriteByte('\\')
			b.WriteRune(r)
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}
