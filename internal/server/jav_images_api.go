package server

import (
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"pornboss/internal/common"
	"pornboss/internal/common/logging"
	"pornboss/internal/util"
)

func listJavImages(c *gin.Context) {
	code, imagesDir, ok := resolveJavImagesDir(c)
	if !ok {
		return
	}

	entries, err := os.ReadDir(imagesDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			c.JSON(http.StatusOK, gin.H{"items": []videoScreenshotInfo{}, "path": imagesDir})
			return
		}
		logging.Error("read jav images error: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return
	}

	items := make([]videoScreenshotInfo, 0, len(entries))
	for _, entry := range entries {
		if entry.IsDir() || !isJavImageName(entry.Name()) {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			logging.Error("stat jav image error: %v", err)
			continue
		}
		name := entry.Name()
		imageURL := "/jav/codes/" + url.PathEscape(code) + "/images/" + url.PathEscape(name)
		imageURL += "?mtime=" + strconv.FormatInt(info.ModTime().UnixNano(), 10)
		items = append(items, videoScreenshotInfo{
			Name:       name,
			URL:        imageURL,
			Size:       info.Size(),
			ModifiedAt: info.ModTime(),
		})
	}

	sort.Slice(items, func(i, j int) bool {
		if items[i].Name != items[j].Name {
			return items[i].Name < items[j].Name
		}
		return items[i].ModifiedAt.Before(items[j].ModifiedAt)
	})

	c.JSON(http.StatusOK, gin.H{"items": items, "path": imagesDir})
}

func getJavImage(c *gin.Context) {
	_, imagesDir, ok := resolveJavImagesDir(c)
	if !ok {
		return
	}

	name := filepath.Base(strings.TrimSpace(c.Param("name")))
	if !isJavImageName(name) || name != strings.TrimSpace(c.Param("name")) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid image name"})
		return
	}

	imagePath := filepath.Join(imagesDir, name)
	if _, err := os.Stat(imagePath); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			c.Status(http.StatusNotFound)
			return
		}
		logging.Error("stat jav image error: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return
	}

	c.File(imagePath)
}

func deleteJavImage(c *gin.Context) {
	_, imagesDir, ok := resolveJavImagesDir(c)
	if !ok {
		return
	}

	name := filepath.Base(strings.TrimSpace(c.Param("name")))
	if !isJavImageName(name) || name != strings.TrimSpace(c.Param("name")) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid image name"})
		return
	}

	imagePath := filepath.Join(imagesDir, name)
	if err := os.Remove(imagePath); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			c.Status(http.StatusNotFound)
			return
		}
		logging.Error("delete jav image error: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}

func revealJavImagesFolder(c *gin.Context) {
	_, imagesDir, ok := resolveJavImagesDir(c)
	if !ok {
		return
	}

	if err := os.MkdirAll(imagesDir, 0o755); err != nil {
		logging.Error("create jav images dir error: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return
	}
	if err := util.OpenFolder(imagesDir); err != nil {
		logging.Error("open jav images folder error: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "open folder failed"})
		return
	}

	c.JSON(http.StatusOK, gin.H{"path": imagesDir})
}

func resolveJavImagesDir(c *gin.Context) (string, string, bool) {
	code, ok := normalizeJavImageCode(c.Param("code"))
	if !ok {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid code"})
		return "", "", false
	}
	if common.AppConfig == nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return "", "", false
	}

	dataDir := filepath.Dir(common.AppConfig.DatabasePath)
	imagesDir := javImagesDir(dataDir, code)
	if imagesDir == "" {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return "", "", false
	}

	absDir, err := filepath.Abs(imagesDir)
	if err != nil {
		logging.Error("resolve jav images dir error: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return "", "", false
	}
	baseDir, err := filepath.Abs(filepath.Join(dataDir, "jav"))
	if err != nil {
		logging.Error("resolve jav images base dir error: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return "", "", false
	}
	if absDir != baseDir && !strings.HasPrefix(absDir, baseDir+string(os.PathSeparator)) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid code"})
		return "", "", false
	}

	return code, imagesDir, true
}

func javImagesDir(dataDir, code string) string {
	dataDir = strings.TrimSpace(dataDir)
	code, ok := normalizeJavImageCode(code)
	if !ok || dataDir == "" {
		return ""
	}
	return filepath.Join(dataDir, "jav", code, "images")
}

func normalizeJavImageCode(code string) (string, bool) {
	code = strings.ToLower(strings.TrimSpace(code))
	if code == "" {
		return "", false
	}
	if strings.Contains(code, "..") || strings.ContainsAny(code, `/\`) {
		return "", false
	}
	return code, true
}

func isJavImageName(name string) bool {
	if strings.TrimSpace(name) == "" || filepath.Base(name) != name {
		return false
	}
	switch strings.ToLower(filepath.Ext(name)) {
	case ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp":
		return true
	default:
		return false
	}
}
