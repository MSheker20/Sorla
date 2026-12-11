package services

import "testing"

func TestParseYouTubeID(t *testing.T) {
	const id = "dQw4w9WgXcQ"
	ok := []string{
		id,
		"https://www.youtube.com/watch?v=" + id,
		"https://youtube.com/watch?v=" + id + "&t=42s",
		"youtube.com/watch?v=" + id,
		"https://m.youtube.com/watch?v=" + id,
		"https://youtu.be/" + id,
		"https://youtu.be/" + id + "?si=abc",
		"https://www.youtube.com/shorts/" + id,
		"https://www.youtube.com/embed/" + id,
		"https://www.youtube-nocookie.com/embed/" + id,
		"https://www.youtube.com/live/" + id,
		"  https://youtu.be/" + id + "  ",
	}
	for _, in := range ok {
		got, valid := ParseYouTubeID(in)
		if !valid || got != id {
			t.Errorf("ParseYouTubeID(%q) = %q, %v", in, got, valid)
		}
	}
	bad := []string{
		"", "abc", "https://evil.com/watch?v=" + id, "https://youtube.com.evil.com/watch?v=" + id,
		"https://www.youtube.com/watch?v=short", "javascript:alert(1)", "https://www.youtube.com/channel/" + id + "x",
		"ftp://youtu.be/" + id, "https://youtu.be/" + id + "/extra",
	}
	for _, in := range bad {
		if got, valid := ParseYouTubeID(in); valid {
			t.Errorf("ParseYouTubeID(%q) = %q, kabul edilmemeliydi", in, got)
		}
	}
}

func TestVideoInput(t *testing.T) {
	i := func(v int) *int { return &v }
	if id, _, _, _, err := videoInput("", nil, nil, true, true); err != nil || id != nil {
		t.Fatalf("boş adres video yok olmalı: %v %v", id, err)
	}
	if _, _, _, _, err := videoInput("https://youtu.be/dQw4w9WgXcQ", nil, nil, false, true); err != ErrVideoWithImage {
		t.Fatalf("görselle birlikte: %v", err)
	}
	if _, _, _, _, err := videoInput("nope", nil, nil, false, false); err != ErrInvalidVideoURL {
		t.Fatalf("geçersiz adres: %v", err)
	}
	for _, c := range [][2]*int{{i(-1), nil}, {nil, i(0)}, {i(10), i(10)}, {i(20), i(5)}, {nil, i(maxVideoSec + 1)}} {
		if _, _, _, _, err := videoInput("dQw4w9WgXcQ", c[0], c[1], false, false); err != ErrValidation {
			t.Errorf("aralık %v-%v reddedilmeliydi: %v", c[0], c[1], err)
		}
	}
	id, s, e, ap, err := videoInput("dQw4w9WgXcQ", i(5), i(30), true, false)
	if err != nil || *id != "dQw4w9WgXcQ" || *s != 5 || *e != 30 || !ap {
		t.Fatalf("geçerli girdi: %v %v %v %v %v", id, s, e, ap, err)
	}
}
