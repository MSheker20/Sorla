// Package csvsafe CSV formül enjeksiyonuna karşı hücre kaçırma yardımcısıdır (PC §8.12).
package csvsafe

// Cell metin hücresini güvenli hâle getirir: değer `=`, `+`, `-`, `@`, sekme ya da CR ile
// başlıyorsa başına tek tırnak (`'`) eklenir; elektronik tablo uygulamaları hücreyi formül
// saymaz. Yalnızca METİN hücrelerine uygulanır; gerçek sayı sütunları (puan, sıra) çağıran
// tarafından strconv ile yazılır ve kaçırılmaz.
func Cell(s string) string {
	if s == "" {
		return s
	}
	switch s[0] {
	case '=', '+', '-', '@', '\t', '\r':
		return "'" + s
	}
	return s
}
