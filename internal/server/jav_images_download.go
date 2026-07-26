package server

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"pornboss/internal/common/logging"
	"pornboss/internal/util"
)

var javImageDownloadLocks sync.Map // map[string]*sync.Mutex

const (
	javImageLargeThresholdBytes  int64 = 10 * 1024 * 1024
	javImageDownloadHardLimitBytes int64 = 100 * 1024 * 1024
	maxJavImageDownloadURLs            = 50
	javImageDownloadTimeout              = 120 * time.Second
)

type downloadJavImagesRequest struct {
	URLs       []string `json:"urls"`
	AllowLarge bool     `json:"allow_large"`
	Referer    string   `json:"referer"`
}

type downloadJavImageEntry struct {
	URL   string `json:"url"`
	Name  string `json:"name,omitempty"`
	Size  int64  `json:"size,omitempty"`
	Error string `json:"error,omitempty"`
}

type downloadJavImagesResponse struct {
	Downloaded []downloadJavImageEntry `json:"downloaded"`
	Failed     []downloadJavImageEntry `json:"failed"`
	Large      []downloadJavImageEntry `json:"large"`
}

func downloadJavImages(c *gin.Context) {
	_, imagesDir, ok := resolveJavImagesDir(c)
	if !ok {
		return
	}

	var req downloadJavImagesRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid request body"})
		return
	}

	urls := normalizeDownloadURLs(req.URLs)
	if len(urls) == 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "no urls provided"})
		return
	}
	if len(urls) > maxJavImageDownloadURLs {
		c.JSON(http.StatusBadRequest, gin.H{"error": fmt.Sprintf("too many urls (max %d)", maxJavImageDownloadURLs)})
		return
	}
	if err := os.MkdirAll(imagesDir, 0o755); err != nil {
		logging.Error("create jav images dir error: %v", err)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return
	}

	resp := downloadJavImagesResponse{
		Downloaded: make([]downloadJavImageEntry, 0),
		Failed:     make([]downloadJavImageEntry, 0),
		Large:      make([]downloadJavImageEntry, 0),
	}

	referer := strings.TrimSpace(req.Referer)

	for _, rawURL := range urls {
		entry := downloadJavImageEntry{URL: rawURL}
		parsed, err := validateDownloadImageURL(rawURL)
		if err != nil {
			entry.Error = err.Error()
			resp.Failed = append(resp.Failed, entry)
			continue
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), javImageDownloadTimeout)
		name, size, err := saveJavImageFromURL(ctx, imagesDir, parsed, req.AllowLarge, referer)
		cancel()
		if err != nil {
			if errors.Is(err, errJavImageTooLarge) {
				entry.Size = size
				resp.Large = append(resp.Large, entry)
				continue
			}
			entry.Error = err.Error()
			resp.Failed = append(resp.Failed, entry)
			continue
		}
		entry.Name = name
		entry.Size = size
		resp.Downloaded = append(resp.Downloaded, entry)
	}

	c.JSON(http.StatusOK, resp)
}

var errJavImageTooLarge = errors.New("image exceeds 10MB")

func normalizeDownloadURLs(urls []string) []string {
	if len(urls) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(urls))
	out := make([]string, 0, len(urls))
	for _, raw := range urls {
		for _, part := range strings.FieldsFunc(raw, func(r rune) bool {
			return r == '\n' || r == '\r' || r == '\t' || r == ' ' || r == ',' || r == ';'
		}) {
			part = strings.TrimSpace(part)
			if part == "" {
				continue
			}
			key := downloadURLDedupeKey(part)
			if key == "" {
				continue
			}
			if _, ok := seen[key]; ok {
				continue
			}
			seen[key] = struct{}{}
			out = append(out, part)
		}
	}
	return out
}

func downloadURLDedupeKey(raw string) string {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || parsed.Host == "" {
		return strings.ToLower(strings.TrimSpace(strings.Split(raw, "?")[0]))
	}
	path := parsed.Path
	if path == "" {
		path = "/"
	}
	return strings.ToLower(parsed.Scheme + "://" + parsed.Host + path)
}

func validateDownloadImageURL(raw string) (*url.URL, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, errors.New("empty url")
	}
	parsed, err := url.Parse(raw)
	if err != nil {
		return nil, errors.New("invalid url")
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return nil, errors.New("only http/https urls are supported")
	}
	if strings.TrimSpace(parsed.Host) == "" {
		return nil, errors.New("invalid url host")
	}
	return parsed, nil
}

