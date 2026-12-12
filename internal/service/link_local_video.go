package service

import (
	"context"
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strings"

	"pornboss/internal/common"
	"pornboss/internal/common/logging"
	"pornboss/internal/db"
	"pornboss/internal/models"
	"pornboss/internal/util"
)

const (
	LinkReasonOutsideLibrary = "outside_library"
	LinkReasonNotVideo       = "not_video"
	LinkReasonNotFound       = "not_found"
	LinkReasonDeleted        = "deleted"
	LinkReasonScanInProgress = "scan_in_progress"
	LinkReasonProbeFailed    = "probe_failed"
	LinkReasonMissingFile    = "missing_file"
	LinkReasonNeedsConfirm   = "needs_confirm"
)

// LinkError is a user-facing failure while attaching a local file to a jav record.
type LinkError struct {
	Reason string
	Err    error
}

func (e *LinkError) Error() string {
	if e == nil {
		return ""
	}
	if e.Err != nil {
		return e.Err.Error()
	}
	return e.Reason
}

func (e *LinkError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Err
}

// LinkLocalVideoOutcome is the result of trying to attach a file to a jav record.
type LinkLocalVideoOutcome struct {
	Linked        bool
	NeedsConfirm  bool
	AlreadyLinked bool
	ExistingCode  string
	CodeMismatch  bool
	DetectedCodes []string
	Filename      string
	Path          string
}

// LinkLocalVideo ingests a file that already lives under a library directory and attaches it to javID.
// When force is false, a file already linked to another jav, or a filename that does not match the code,
// is returned for confirmation instead of being linked.
func LinkLocalVideo(ctx context.Context, javID int64, path string, force bool) (*LinkLocalVideoOutcome, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if common.DB == nil {
		return nil, errors.New("nil database")
	}
	rec, err := db.GetJavByID(ctx, javID)
	if err != nil {
		return nil, err
	}
	if rec == nil {
		return nil, &LinkError{Reason: LinkReasonNotFound, Err: errors.New("jav not found")}
	}
	if rec.IsDelete {
		return nil, &LinkError{Reason: LinkReasonDeleted, Err: errors.New("jav is deleted")}
	}

	absPath, info, err := statVideoFile(path)
	if err != nil {
		return nil, err
	}

	dirs, err := db.ListActiveDirectories(ctx)
	if err != nil {
		return nil, err
	}
	dir, relativePath, err := matchLibraryFile(dirs, absPath)
	if err != nil {
		return nil, err
	}
	if directoryScanBusy(dir.ID) {
		return nil, &LinkError{Reason: LinkReasonScanInProgress, Err: ErrDirectoryScanInProgress}
	}

	filename := info.Name()
	existing, err := db.GetVideoLocationByDirectoryPath(ctx, dir.ID, relativePath)
	if err != nil {
		return nil, err
	}
	mismatch, alreadyLinked := localVideoLinkWarnings(rec.Code, filename, existingJavID(existing), rec.ID)
	outcome := &LinkLocalVideoOutcome{
		AlreadyLinked: alreadyLinked,
		CodeMismatch:  mismatch,
		DetectedCodes: util.ExtractCodeFromName(filename),
		Filename:      filename,
		Path:          absPath,
	}
	if alreadyLinked && existing != nil && existing.JavID != nil {
		other, err := db.GetJavByID(ctx, *existing.JavID)
		if err != nil {
			return nil, err
		}
		if other != nil {
			outcome.ExistingCode = other.Code
		}
	}
	if !force && (mismatch || alreadyLinked) {
		outcome.NeedsConfirm = true
		return outcome, nil
	}

	meta, err := util.ProbeVideoContext(ctx, absPath)
	if err != nil {
		if errors.Is(err, context.Canceled) {
			return nil, err
		}
		logging.Error("probe linked video failed path=%s err=%v", absPath, err)
		return nil, &LinkError{Reason: LinkReasonProbeFailed, Err: fmt.Errorf("probe video: %w", err)}
	}
	fingerprint := meta.FingerprintV2(info.Size())
	if fingerprint == "" {
		return nil, &LinkError{Reason: LinkReasonProbeFailed, Err: errors.New("empty video fingerprint")}
	}

	video, created, err := ensureVideoForFile(ctx, fingerprint, info.Size(), int64(math.Round(meta.DurationSeconds)))
	if err != nil {
		return nil, err
	}
	loc, err := db.UpsertVideoLocation(ctx, video.ID, dir.ID, relativePath, info.ModTime().UTC())
	if err != nil {
		return nil, err
	}
	if err := db.AssignVideoLocationJavID(ctx, loc.ID, rec.ID); err != nil {
		return nil, err
	}
	if created && common.ScreenshotManager != nil {
		video.ModifiedAt = info.ModTime().UTC()
		video.Size = info.Size()
		common.ScreenshotManager.EnqueueForVideo(video)
	}
	logging.Info("linked local video jav=%s path=%s location=%d", rec.Code, relativePath, loc.ID)
	outcome.Linked = true
	outcome.NeedsConfirm = false
	return outcome, nil
}

