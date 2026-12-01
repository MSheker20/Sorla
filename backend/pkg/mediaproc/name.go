package mediaproc

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// MaxNameRunes özgün dosya adının saklanan en uzun hâlidir (media_assets.original_name).
const MaxNameRunes = 120

// SanitizeName istemcinin verdiği dosya adını yalnızca görüntü etiketi olarak saklanabilir hâle
// getirir: son yol bileşeni alınır, geçersiz UTF-8, kontrol ve biçim karakterleri (NUL, CR/LF,
// yön geçersiz kılma) atılır, 120 rune'a kısaltılır. Sonuç asla dosya yolunda kullanılmaz.
func SanitizeName(name string) string {
	name = strings.ToValidUTF8(name, "")
	if i := strings.LastIndexAny(name, `/\`); i >= 0 {
		name = name[i+1:]
	}
	var b strings.Builder
	n := 0
	for _, r := range name {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || r == utf8.RuneError {
			continue
		}
		if n == MaxNameRunes {
			break
		}
		b.WriteRune(r)
		n++
	}
	out := strings.TrimSpace(b.String())
	if out == "" || out == "." || out == ".." {
		return "upload"
	}
	return out
}
