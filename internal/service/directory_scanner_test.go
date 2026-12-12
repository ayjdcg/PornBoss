package service

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"pornboss/internal/common"
	"pornboss/internal/db"
	"pornboss/internal/models"
)

func TestCancelAndReserveDirectoryScanCancelsActiveSession(t *testing.T) {
	resetDirectoryScanSessions(t)

	scanCtx, finish, err := startDirectoryScanSession(context.Background(), 42)
	if err != nil {
		t.Fatalf("begin scan: %v", err)
	}
	scanDone := make(chan struct{})
	go func() {
		<-scanCtx.Done()
		finish()
		close(scanDone)
	}()

	release, err := CancelAndReserveDirectoryScan(context.Background(), 42)
	if err != nil {
		t.Fatalf("cancel and reserve scan: %v", err)
	}
	defer func() {
		if release != nil {
			release()
		}
	}()

	select {
	case <-scanDone:
	default:
		t.Fatal("active scan should be canceled and finished before reservation is returned")
	}
	if _, _, err := startDirectoryScanSession(context.Background(), 42); !errors.Is(err, ErrDirectoryScanInProgress) {
		t.Fatalf("reservation should block new scans: %v", err)
	}

	release()
	release = nil
	_, nextFinish, err := startDirectoryScanSession(context.Background(), 42)
	if err != nil {
		t.Fatalf("begin scan after reservation release: %v", err)
	}
	nextFinish()
}

func TestCancelAndReserveDirectoryScanHonorsContext(t *testing.T) {
	resetDirectoryScanSessions(t)

	_, finish, err := startDirectoryScanSession(context.Background(), 42)
	if err != nil {
		t.Fatalf("begin scan: %v", err)
	}
	defer finish()

	ctx, cancel := context.WithTimeout(context.Background(), time.Nanosecond)
	defer cancel()
	release, err := CancelAndReserveDirectoryScan(ctx, 42)
	if release != nil {
		release()
	}
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("cancel should honor context deadline: %v", err)
	}
}

func TestScanVideoJavLinksLinksShortJavVideo(t *testing.T) {
	database, err := db.Open(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatalf("open database: %v", err)
	}
	sqlDB, err := database.DB()
	if err != nil {
		t.Fatalf("database handle: %v", err)
	}
	t.Cleanup(func() { _ = sqlDB.Close() })

	previousDB := common.DB
	common.DB = database
	t.Cleanup(func() { common.DB = previousDB })

	ctx := context.Background()
	dir := models.Directory{Path: t.TempDir()}
	if err := database.WithContext(ctx).Create(&dir).Error; err != nil {
		t.Fatalf("create directory: %v", err)
	}
	video := models.Video{Fingerprint: "short-jav-video", DurationSec: 15 * 60}
	if err := db.CreateVideo(ctx, &video); err != nil {
		t.Fatalf("create video: %v", err)
	}
	location, err := db.UpsertVideoLocation(ctx, video.ID, dir.ID, "ABC-001.mp4", time.Now().UTC())
	if err != nil {
		t.Fatalf("create video location: %v", err)
	}
	javRecord := models.Jav{Code: "ABC-001", Title: "Recognized title"}
	if err := database.WithContext(ctx).Create(&javRecord).Error; err != nil {
		t.Fatalf("create jav record: %v", err)
	}

	if err := ScanVideoJavLinks(ctx); err != nil {
		t.Fatalf("scan JAV links: %v", err)
	}

	var got models.VideoLocation
	if err := database.WithContext(ctx).First(&got, location.ID).Error; err != nil {
		t.Fatalf("load video location: %v", err)
	}
	if got.JavID == nil || *got.JavID != javRecord.ID {
		t.Fatalf("short JAV video was not linked: %#v", got.JavID)
	}
}

func resetDirectoryScanSessions(t *testing.T) {
	t.Helper()

	dirScanMu.Lock()
	previous := dirScanActive
	dirScanActive = map[int64]*directoryScanSession{}
	dirScanMu.Unlock()

	t.Cleanup(func() {
		dirScanMu.Lock()
		dirScanActive = previous
		dirScanMu.Unlock()
	})
}