func saveJavImageFromURL(ctx context.Context, dir string, parsed *url.URL, allowLarge bool, referer string) (string, int64, error) {
	if parsed == nil {
		return "", 0, errors.New("invalid url")
	}

	unlock := lockJavImageDownload(dir, parsed.String())
	defer unlock()
	if name, size, ok := existingJavImageFile(dir, parsed); ok {
		return name, size, nil
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, parsed.String(), nil)
	if err != nil {
		return "", 0, fmt.Errorf("build request: %w", err)
	}
	setJavImageDownloadHeaders(req, referer)

	resp, err := doJavImageDownloadRequest(req)
	if err != nil {
		return "", 0, fmt.Errorf("download failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", 0, downloadHTTPError(resp.StatusCode)
	}

	readLimit := javImageDownloadHardLimitBytes + 1
	if !allowLarge {
		readLimit = javImageLargeThresholdBytes + 1
	}

	fileName := uniqueJavImageFileName(dir, filenameFromImageURL(parsed, resp.Header.Get("Content-Type")))
	target := filepath.Join(dir, fileName)
	tmp := target + ".tmp"
	out, err := os.Create(tmp)
	if err != nil {
		return "", 0, fmt.Errorf("create temp file: %w", err)
	}

	saved, err := io.Copy(out, io.LimitReader(resp.Body, readLimit))
	if closeErr := out.Close(); err == nil && closeErr != nil {
		err = closeErr
	}
	if err != nil {
		_ = os.Remove(tmp)
		return "", 0, fmt.Errorf("write file: %w", err)
	}
	if saved <= 0 {
		_ = os.Remove(tmp)
		return "", 0, errors.New("empty image file")
	}
	if !isLikelyImageResponse(resp.Header.Get("Content-Type"), fileName, tmp) {
		_ = os.Remove(tmp)
		return "", 0, errors.New("response is not an image (may require referer or blocked by site)")
	}
	if !allowLarge && saved > javImageLargeThresholdBytes {
		_ = os.Remove(tmp)
		return "", saved, errJavImageTooLarge
	}
	if saved > javImageDownloadHardLimitBytes {
		_ = os.Remove(tmp)
		return "", saved, fmt.Errorf("image exceeds hard limit (%dMB)", javImageDownloadHardLimitBytes/(1024*1024))
	}
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Remove(tmp)
		return "", 0, fmt.Errorf("finalize file: %w", err)
	}
	return fileName, saved, nil
}

func doJavImageDownloadRequest(req *http.Request) (*http.Response, error) {
	if req == nil {
		return nil, errors.New("nil request")
	}
	client := util.NewHTTPClient(javImageDownloadTimeout)
	return client.Do(req)
}

func downloadHTTPError(statusCode int) error {
	switch statusCode {
	case http.StatusForbidden:
		return errors.New("access denied (403); try adding a referer or check hotlink protection")
	case http.StatusUnauthorized:
		return errors.New("access denied (401)")
	case http.StatusNotFound:
		return errors.New("image not found (404)")
	default:
		return fmt.Errorf("download failed: status %s", http.StatusText(statusCode))
	}
}

func isLikelyImageResponse(contentType, fileName, path string) bool {
	ct := strings.ToLower(strings.TrimSpace(contentType))
	if strings.Contains(ct, "text/html") || strings.Contains(ct, "application/json") {
		return false
	}
	data, err := os.ReadFile(path)
	if err != nil || len(data) < 4 {
		return false
	}
	return isImageMagic(data)
}

func isImageMagic(data []byte) bool {
	if len(data) >= 3 && string(data[:3]) == "GIF" {
		return true
	}
	if len(data) >= 8 && data[0] == 0x89 && string(data[1:4]) == "PNG" {
		return true
	}
	if len(data) >= 2 && data[0] == 0xFF && data[1] == 0xD8 {
		return true
	}
	if len(data) >= 12 && string(data[0:4]) == "RIFF" && string(data[8:12]) == "WEBP" {
		return true
	}
	if len(data) >= 2 && data[0] == 'B' && data[1] == 'M' {
		return true
	}
	return false
}