func statVideoFile(path string) (string, os.FileInfo, error) {
	path = strings.TrimSpace(path)
	if path == "" {
		return "", nil, &LinkError{Reason: LinkReasonMissingFile, Err: errors.New("path is required")}
	}
	absPath, err := filepath.Abs(filepath.Clean(path))
	if err != nil {
		return "", nil, &LinkError{Reason: LinkReasonMissingFile, Err: fmt.Errorf("resolve path: %w", err)}
	}
	info, err := os.Stat(absPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", nil, &LinkError{Reason: LinkReasonMissingFile, Err: fmt.Errorf("file %q does not exist", absPath)}
		}
		return "", nil, &LinkError{Reason: LinkReasonMissingFile, Err: fmt.Errorf("stat file: %w", err)}
	}
	if info.IsDir() {
		return "", nil, &LinkError{Reason: LinkReasonNotVideo, Err: errors.New("path is a directory")}
	}
	if !util.IsVideo(absPath) {
		return "", nil, &LinkError{Reason: LinkReasonNotVideo, Err: errors.New("not a video file")}
	}
	return absPath, info, nil
}

func matchLibraryFile(dirs []models.Directory, absFile string) (*models.Directory, string, error) {
	absFile = filepath.Clean(absFile)
	var best *models.Directory
	bestLen := -1
	relativePath := ""
	for i := range dirs {
		dir := &dirs[i]
		if dir.IsDelete || dir.Missing || strings.TrimSpace(dir.Path) == "" {
			continue
		}
		root := filepath.Clean(dir.Path)
		rel, err := filepath.Rel(root, absFile)
		if err != nil || rel == "." || rel == "" {
			continue
		}
		if strings.HasPrefix(rel, "..") {
			continue
		}
		if vol := filepath.VolumeName(rel); vol != "" {
			continue
		}
		if len(root) <= bestLen {
			continue
		}
		best = dir
		bestLen = len(root)
		relativePath = filepath.ToSlash(rel)
	}
	if best == nil {
		return nil, "", &LinkError{Reason: LinkReasonOutsideLibrary, Err: errors.New("file is outside a library directory")}
	}
	return best, relativePath, nil
}

func existingJavID(loc *models.VideoLocation) *int64 {
	if loc == nil {
		return nil
	}
	return loc.JavID
}

func localVideoLinkWarnings(javCode, filename string, existingJavID *int64, targetJavID int64) (mismatch bool, alreadyLinked bool) {
	if existingJavID != nil && *existingJavID == targetJavID {
		return false, false
	}
	if existingJavID != nil && *existingJavID > 0 {
		alreadyLinked = true
	}
	mismatch = !detectedCodeMatches(javCode, util.ExtractCodeFromName(filename))
	return mismatch, alreadyLinked
}

func detectedCodeMatches(javCode string, detected []string) bool {
	want := strings.TrimSpace(javCode)
	if want == "" {
		return false
	}
	for _, code := range detected {
		if strings.EqualFold(strings.TrimSpace(code), want) {
			return true
		}
	}
	return false
}

func ensureVideoForFile(ctx context.Context, fingerprint string, size, durationSec int64) (*models.Video, bool, error) {
	existing, err := db.GetVideoByFingerprint(ctx, fingerprint)
	if err != nil {
		return nil, false, err
	}
	if existing != nil {
		return existing, false, nil
	}
	video := &models.Video{
		Size:        size,
		Fingerprint: fingerprint,
		DurationSec: durationSec,
	}
	if err := db.CreateVideo(ctx, video); err != nil {
		return nil, false, err
	}
	return video, true, nil
}
