package db

import (
	"context"
	"testing"
	"time"

	"pornboss/internal/common"
	"pornboss/internal/models"
)

func TestAssignVideoLocationJavIDMovesMetadataOnly(t *testing.T) {
	openTestDB(t)
	ctx := context.Background()
	now := time.Unix(1710000000, 0).UTC()

	dir := models.Directory{Path: t.TempDir()}
	if err := common.DB.Create(&dir).Error; err != nil {
		t.Fatalf("create directory: %v", err)
	}
	from := models.Jav{Code: "AAA-111", MetadataOnly: true, FetchedAt: now}
	to := models.Jav{Code: "BBB-222", MetadataOnly: true, FetchedAt: now}
	if err := common.DB.Create(&from).Error; err != nil {
		t.Fatalf("create source jav: %v", err)
	}
	if err := common.DB.Create(&to).Error; err != nil {
		t.Fatalf("create target jav: %v", err)
	}
	video := models.Video{Fingerprint: "fp-link", Size: 10, DurationSec: 60}
	if err := CreateVideo(ctx, &video); err != nil {
		t.Fatalf("create video: %v", err)
	}
	loc, err := UpsertVideoLocation(ctx, video.ID, dir.ID, "BBB-222.mp4", now)
	if err != nil {
		t.Fatalf("upsert location: %v", err)
	}
	if err := AssignVideoLocationJavID(ctx, loc.ID, from.ID); err != nil {
		t.Fatalf("assign source: %v", err)
	}

	reloadedFrom := mustJav(t, from.ID)
	reloadedTo := mustJav(t, to.ID)
	if reloadedFrom.MetadataOnly || !reloadedTo.MetadataOnly {
		t.Fatalf("after first link from=%v to=%v", reloadedFrom.MetadataOnly, reloadedTo.MetadataOnly)
	}

	if err := AssignVideoLocationJavID(ctx, loc.ID, to.ID); err != nil {
		t.Fatalf("assign target: %v", err)
	}
	reloadedFrom = mustJav(t, from.ID)
	reloadedTo = mustJav(t, to.ID)
	if !reloadedFrom.MetadataOnly || reloadedTo.MetadataOnly {
		t.Fatalf("after move from=%v to=%v", reloadedFrom.MetadataOnly, reloadedTo.MetadataOnly)
	}
	saved, err := GetVideoLocationByDirectoryPath(ctx, dir.ID, "BBB-222.mp4")
	if err != nil {
		t.Fatalf("reload location: %v", err)
	}
	if saved == nil || saved.JavID == nil || *saved.JavID != to.ID {
		t.Fatalf("location jav id = %#v", saved)
	}
}

func mustJav(t *testing.T, id int64) models.Jav {
	t.Helper()
	rec, err := GetJavByID(context.Background(), id)
	if err != nil || rec == nil {
		t.Fatalf("get jav %d: %v", id, err)
	}
	return *rec
}
