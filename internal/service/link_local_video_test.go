package service

import (
	"os"
	"path/filepath"
	"testing"

	"pornboss/internal/models"
)

func TestMatchLibraryFileUsesLongestDirectory(t *testing.T) {
	root := t.TempDir()
	nested := filepath.Join(root, "nested")
	if err := os.Mkdir(nested, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	file := filepath.Join(nested, "ABC-123.mp4")

	dirs := []models.Directory{
		{ID: 1, Path: root},
		{ID: 2, Path: nested},
		{ID: 3, Path: filepath.Join(root, "gone"), Missing: true},
	}
	dir, rel, err := matchLibraryFile(dirs, file)
	if err != nil {
		t.Fatalf("match: %v", err)
	}
	if dir.ID != 2 || rel != "ABC-123.mp4" {
		t.Fatalf("got dir=%d rel=%q", dir.ID, rel)
	}
}

func TestMatchLibraryFileRejectsOutsidePath(t *testing.T) {
	root := t.TempDir()
	outside := filepath.Join(filepath.Dir(root), "outside.mp4")
	_, _, err := matchLibraryFile([]models.Directory{{ID: 1, Path: root}}, outside)
	var linkErr *LinkError
	if !asLinkError(err, &linkErr) || linkErr.Reason != LinkReasonOutsideLibrary {
		t.Fatalf("got %#v", err)
	}
}

func TestLocalVideoLinkWarnings(t *testing.T) {
	other := int64(9)
	same := int64(3)

	mismatch, already := localVideoLinkWarnings("SSIS-001", "random-name.mp4", nil, 3)
	if !mismatch || already {
		t.Fatalf("unmatched filename: mismatch=%v already=%v", mismatch, already)
	}

	mismatch, already = localVideoLinkWarnings("SSIS-001", "SSIS-001.mp4", nil, 3)
	if mismatch || already {
		t.Fatalf("matching filename: mismatch=%v already=%v", mismatch, already)
	}

	mismatch, already = localVideoLinkWarnings("SSIS-001", "SSIS-002.mp4", &other, 3)
	if !mismatch || !already {
		t.Fatalf("other jav: mismatch=%v already=%v", mismatch, already)
	}

	mismatch, already = localVideoLinkWarnings("SSIS-001", "other.mp4", &same, 3)
	if mismatch || already {
		t.Fatalf("already this jav: mismatch=%v already=%v", mismatch, already)
	}
}

func asLinkError(err error, target **LinkError) bool {
	linkErr, ok := err.(*LinkError)
	if !ok {
		return false
	}
	*target = linkErr
	return true
}
