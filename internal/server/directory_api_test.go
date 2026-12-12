package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"pornboss/internal/common"
	dbpkg "pornboss/internal/db"
)

func TestSyncDirectories(t *testing.T) {
	database, err := dbpkg.Open(filepath.Join(t.TempDir(), "test.db"))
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
	directorySyncJob.Lock()
	directorySyncJob.state = directorySyncStatus{Status: "idle"}
	directorySyncJob.Unlock()
	t.Cleanup(func() {
		directorySyncJob.Lock()
		directorySyncJob.state = directorySyncStatus{Status: "idle"}
		directorySyncJob.Unlock()
	})

	mediaDir := filepath.Join(t.TempDir(), "media")
	if err := os.MkdirAll(mediaDir, 0o755); err != nil {
		t.Fatalf("create media directory: %v", err)
	}
	if _, err := dbpkg.CreateDirectory(t.Context(), mediaDir); err != nil {
		t.Fatalf("create directory: %v", err)
	}

	gin.SetMode(gin.TestMode)
	router := gin.New()
	RegisterRoutes(router)
	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/directories/sync", nil)
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusAccepted {
		t.Fatalf("sync status = %d, body = %s", recorder.Code, recorder.Body.String())
	}

	deadline := time.Now().Add(2 * time.Second)
	var response directorySyncStatus
	for {
		statusRecorder := httptest.NewRecorder()
		statusRequest := httptest.NewRequest(http.MethodGet, "/directories/sync", nil)
		router.ServeHTTP(statusRecorder, statusRequest)
		if statusRecorder.Code != http.StatusOK {
			t.Fatalf("status request = %d, body = %s", statusRecorder.Code, statusRecorder.Body.String())
		}
		if err := json.Unmarshal(statusRecorder.Body.Bytes(), &response); err != nil {
			t.Fatalf("decode response: %v", err)
		}
		if response.Status != "running" {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("directory sync did not complete")
		}
		time.Sleep(10 * time.Millisecond)
	}
	if response.Status != "completed" {
		t.Fatalf("unexpected sync status: %#v", response)
	}
	if response.Directories != 1 || response.FilesSeen != 0 {
		t.Fatalf("unexpected sync summary: %#v", response)
	}
}
