package server

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"pornboss/internal/common/logging"
	"pornboss/internal/service"
	"pornboss/internal/util/filepicker"
)

func pickVideoFile(c *gin.Context) {
	if err := http.NewResponseController(c.Writer).SetWriteDeadline(time.Now().Add(10 * time.Minute)); err != nil && !errors.Is(err, http.ErrNotSupported) {
		logging.Error("set video picker write deadline failed: %v", err)
	}
	path, err := filepicker.PickVideo(c.Request.Context())
	if err != nil {
		if errors.Is(err, filepicker.ErrFilePickerCanceled) {
			c.JSON(http.StatusBadRequest, gin.H{"error": "file selection canceled", "reason": "canceled"})
			return
		}
		logging.Error("pick video error: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "pick video failed"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"path": path})
}

func linkJavLocalVideo(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid id"})
		return
	}
	var req struct {
		Path  string `json:"path"`
		Force bool   `json:"force"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid payload"})
		return
	}

	if err := http.NewResponseController(c.Writer).SetWriteDeadline(time.Now().Add(10 * time.Minute)); err != nil && !errors.Is(err, http.ErrNotSupported) {
		logging.Error("set link video write deadline failed: %v", err)
	}

	outcome, err := service.LinkLocalVideo(c.Request.Context(), id, req.Path, req.Force)
	if err != nil {
		writeLinkVideoError(c, err)
		return
	}
	if outcome != nil && outcome.NeedsConfirm {
		c.JSON(http.StatusConflict, gin.H{
			"error":          "confirmation required",
			"reason":         service.LinkReasonNeedsConfirm,
			"needs_confirm":  true,
			"already_linked": outcome.AlreadyLinked,
			"existing_code":  outcome.ExistingCode,
			"code_mismatch":  outcome.CodeMismatch,
			"detected_codes": outcome.DetectedCodes,
			"filename":       outcome.Filename,
			"path":           outcome.Path,
		})
		return
	}
	filename := ""
	if outcome != nil {
		filename = outcome.Filename
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "filename": filename})
}

func writeLinkVideoError(c *gin.Context, err error) {
	var linkErr *service.LinkError
	if errors.As(err, &linkErr) {
		status := http.StatusBadRequest
		switch linkErr.Reason {
		case service.LinkReasonNotFound, service.LinkReasonDeleted:
			status = http.StatusNotFound
		case service.LinkReasonScanInProgress:
			status = http.StatusConflict
		case service.LinkReasonProbeFailed:
			status = http.StatusBadGateway
		}
		c.JSON(status, gin.H{"error": linkErr.Error(), "reason": linkErr.Reason})
		return
	}
	if errors.Is(err, service.ErrDirectoryScanInProgress) {
		c.JSON(http.StatusConflict, gin.H{"error": err.Error(), "reason": service.LinkReasonScanInProgress})
		return
	}
	logging.Error("link local video: %v", err)
	c.JSON(http.StatusInternalServerError, gin.H{"error": "link video failed"})
}
