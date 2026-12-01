// Package csvsafe CSV formül enjeksiyonuna karşı hücre kaçırma ve güvenli CSV yazıcısıdır (PC §8.12).
package csvsafe

import (
	"bufio"
	"io"
	"strconv"
	"strings"
)

// isTrigger elektronik tablonun hücreyi formül saymasına yol açan baş karakterlerdir.
func isTrigger(c byte) bool { return c == '=' || c == '+' || c == '-' || c == '@' }

// isSplit hücreyi bölebilecek ayırıcılardır: `,` (CSV), `;` (TR/AB yerel ayarlı Excel), TAB
// (TSV/yapıştırma) ve satır sonu (tırnağı yok sayan okuyucular).
func isSplit(c byte) bool { return c == ',' || c == ';' || c == '\t' || c == '\r' || c == '\n' }

// Cell metin hücresini güvenli hâle getirir:
//   - değer `=`, `+`, `-`, `@`, sekme ya da CR ile başlıyorsa başına tek tırnak (`'`) eklenir;
//   - hücre içinde `,`, `;`, TAB, CR ya da LF'den HEMEN sonra `=`, `+`, `-`, `@` geliyorsa o alt
//     alanın başına da `'` eklenir (hücreyi ayırıcıyla bölen bir uygulama ikinci parçayı formül
//     saymasın; ör. TR Excel `ok;=HYPERLINK(...)`'i `;`'den böler).
//
// Yalnızca METİN hücrelerine uygulanır; gerçek sayı sütunları (puan, sıra) Int ile yazılır ve
// kaçırılmaz.
func Cell(s string) string {
	if s == "" {
		return s
	}
	var b strings.Builder
	start := 0
	if c := s[0]; isTrigger(c) || c == '\t' || c == '\r' {
		b.Grow(len(s) + 2)
		b.WriteByte('\'')
	}
	for i := 0; i+1 < len(s); i++ {
		if isSplit(s[i]) && isTrigger(s[i+1]) {
			if b.Cap() == 0 {
				b.Grow(len(s) + 4)
			}
			b.WriteString(s[start : i+1])
			b.WriteByte('\'')
			start = i + 1
		}
	}
	if b.Cap() == 0 {
		return s
	}
	b.WriteString(s[start:])
	return b.String()
}

// Field yazılacak tek hücredir: metin (her zaman tırnaklı ve Cell'den geçmiş) ya da ham sayı.
type Field struct {
	v    string
	text bool
}

// Text metin hücresidir: Cell ile kaçırılır ve her zaman çift tırnak içinde yazılır.
func Text(s string) Field { return Field{v: Cell(s), text: true} }

// Int tamsayı hücresidir; tırnaksız yazılır (negatif puan sayı kalır).
func Int(n int) Field { return Field{v: strconv.Itoa(n)} }

// Int64 tamsayı hücresidir; tırnaksız yazılır.
func Int64(n int64) Field { return Field{v: strconv.FormatInt(n, 10)} }

// Empty boş (değersiz) sayı hücresidir; tırnaksız boş yazılır.
func Empty() Field { return Field{} }

// Writer metin hücrelerini her zaman tırnaklayan CSV yazıcısıdır. encoding/csv yalnızca gerektiğinde
// tırnaklar; tırnaksız `ok;=X` hücresini `;` ayırıcılı bir uygulama iki hücreye böler. Satır sonu
// CRLF'tir; metin içindeki CR atılır, LF CRLF olarak yazılır (encoding/csv UseCRLF davranışı).
type Writer struct {
	w   *bufio.Writer
	err error
}

// NewWriter w'ye yazan bir Writer döner.
func NewWriter(w io.Writer) *Writer { return &Writer{w: bufio.NewWriter(w)} }

// Write tek satır yazar.
func (w *Writer) Write(fields ...Field) error {
	if w.err != nil {
		return w.err
	}
	for i, f := range fields {
		if i > 0 {
			w.put(",")
		}
		if !f.text {
			w.put(f.v)
			continue
		}
		w.put(`"`)
		for j := 0; j < len(f.v); j++ {
			switch c := f.v[j]; c {
			case '"':
				w.put(`""`)
			case '\r':
			case '\n':
				w.put("\r\n")
			default:
				w.putByte(c)
			}
		}
		w.put(`"`)
	}
	w.put("\r\n")
	return w.err
}

func (w *Writer) put(s string) {
	if w.err == nil {
		_, w.err = w.w.WriteString(s)
	}
}

func (w *Writer) putByte(c byte) {
	if w.err == nil {
		w.err = w.w.WriteByte(c)
	}
}

// Flush tamponu alttaki yazıcıya boşaltır; hata Error ile okunur.
func (w *Writer) Flush() {
	if w.err == nil {
		w.err = w.w.Flush()
	}
}

// Error önceki Write ya da Flush'ta oluşan ilk hatayı döner.
func (w *Writer) Error() error { return w.err }
