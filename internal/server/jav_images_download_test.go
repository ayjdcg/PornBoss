package server

import "testing"

func TestNormalizeDownloadURLs(t *testing.T) {
	got := normalizeDownloadURLs([]string{
		"https://a.example/1.jpg\nhttps://b.example/2.png",
		"https://a.example/1.jpg",
		" https://c.example/3.webp ",
	})
	if len(got) != 3 {
		t.Fatalf("len = %d, want 3", len(got))
	}
	if got[0] != "https://a.example/1.jpg" || got[1] != "https://b.example/2.png" || got[2] != "https://c.example/3.webp" {
		t.Fatalf("unexpected urls: %#v", got)
	}

	got = normalizeDownloadURLs([]string{
		"https://tu.ewrewej.la/tupian/a.gif?token=1",
		"https://tu.ewrewej.la/tupian/a.gif?token=2",
	})
	if len(got) != 1 {
		t.Fatalf("query dedupe len = %d, want 1", len(got))
	}
}

func TestValidateDownloadImageURL(t *testing.T) {
	if _, err := validateDownloadImageURL("ftp://example.com/a.jpg"); err == nil {
		t.Fatal("expected ftp url to fail")
	}
	if _, err := validateDownloadImageURL("https://example.com/a.jpg"); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestFilenameFromImageURL(t *testing.T) {
	parsed, err := validateDownloadImageURL("https://example.com/path/photo.png?token=1")
	if err != nil {
		t.Fatal(err)
	}
	name := filenameFromImageURL(parsed, "image/jpeg")
	if name != "photo.png" {
		t.Fatalf("name = %q, want photo.png", name)
	}
}

func TestDefaultJavImageReferer(t *testing.T) {
	parsed, err := validateDownloadImageURL("https://tu.ewrewej.la/tupian/a.gif")
	if err != nil {
		t.Fatal(err)
	}
	if got := defaultJavImageReferer(parsed); got != "https://tu.ewrewej.la/" {
		t.Fatalf("referer = %q", got)
	}
}

func TestIsImageMagic(t *testing.T) {
	if !isImageMagic([]byte("GIF89a")) {
		t.Fatal("expected gif magic")
	}
}
