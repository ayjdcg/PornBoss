package server

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"

	"pornboss/internal/common/logging"
	dbpkg "pornboss/internal/db"
)

func deleteJavMetadata(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid id"})
		return
	}
	if err := dbpkg.SoftDeleteJavMetadata(c.Request.Context(), id); err != nil {
		switch err.Error() {
		case "jav not found":
			c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
		case "only metadata-only entries can be deleted":
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		default:
			logging.Error("soft delete jav metadata: %v", err)
			c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		}
		return
	}
	c.Status(http.StatusNoContent)
}

func restoreJavMetadata(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid id"})
		return
	}
	if err := dbpkg.RestoreJavMetadata(c.Request.Context(), id); err != nil {
		if err.Error() == "jav not found or not deleted" {
			c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
			return
		}
		logging.Error("restore jav metadata: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return
	}
	c.Status(http.StatusNoContent)
}
