package mediaproc

import (
	"errors"
	"testing"
)

func TestDetect(t *testing.T) {
	t.Parallel()
	riff := func(form string) []byte { return append([]byte("RIFF\x10\x00\x00\x00"), []byte(form)...) }
	ftyp := func(brand string) []byte { return append([]byte("\x00\x00\x00\x20ftyp"), []byte(brand)...) }
	cases := []struct {
		name string
		head []byte
		want string // mime; "" = ErrUnsupported
	}{
		{"jpeg", []byte{0xFF, 0xD8, 0xFF, 0xE0, 0, 0x10}, "image/jpeg"},
		{"png", []byte("\x89PNG\r\n\x1a\n\x00\x00"), "image/png"},
		{"webp", riff("WEBPVP8 "), "image/webp"},
		{"wav", riff("WAVEfmt "), "audio/wav"},
		{"ogg", []byte("OggS\x00\x02"), "audio/ogg"},
		{"mp3 id3", []byte("ID3\x04\x00\x00"), "audio/mpeg"},
		{"mp3 frame mpeg1 l3", []byte{0xFF, 0xFB, 0x90, 0x64}, "audio/mpeg"},
		{"mp3 frame mpeg2 l3", []byte{0xFF, 0xF3, 0x48, 0xC4}, "audio/mpeg"},
		{"m4a M4A", ftyp("M4A "), "audio/mp4"},
		{"m4a mp42", ftyp("mp42"), "audio/mp4"},
		{"m4a isom", ftyp("isom"), "audio/mp4"},
		{"woff2", []byte("wOF2\x00\x01\x00\x00"), "font/woff2"},

		{"svg", []byte(`<svg xmlns="http://www.w3.org/2000/svg">`), ""},
		{"svg xml prolog", []byte(`<?xml version="1.0"?><svg>`), ""},
		{"html", []byte("<!doctype html><script>"), ""},
		{"php", []byte("<?php system($_GET['c']);"), ""},
		{"gif", []byte("GIF89a\x01\x00"), ""},
		{"heic", ftyp("heic"), ""},
		{"mp4 video brand", ftyp("avc1"), ""},
		{"woff1", []byte("wOFF\x00\x01"), ""},
		{"riff avi", riff("AVI LIST"), ""},
		{"zip", []byte("PK\x03\x04"), ""},
		{"pdf", []byte("%PDF-1.7"), ""},
		{"utf16 bom", []byte{0xFF, 0xFE, '<', 0}, ""},
		{"mp3 bad layer", []byte{0xFF, 0xFF, 0x90, 0x64}, ""},
		{"mp3 bad bitrate", []byte{0xFF, 0xFB, 0xF0, 0x64}, ""},
		{"mp3 bad sampling", []byte{0xFF, 0xFB, 0x9C, 0x64}, ""},
		{"too short", []byte{0xFF, 0xD8}, ""},
		{"empty", nil, ""},
		{"null bytes", make([]byte, 32), ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			f, err := Detect(tc.head)
			if tc.want == "" {
				if !errors.Is(err, ErrUnsupported) {
					t.Fatalf("Detect(%q) = %+v, %v; want ErrUnsupported", tc.head, f, err)
				}
				return
			}
			if err != nil {
				t.Fatalf("Detect(%q) error %v", tc.head, err)
			}
			if f.Mime != tc.want {
				t.Fatalf("mime = %q, want %q", f.Mime, tc.want)
			}
			// WebP tespit edilir ama PNG'ye dönüştürülür; diske hiç .webp yazılmaz.
			if !ValidExt(f.Ext) && f.Mime != "image/webp" {
				t.Fatalf("ext %q not in allow list", f.Ext)
			}
		})
	}
}

func TestFormatKinds(t *testing.T) {
	t.Parallel()
	for mime, kind := range map[string]Kind{"image/jpeg": KindImage, "image/png": KindImage, "image/webp": KindImage,
		"audio/mpeg": KindAudio, "audio/ogg": KindAudio, "audio/wav": KindAudio, "audio/mp4": KindAudio, "font/woff2": KindFont} {
		found := false
		for _, f := range formats {
			if f.Mime == mime {
				found = true
				if f.Kind != kind {
					t.Errorf("%s kind = %s, want %s", mime, f.Kind, kind)
				}
			}
		}
		if !found {
			t.Errorf("format %s missing", mime)
		}
	}
}
