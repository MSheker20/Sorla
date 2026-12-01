package mediaproc

import (
	"strings"
	"testing"
	"unicode/utf8"
)

func TestSanitizeName(t *testing.T) {
	t.Parallel()
	cases := map[string]string{
		"logo.png":                    "logo.png",
		"../../etc/passwd":            "passwd",
		"..%2f..%2fetc%2fpasswd":      "..%2f..%2fetc%2fpasswd", // yalnızca görüntü etiketi; yolda hiç kullanılmaz
		`C:\Users\x\Desktop\a.jpg`:    "a.jpg",
		"shell.php.png":               "shell.php.png",
		"a\x00.php":                   "a.php",
		"line\r\nbreak.mp3":           "linebreak.mp3",
		"\u202Egnp.exe":               "gnp.exe", // sağdan sola geçersiz kılma atılır
		"  spaced.png  ":              "spaced.png",
		"":                            "upload",
		"/":                           "upload",
		"..":                          "upload",
		"\xff\xfebad.png":             "bad.png",
		"Şarkı sözü – ünlü.ogg":       "Şarkı sözü – ünlü.ogg",
		"dir/sub/../name.woff2":       "name.woff2",
		"<script>alert(1)</script>.p": "script>.p",
	}
	for in, want := range cases {
		if got := SanitizeName(in); got != want {
			t.Errorf("SanitizeName(%q) = %q, want %q", in, got, want)
		}
	}
	long := SanitizeName(strings.Repeat("ğ", 500))
	if utf8.RuneCountInString(long) != MaxNameRunes || !utf8.ValidString(long) {
		t.Fatalf("long name = %d runes", utf8.RuneCountInString(long))
	}
}
