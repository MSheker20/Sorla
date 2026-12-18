package services

import (
	"encoding/json"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
)

// Bu dosya stüdyo girdilerinin ortak doğrulama yardımcılarıdır (PC §3.1).

// Metin uzunluk sınırları (rune; her dil için ayrı, PC §3.1).
const (
	maxTitleRunes       = 80
	maxDescriptionRunes = 1000
	maxQuestionRunes    = 500
	maxPassageRunes     = 600
	maxOptionRunes      = 140
	maxEntryRunes       = 80
	maxExplanationRunes = 1000
)

// Opt JSON gövdesinde alanın hiç gönderilmediği ile null gönderildiği durumunu ayırır (PATCH).
type Opt[T any] struct {
	Set bool
	Val T
}

// UnmarshalJSON alan gövdede bulunduğunda Set'i işaretler (null dahil).
func (o *Opt[T]) UnmarshalJSON(b []byte) error {
	o.Set = true
	return json.Unmarshal(b, &o.Val)
}

// textRule bir LocalizedText alanının kuralıdır.
type textRule struct {
	max       int
	required  bool // true: boş olamaz (varsayılan dil zorunlu); false: tamamen boş olabilir
	multiline bool // true: satır sonu ve sekme korunur
}

var (
	ruleTitle       = textRule{max: maxTitleRunes, required: true}
	ruleDescription = textRule{max: maxDescriptionRunes, multiline: true}
	ruleQuestion    = textRule{max: maxQuestionRunes, required: true}
	rulePassage     = textRule{max: maxPassageRunes, multiline: true}
	ruleOption      = textRule{max: maxOptionRunes, required: true}
	ruleEntry       = textRule{max: maxEntryRunes, required: true}
	ruleExplanation = textRule{max: maxExplanationRunes, multiline: true}
)

// cleanText metni kırpar; satır sonlarını \n'e çevirir. Kontrol karakteri içeren (çok satırlı
// alanlarda \n ve \t hariç) ya da geçersiz UTF-8 metin için ok=false döner.
func cleanText(s string, multiline bool) (string, bool) {
	if !utf8.ValidString(s) {
		return "", false
	}
	s = strings.ReplaceAll(s, "\r\n", "\n")
	s = strings.ReplaceAll(s, "\r", "\n")
	s = strings.TrimSpace(s)
	for _, r := range s {
		if unicode.IsControl(r) && !(multiline && (r == '\n' || r == '\t')) {
			return "", false
		}
	}
	return s, true
}

// emphasisRe soru metnindeki **kalın**, *italik*, ***ikisi*** işaretleridir (PC §3.8). Kurallar istemcideki
// frontend/src/lib/richText.ts ile aynıdır: işaret harf/rakama bitişik olamaz ("2*3*4" düz metindir).
var emphasisRe = regexp.MustCompile(`(^|[^\p{L}\p{N}*])(?:\*\*\*([^\s*](?:[^*\n]*[^\s*])?)\*\*\*|\*\*([^\s*](?:[^*\n]*[^\s*])?)\*\*|\*([^\s*](?:[^*\n]*[^\s*])?)\*)($|[^\p{L}\p{N}*])`)

// stripEmphasis vurgu işaretlerini kaldırır (düz metin gereken sonuç dosyası için). Bitişik eşleşmeler sınır karakterini
// paylaştığından sonuç değişmeyene kadar yinelenir; her tur işaret sildiği için biter.
func stripEmphasis(s string) string {
	for {
		next := emphasisRe.ReplaceAllString(s, "$1$2$3$4$5")
		if next == s {
			return s
		}
		s = next
	}
}

// normalizeText LocalizedText'i PC §3.1 yazma kurallarıyla doğrular ve temizlenmiş kopyasını döner:
// desteklenmeyen ya da izinli içerik dilleri dışındaki anahtar → unsupported_locale; sınır aşımı →
// validation_failed; metin doluysa (ya da alan zorunluysa) varsayılan dil dolu olmalı →
// missing_default_locale. Boş değerler atılır.
func normalizeText(t models.LocalizedText, rule textRule, allowed []string, def string) (models.LocalizedText, error) {
	out := models.LocalizedText{}
	for k, v := range t {
		if !models.IsSupportedLocale(k) || !slices.Contains(allowed, k) {
			return nil, ErrUnsupportedLocale
		}
		c, ok := cleanText(v, rule.multiline)
		if !ok {
			return nil, ErrValidation
		}
		if c == "" {
			continue
		}
		if utf8.RuneCountInString(c) > rule.max {
			return nil, ErrValidation
		}
		out[k] = c
	}
	if len(out) == 0 {
		if rule.required {
			return nil, ErrMissingDefaultLocale
		}
		return nil, nil
	}
	if out[def] == "" {
		return nil, ErrMissingDefaultLocale
	}
	return out, nil
}

// validateLocales içerik dilleri kümesini ve varsayılan dili doğrular (PC §3.3).
func validateLocales(content []string, def string) (models.StringArray, error) {
	if len(content) < 1 || len(content) > 2 {
		return nil, ErrValidation
	}
	seen := map[string]bool{}
	for _, l := range content {
		if !models.IsSupportedLocale(l) {
			return nil, ErrUnsupportedLocale
		}
		if seen[l] {
			return nil, ErrValidation
		}
		seen[l] = true
	}
	if !models.IsSupportedLocale(def) {
		return nil, ErrUnsupportedLocale
	}
	if !seen[def] {
		return nil, ErrValidation
	}
	return append(models.StringArray(nil), content...), nil
}

func validAnswerMode(m string) bool {
	return m == models.ModePlayers || m == models.ModeHost || m == models.ModeBoth
}

// sameSet a ve b'nin (sıradan bağımsız) aynı öğeleri içerip içermediğini döner.
func sameSet[T comparable](a, b []T) bool {
	if len(a) != len(b) {
		return false
	}
	m := make(map[T]int, len(a))
	for _, x := range a {
		m[x]++
	}
	for _, x := range b {
		m[x]--
		if m[x] < 0 {
			return false
		}
	}
	return true
}

// hasDuplicate listede tekrar eden öğe var mı.
func hasDuplicate[T comparable](xs []T) bool {
	seen := make(map[T]bool, len(xs))
	for _, x := range xs {
		if seen[x] {
			return true
		}
		seen[x] = true
	}
	return false
}
