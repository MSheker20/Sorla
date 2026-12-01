// Package contrast WCAG 2.x göreli parlaklık ve kontrast oranı hesabıdır (PC §3.4, DESIGN §4.3).
// Yalnızca hesaplar; renk düzeltmez.
package contrast

import (
	"errors"
	"math"
)

// RGB sRGB bileşenleridir (0-255).
type RGB struct{ R, G, B uint8 }

// ErrInvalidHex `#RRGGBB` biçimine uymayan değerdir.
var ErrInvalidHex = errors.New("contrast: invalid hex color")

// ParseHex yalnızca `#RRGGBB` (büyük/küçük harf duyarsız) kabul eder; kısa biçim, alfa ve boşluk reddedilir.
func ParseHex(s string) (RGB, error) {
	if len(s) != 7 || s[0] != '#' {
		return RGB{}, ErrInvalidHex
	}
	var v [3]uint8
	for i := 0; i < 3; i++ {
		hi, ok1 := hexVal(s[1+2*i])
		lo, ok2 := hexVal(s[2+2*i])
		if !ok1 || !ok2 {
			return RGB{}, ErrInvalidHex
		}
		v[i] = hi<<4 | lo
	}
	return RGB{v[0], v[1], v[2]}, nil
}

func hexVal(b byte) (uint8, bool) {
	switch {
	case b >= '0' && b <= '9':
		return b - '0', true
	case b >= 'a' && b <= 'f':
		return b - 'a' + 10, true
	case b >= 'A' && b <= 'F':
		return b - 'A' + 10, true
	}
	return 0, false
}

func linear(c uint8) float64 {
	v := float64(c) / 255
	if v <= 0.04045 {
		return v / 12.92
	}
	return math.Pow((v+0.055)/1.055, 2.4)
}

// Luminance WCAG göreli parlaklığıdır (0 siyah, 1 beyaz).
func Luminance(c RGB) float64 {
	return 0.2126*linear(c.R) + 0.7152*linear(c.G) + 0.0722*linear(c.B)
}

// Ratio iki hex rengin WCAG kontrast oranıdır (1-21; sıradan bağımsız).
func Ratio(a, b string) (float64, error) {
	ca, err := ParseHex(a)
	if err != nil {
		return 0, err
	}
	cb, err := ParseHex(b)
	if err != nil {
		return 0, err
	}
	la, lb := Luminance(ca), Luminance(cb)
	if la < lb {
		la, lb = lb, la
	}
	return (la + 0.05) / (lb + 0.05), nil
}

// Round2 oranı iki ondalığa AŞAĞI yuvarlar: raporlanan değer eşiği olduğundan fazla göstermez.
func Round2(v float64) float64 { return math.Floor(v*100+1e-9) / 100 }
