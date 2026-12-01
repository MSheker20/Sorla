package csvsafe

import (
	"bytes"
	"encoding/csv"
	"strings"
	"testing"
)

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
		// Alt alan: TR Excel `;` ile, başka araçlar `,`/TAB/satır sonuyla bölebilir; bölünen
		// parçanın başındaki tetikleyici de kaçırılır.
		`ok;=HYPERLINK("http://x","tıkla")`: `ok;'=HYPERLINK("http://x","tıkla")`,
		"a,@SUM(A1)":                        "a,'@SUM(A1)",
		"a\t+1":                             "a\t'+1",
		"satır\r\n=1+1":                     "satır\r\n'=1+1",
		"satır\n-2":                         "satır\n'-2",
		"=a;=b":                             "'=a;'=b",
		"a;;=b":                             "a;;'=b",
		"a; =b":                             "a; =b", // boşluk sonrası tetikleyici formül başlatmaz
		"1,5 puan; 2,5 puan":                "1,5 puan; 2,5 puan",
		"sonu;":                             "sonu;",
	}
	for in, want := range cases {
		if got := Cell(in); got != want {
			t.Errorf("Cell(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestWriterQuotesTextAndKeepsNumbers(t *testing.T) {
	var b bytes.Buffer
	w := NewWriter(&b)
	if err := w.Write(Text("başlık"), Text("sayı")); err != nil {
		t.Fatal(err)
	}
	if err := w.Write(Text(`ok;=HYPERLINK("x")`), Int(-5), Text(""), Empty(), Int64(42), Text("a\r\nb"), Text("\rCR")); err != nil {
		t.Fatal(err)
	}
	w.Flush()
	if err := w.Error(); err != nil {
		t.Fatal(err)
	}
	want := "\"başlık\",\"sayı\"\r\n" +
		"\"ok;'=HYPERLINK(\"\"x\"\")\",-5,\"\",,42,\"a\r\nb\",\"'CR\"\r\n"
	if got := b.String(); got != want {
		t.Fatalf("got  %q\nwant %q", got, want)
	}
	// encoding/csv ile geri okunabilir; metin hücreleri tırnaklı olduğu için `;` bölmez.
	cr := csv.NewReader(strings.NewReader(b.String()))
	cr.FieldsPerRecord = -1
	rows, err := cr.ReadAll()
	if err != nil {
		t.Fatal(err)
	}
	if got := rows[1]; got[0] != `ok;'=HYPERLINK("x")` || got[1] != "-5" || got[5] != "a\nb" || got[6] != "'CR" {
		t.Fatalf("parsed row = %q", got)
	}
	// Ham satırı tırnağa bakmadan `;`/`,` ile bölen saf bir okuyucu da tetikleyiciyle başlayan
	// parça görmez (tırnak karakteri ya da `'` önde kalır).
	for _, line := range strings.Split(b.String(), "\r\n") {
		for _, part := range strings.FieldsFunc(line, func(r rune) bool { return r == ';' || r == ',' }) {
			if strings.ContainsRune("=+@", rune(part[0])) {
				t.Errorf("kaçırılmamış alt alan %q (satır %q)", part, line)
			}
		}
	}
}
