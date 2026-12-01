package csvsafe

import "testing"

func TestCell(t *testing.T) {
	cases := map[string]string{
		"":                  "",
		"Merhaba":           "Merhaba",
		"=cmd|' /C calc'!A": "'=cmd|' /C calc'!A",
		"@SUM(A1)":          "'@SUM(A1)",
		"-1+1":              "'-1+1",
		"+1":                "'+1",
		"\tTAB":             "'\tTAB",
		"\rCR":              "'\rCR",
		"a=b":               "a=b",
		" =x":               " =x", // baştaki boşluk Excel'de formül başlatmaz
		"'=zaten":           "'=zaten",
		"ş-":                "ş-",
	}
	for in, want := range cases {
		if got := Cell(in); got != want {
			t.Errorf("Cell(%q) = %q, want %q", in, got, want)
		}
	}
}
