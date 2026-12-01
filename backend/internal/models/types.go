package models

import (
	"database/sql/driver"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

// Locale desteklenen içerik dilidir (PC §3.1).
type Locale = string

const (
	LocaleTR Locale = "tr"
	LocaleEN Locale = "en"
)

// SupportedLocales sabit sıradaki dil kümesidir; geri dönüş çözümlemesi bu sırayı kullanır.
var SupportedLocales = []Locale{LocaleTR, LocaleEN}

// IsSupportedLocale l'nin desteklenen bir dil olup olmadığını döner.
func IsSupportedLocale(l string) bool {
	for _, s := range SupportedLocales {
		if s == l {
			return true
		}
	}
	return false
}

// EffectiveLocale play'in istediği içerik dilini seçer (PC §10.3): istenen dil izinli
// içerik dillerinden biriyse o, değilse (boş, desteklenmeyen ya da içerik dili dışında) oturum dili.
func EffectiveLocale(requested, sessionLocale string, allowed []string) string {
	if requested == "" {
		return sessionLocale
	}
	for _, l := range allowed {
		if l == requested {
			return requested
		}
	}
	return sessionLocale
}

// LocalizedText çok dilli metindir; JSONB olarak {"tr": "…", "en": "…"} biçiminde saklanır.
// Boş değer ile anahtarın yokluğu eşdeğerdir; kayıtta boş değerler atılır.
type LocalizedText map[Locale]string

// Value driver.Valuer uygular. Boş metin (hiç dolu dil yok) NULL olarak yazılır.
func (t LocalizedText) Value() (driver.Value, error) {
	clean := make(map[string]string, len(t))
	for k, v := range t {
		if strings.TrimSpace(v) != "" {
			clean[k] = v
		}
	}
	if len(clean) == 0 {
		return nil, nil
	}
	b, err := json.Marshal(clean)
	if err != nil {
		return nil, fmt.Errorf("localized text marshal: %w", err)
	}
	return string(b), nil
}

// Scan sql.Scanner uygular.
func (t *LocalizedText) Scan(src any) error {
	if src == nil {
		*t = nil
		return nil
	}
	var b []byte
	switch v := src.(type) {
	case []byte:
		b = v
	case string:
		b = []byte(v)
	default:
		return fmt.Errorf("localized text scan: unsupported type %T", src)
	}
	m := map[string]string{}
	if err := json.Unmarshal(b, &m); err != nil {
		return fmt.Errorf("localized text scan: %w", err)
	}
	*t = m
	return nil
}

// Resolve PC §3.1 okuma çözümlemesini uygular: istenen dil → varsayılan dil →
// sabit sırada (tr, en) ilk boş olmayan. Dönen dil metnin gerçekten alındığı dildir;
// hiç dolu değer yoksa boş metin ve boş dil döner.
func (t LocalizedText) Resolve(requested, defaultLocale Locale) (string, Locale) {
	if v := strings.TrimSpace(t[requested]); v != "" {
		return t[requested], requested
	}
	if v := strings.TrimSpace(t[defaultLocale]); v != "" {
		return t[defaultLocale], defaultLocale
	}
	for _, l := range SupportedLocales {
		if v := strings.TrimSpace(t[l]); v != "" {
			return t[l], l
		}
	}
	return "", ""
}

// JSON ham JSONB değeridir. Boş değer NULL yazılır.
type JSON json.RawMessage

// Value driver.Valuer uygular.
func (j JSON) Value() (driver.Value, error) {
	if len(j) == 0 {
		return nil, nil
	}
	if !json.Valid(j) {
		return nil, errors.New("json value: invalid json")
	}
	return string(j), nil
}

// Scan sql.Scanner uygular.
func (j *JSON) Scan(src any) error {
	switch v := src.(type) {
	case nil:
		*j = nil
	case []byte:
		*j = append((*j)[:0], v...)
	case string:
		*j = JSON(v)
	default:
		return fmt.Errorf("json scan: unsupported type %T", src)
	}
	return nil
}

// MarshalJSON ham değeri olduğu gibi döner.
func (j JSON) MarshalJSON() ([]byte, error) {
	if len(j) == 0 {
		return []byte("null"), nil
	}
	return j, nil
}

// StringArray PostgreSQL TEXT[] değeridir. Yalnızca tırnak/virgül içermeyen basit
// değerler (dil kodları) için tasarlanmıştır.
type StringArray []string

// Value driver.Valuer uygular.
func (a StringArray) Value() (driver.Value, error) {
	if a == nil {
		return nil, nil
	}
	for _, s := range a {
		if strings.ContainsAny(s, `{},"\ `) || s == "" {
			return nil, fmt.Errorf("string array: unsupported element %q", s)
		}
	}
	return "{" + strings.Join(a, ",") + "}", nil
}

// Scan sql.Scanner uygular.
func (a *StringArray) Scan(src any) error {
	var s string
	switch v := src.(type) {
	case nil:
		*a = nil
		return nil
	case []byte:
		s = string(v)
	case string:
		s = v
	default:
		return fmt.Errorf("string array scan: unsupported type %T", src)
	}
	s = strings.TrimSpace(s)
	if len(s) < 2 || s[0] != '{' || s[len(s)-1] != '}' {
		return fmt.Errorf("string array scan: malformed %q", s)
	}
	inner := s[1 : len(s)-1]
	if inner == "" {
		*a = StringArray{}
		return nil
	}
	parts := strings.Split(inner, ",")
	out := make(StringArray, 0, len(parts))
	for _, p := range parts {
		out = append(out, strings.Trim(p, `"`))
	}
	*a = out
	return nil
}

// Contains s'nin dizide olup olmadığını döner.
func (a StringArray) Contains(s string) bool {
	for _, v := range a {
		if v == s {
			return true
		}
	}
	return false
}