func filenameFromImageURL(parsed *url.URL, contentType string) string {
	base := path.Base(parsed.Path)
	base = strings.TrimSpace(base)
	if base == "" || base == "." || base == "/" {
		base = "image"
	}
	base = sanitizeJavImageFilename(base)
	ext := strings.ToLower(filepath.Ext(base))
	if !isAllowedJavImageExt(ext) {
		ext = guessJavImageExt(contentType)
		if ext == "" {
			ext = ".jpg"
		}
		stem := strings.TrimSuffix(base, filepath.Ext(base))
		if stem == "" {
			stem = "image"
		}
		base = stem + ext
	}
	return base
}

func sanitizeJavImageFilename(name string) string {
	name = filepath.Base(strings.TrimSpace(name))
	if name == "" {
		return "image"
	}
	var b strings.Builder
	b.Grow(len(name))
	for _, r := range name {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9', r == '.', r == '-', r == '_':
			b.WriteRune(r)
		case r == ' ':
			b.WriteRune('_')
		}
	}
	out := strings.Trim(b.String(), "._-")
	if out == "" {
		return "image"
	}
	return out
}

func isAllowedJavImageExt(ext string) bool {
	switch strings.ToLower(ext) {
	case ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp":
		return true
	default:
		return false
	}
}

func guessJavImageExt(contentType string) string {
	ct := strings.ToLower(strings.TrimSpace(contentType))
	switch {
	case strings.Contains(ct, "webp"):
		return ".webp"
	case strings.Contains(ct, "png"):
		return ".png"
	case strings.Contains(ct, "gif"):
		return ".gif"
	case strings.Contains(ct, "bmp"):
		return ".bmp"
	case strings.Contains(ct, "jpeg"), strings.Contains(ct, "jpg"):
		return ".jpg"
	default:
		return ""
	}
}

func lockJavImageDownload(dir, rawURL string) func() {
	key := dir + "\x00" + rawURL
	v, _ := javImageDownloadLocks.LoadOrStore(key, &sync.Mutex{})
	mu := v.(*sync.Mutex)
	mu.Lock()
	return mu.Unlock
}

func existingJavImageFile(dir string, parsed *url.URL) (string, int64, bool) {
	name := filenameFromImageURL(parsed, "")
	if name == "" {
		return "", 0, false
	}
	info, err := os.Stat(filepath.Join(dir, name))
	if err != nil || info.Size() <= 0 {
		return "", 0, false
	}
	return name, info.Size(), true
}

func uniqueJavImageFileName(dir, name string) string {
	name = filepath.Base(strings.TrimSpace(name))
	if name == "" || !isJavImageName(name) {
		name = "image.jpg"
	}
	if _, err := os.Stat(filepath.Join(dir, name)); os.IsNotExist(err) {
		return name
	}
	ext := filepath.Ext(name)
	stem := strings.TrimSuffix(name, ext)
	if stem == "" {
		stem = "image"
	}
	for i := 2; i < 1000; i++ {
		candidate := fmt.Sprintf("%s_%d%s", stem, i, ext)
		if _, err := os.Stat(filepath.Join(dir, candidate)); os.IsNotExist(err) {
			return candidate
		}
	}
	return fmt.Sprintf("%s_%d%s", stem, time.Now().UnixNano(), ext)
}

func setJavImageDownloadHeaders(req *http.Request, referer string) {
	if req == nil || req.URL == nil {
		return
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36")
	req.Header.Set("Accept", "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")

	referer = strings.TrimSpace(referer)
	if referer == "" {
		referer = defaultJavImageReferer(req.URL)
	}
	if referer != "" {
		req.Header.Set("Referer", referer)
	}

	host := strings.ToLower(req.URL.Hostname())
	switch {
	case host == "javbus.com" || strings.HasSuffix(host, ".javbus.com"):
		req.Header.Set("Referer", "https://www.javbus.com/")
		req.Header.Set("Cookie", "age=verified; existmag=mag")
	case host == "dmm.co.jp" || strings.HasSuffix(host, ".dmm.co.jp"):
		req.Header.Set("Referer", "https://www.dmm.co.jp/")
	}
}

func defaultJavImageReferer(parsed *url.URL) string {
	if parsed == nil || strings.TrimSpace(parsed.Host) == "" {
		return ""
	}
	return parsed.Scheme + "://" + parsed.Host + "/"
}
