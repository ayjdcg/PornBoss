package server

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"pornboss/internal/common/logging"
	dbpkg "pornboss/internal/db"
	"pornboss/internal/service"
	"pornboss/internal/util/dirpicker"
)

type directorySyncStatus struct {
	Status      string `json:"status"`
	Phase       string `json:"phase,omitempty"`
	Directories int    `json:"directories"`
	FilesSeen   int    `json:"files_seen"`
	Inserted    int    `json:"inserted"`
	Updated     int    `json:"updated"`
	Removed     int    `json:"removed"`
	DurationMS  int64  `json:"duration_ms"`
	Error       string `json:"error,omitempty"`
}

var directorySyncJob = struct {
	sync.Mutex
	state directorySyncStatus
}{state: directorySyncStatus{Status: "idle"}}

func listDirectories(c *gin.Context) {
	dirs, err := dbpkg.ListDirectories(c.Request.Context())
	if err != nil {
		logging.Error("list directories error: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return
	}
	c.JSON(http.StatusOK, dirs)
}

func createDirectory(c *gin.Context) {
	var req struct {
		Path string `json:"path"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid payload"})
		return
	}
	if strings.TrimSpace(req.Path) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "path is required"})
		return
	}

	dir, err := dbpkg.CreateDirectory(c.Request.Context(), req.Path)
	if err != nil {
		logging.Error("create directory error: %v", err)
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, dir)
}

func syncDirectories(c *gin.Context) {
	directorySyncJob.Lock()
	if directorySyncJob.state.Status == "running" {
		directorySyncJob.Unlock()
		c.JSON(http.StatusConflict, gin.H{"error": "directory sync already in progress"})
		return
	}
	directorySyncJob.state = directorySyncStatus{Status: "running", Phase: "directories"}
	state := directorySyncJob.state
	directorySyncJob.Unlock()

	go runDirectorySync()
	c.JSON(http.StatusAccepted, state)
}

func getDirectorySyncStatus(c *gin.Context) {
	directorySyncJob.Lock()
	state := directorySyncJob.state
	directorySyncJob.Unlock()
	c.JSON(http.StatusOK, state)
}

func setDirectorySyncPhase(phase string) {
	directorySyncJob.Lock()
	directorySyncJob.state.Phase = phase
	directorySyncJob.Unlock()
}

func updateDirectorySyncProgress(phase string, summary service.Summary) {
	directorySyncJob.Lock()
	directorySyncJob.state.Phase = phase
	directorySyncJob.state.Directories = summary.Directories
	directorySyncJob.state.FilesSeen = summary.FilesSeen
	directorySyncJob.state.Inserted = summary.Inserted
	directorySyncJob.state.Updated = summary.Updated
	directorySyncJob.state.Removed = summary.Removed
	directorySyncJob.state.DurationMS = summary.Duration.Milliseconds()
	directorySyncJob.Unlock()
}

func failDirectorySync(err error) {
	logging.Error("manual directory sync failed: %v", err)
	directorySyncJob.Lock()
	directorySyncJob.state.Status = "failed"
	directorySyncJob.state.Error = err.Error()
	directorySyncJob.Unlock()
}

func runDirectorySync() {
	ctx := context.Background()
	startedAt := time.Now()
	dirs, err := dbpkg.ListActiveDirectories(ctx)
	if err != nil {
		failDirectorySync(err)
		return
	}
	summary, err := service.SyncFilesystemDirectories(ctx, dirs, func(progress service.Summary) {
		updateDirectorySyncProgress("directories", progress)
	})
	if err != nil {
		failDirectorySync(err)
		return
	}

	updateDirectorySyncProgress("jav_links", *summary)
	if err := service.ScanVideoJavLinks(ctx); err != nil {
		failDirectorySync(err)
		return
	}

	setDirectorySyncPhase("jav_metadata")
	if err := service.ScanJavMetadata(ctx); err != nil {
		failDirectorySync(err)
		return
	}

	setDirectorySyncPhase("idol_profiles")
	if err := service.ScanIdolProfiles(ctx); err != nil {
		failDirectorySync(err)
		return
	}

	directorySyncJob.Lock()
	directorySyncJob.state = directorySyncStatus{
		Status:      "completed",
		Phase:       "completed",
		Directories: summary.Directories,
		FilesSeen:   summary.FilesSeen,
		Inserted:    summary.Inserted,
		Updated:     summary.Updated,
		Removed:     summary.Removed,
		DurationMS:  time.Since(startedAt).Milliseconds(),
	}
	directorySyncJob.Unlock()
}

func pickDirectory(c *gin.Context) {
	if err := http.NewResponseController(c.Writer).SetWriteDeadline(time.Now().Add(10 * time.Minute)); err != nil && !errors.Is(err, http.ErrNotSupported) {
		logging.Error("set directory picker write deadline failed: %v", err)
	}
	path, err := dirpicker.PickDirectory(c.Request.Context())
	if err != nil {
		if errors.Is(err, dirpicker.ErrDirPickerCanceled) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "directory selection canceled"})
			return
		}
		logging.Error("pick directory error: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "pick directory failed"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"path": path})
}

func updateDirectory(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid id"})
		return
	}

	var req struct {
		Path     *string `json:"path"`
		IsDelete *bool   `json:"is_delete"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid payload"})
		return
	}
	if req.Path != nil && strings.TrimSpace(*req.Path) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "path is required"})
		return
	}

	var releaseScanReservation func()
	if req.Path != nil {
		reserveCtx, cancel := context.WithTimeout(c.Request.Context(), 10*time.Second)
		release, err := service.CancelAndReserveDirectoryScan(reserveCtx, id)
		cancel()
		if err != nil {
			logging.Error("cancel directory scan before update failed id=%d err=%v", id, err)
			c.JSON(http.StatusConflict, gin.H{"error": "directory scan is stopping; try again shortly"})
			return
		}
		releaseScanReservation = release
		defer func() {
			if releaseScanReservation != nil {
				releaseScanReservation()
			}
		}()
	}

	dir, err := dbpkg.UpdateDirectory(c.Request.Context(), id, req.Path, req.IsDelete)
	if err != nil {
		logging.Error("update directory error: %v", err)
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if dir == nil {
		c.Status(http.StatusNotFound)
		return
	}
	if releaseScanReservation != nil {
		releaseScanReservation()
		releaseScanReservation = nil
	}
	c.JSON(http.StatusOK, dir)
}
