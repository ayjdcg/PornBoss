package server

import (
	"errors"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"

	"pornboss/internal/common/logging"
	"pornboss/internal/jav"
	"pornboss/internal/service"
)

func postJavFetch(c *gin.Context) {
	var req struct {
		Code string `json:"code"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid payload"})
		return
	}
	code := strings.TrimSpace(req.Code)
	if code == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "code is required"})
		return
	}
	if len(code) > 64 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "code too long"})
		return
	}

	rec, err := service.FetchJavMetadataByCode(c.Request.Context(), code)
	if err != nil {
		if errors.Is(err, jav.ResourceNotFonud) {
			c.JSON(http.StatusNotFound, gin.H{"error": "metadata not found for code"})
			return
		}
		logging.Error("fetch jav metadata: %v", err)
		c.JSON(http.StatusBadGateway, gin.H{"error": "failed to fetch metadata"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"jav": rec})
}
