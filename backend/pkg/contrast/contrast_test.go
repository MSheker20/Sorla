package contrast

import (
	"math"
	"testing"
)

func TestParseHex(t *testing.T) {
	t.Parallel()
	for _, in := range []string{"#000000", "#FFFFFF", "#a1B2c3", "#00ff00"} {
		if _, err := ParseHex(in); err != nil {
			t.Errorf("ParseHex(%q) = %v, want nil", in, err)
		}
	}
	for _, in := range []string{"", "000000", "#fff", "#12345", "#1234567", "#gggggg", " #000000", "#000000 ", "#00000é", "rgb(0,0,0)", "#+00000"} {
		if _, err := ParseHex(in); err == nil {
			t.Errorf("ParseHex(%q) = nil error, want error", in)
		}
	}
}

func TestLuminanceKnownValues(t *testing.T) {
	t.Parallel()
	cases := []struct {
		hex  string
		want float64
	}{
		{"#000000", 0},
		{"#ffffff", 1},
		{"#ff0000", 0.2126},
		{"#00ff00", 0.7152},
		{"#0000ff", 0.0722},
		{"#808080", 0.2158605}, // sRGB 128 -> 0.2158605
	}
	for _, c := range cases {
		rgb, err := ParseHex(c.hex)
		if err != nil {
			t.Fatal(err)
		}
		if got := Luminance(rgb); math.Abs(got-c.want) > 1e-4 {
			t.Errorf("Luminance(%s) = %v, want %v", c.hex, got, c.want)
		}
	}
}

func TestRatioKnownValues(t *testing.T) {
	t.Parallel()
	cases := []struct {
		a, b string
		want float64
	}{
		{"#000000", "#ffffff", 21},
		{"#ffffff", "#000000", 21}, // simetrik
		{"#ffffff", "#ffffff", 1},
		{"#777777", "#ffffff", 4.4781}, // WCAG referans: #777 / beyaz ~4.48
		{"#767676", "#ffffff", 4.5424}, // AA'yı geçen en açık gri
	}
	for _, c := range cases {
		got, err := Ratio(c.a, c.b)
		if err != nil {
			t.Fatal(err)
		}
		if math.Abs(got-c.want) > 1e-3 {
			t.Errorf("Ratio(%s,%s) = %v, want %v", c.a, c.b, got, c.want)
		}
	}
	if _, err := Ratio("#zzz", "#ffffff"); err == nil {
		t.Error("Ratio geçersiz hex için hata dönmeli")
	}
}

func TestRatioRoundedDown(t *testing.T) {
	t.Parallel()
	// 4.4999... eşiği geçmemeli: Round2 aşağı yuvarlar, böylece 4.499 "4.5" görünüp reddedilmez ya da
	// 4.4999 yuvarlanıp kabul edilmez.
	if got := Round2(4.4999); got != 4.49 {
		t.Errorf("Round2(4.4999) = %v, want 4.49", got)
	}
	if got := Round2(4.5); got != 4.5 {
		t.Errorf("Round2(4.5) = %v, want 4.5", got)
	}
}
