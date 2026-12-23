package services

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/xuri/excelize/v2"
)

// Bu dosya soru Excel şablonu ve okuyucusudur (PC §8.5). Ana sayfa quiz'in varsayılan dilidir; diğer
// diller kendi sayfalarında, "No" sütunuyla ana sayfadaki soruya bağlanır.

// xlsxUnzipLimit açılmış çalışma kitabının üst sınırıdır (zip bombası; API belleği 256 MiB).
const xlsxUnzipLimit = 8 << 20

const (
	// xlsxMaxElements bütün XML parçalarındaki `<` sayısı sınırıdır: boş öğe birkaç bayttır ama bellekte
	// yüz bayta yakın bir yapıya dönüşür. 1000 satır × 40 sütunluk dosya bunun yarısına varmaz.
	xlsxMaxElements = 400_000
	xlsxMaxSheets   = 50
	// xlsxMaxCells bir sayfada açılan hücre sınırıdır: excelize satırı son hücresine kadar boş metinle doldurur.
	xlsxMaxCells = 4_000_000
)

// pick arayüz diline göre metni seçer.
func pick(lang, tr, en string) string {
	if lang == models.LocaleEN {
		return en
	}
	return tr
}

// columnLabels sütun kökünün {TR, EN} başlığıdır; şablon ve okuyucu aynı tabloyu kullanır. Şıklar A–F'dir.
var columnLabels = map[string][2]string{
	"no": {"No", "No"}, "type": {"Tür", "Type"}, "text": {"Soru", "Question"}, "passage": {"Okuma parçası", "Passage"},
	"explanation": {"Açıklama", "Explanation"}, "correct": {"Doğru", "Correct"},
	"time_limit_sec": {"Süre (sn)", "Time (s)"}, "points": {"Puan", "Points"}, "answer_mode": {"Cevaplayan", "Answered by"},
}

// questionTypeLabels "Tür" sütununun {TR, EN} değerleridir.
var questionTypeLabels = map[string][2]string{
	questiontypes.MultipleChoice: {"Çoktan seçmeli", "Multiple choice"},
	questiontypes.TrueFalse:      {"Doğru / Yanlış", "True / False"},
	questiontypes.Numeric:        {"Değer tahmini", "Numeric estimate"},
}

// answerModeLabels "Cevaplayan" sütununun {TR, EN} değerleridir.
var answerModeLabels = map[string][2]string{
	models.ModePlayers: {"Gruplar", "Teams"}, models.ModeHost: {"Sunucu", "Host"}, models.ModeBoth: {"İkisi", "Both"},
}

var (
	mainSheetNames  = [2]string{"Sorular", "Questions"}
	helpSheetNames  = [2]string{"Nasıl doldurulur", "How to fill in"}
	localeSheetName = map[string]string{models.LocaleTR: "Türkçe", models.LocaleEN: "English"}
)

func columnLabel(lang, base string) string {
	if n, ok := strings.CutPrefix(base, "option"); ok {
		if i, err := strconv.Atoi(n); err == nil {
			return string(rune('A' + i - 1))
		}
	}
	l := columnLabels[base]
	return pick(lang, l[0], l[1])
}

// normLabel başlık karşılaştırmasıdır: büyük/küçük harf, Türkçe I/İ ve "(sn)" gibi ekler fark etmez.
func normLabel(s string) string {
	s, _, _ = strings.Cut(s, "(")
	return strings.ToLower(strings.NewReplacer("İ", "i", "I", "i", "ı", "i").Replace(strings.TrimSpace(s)))
}

func matchesAny(s string, names [2]string) bool {
	n := normLabel(s)
	return n == normLabel(names[0]) || n == normLabel(names[1])
}

// localizedBases dil başına yazılan sütun kökleridir.
func localizedBases() []string {
	out := []string{"text"}
	for i := 1; i <= importMaxOptions; i++ {
		out = append(out, fmt.Sprintf("option%d", i))
	}
	return append(out, "explanation", "passage")
}

// canonicalColumn başlığı iç sütun adına çevirir: eski CSV adları (`text_tr`) ya da insan başlıkları
// ("Soru", "A"); insan başlıklı metin sütunu loc dilindedir.
func canonicalColumn(header, loc string) (string, bool) {
	n := normLabel(header)
	for _, c := range importColumns() {
		if n == c {
			return c, true
		}
	}
	for _, base := range localizedBases() {
		if n == normLabel(columnLabel(models.LocaleTR, base)) || n == normLabel(columnLabel(models.LocaleEN, base)) {
			return base + "_" + loc, true
		}
	}
	for _, base := range []string{"no", "type", "correct", "time_limit_sec", "points", "answer_mode"} {
		if matchesAny(header, columnLabels[base]) {
			return base, true
		}
	}
	return "", false
}

func numberColumn(header string) bool {
	c, _ := canonicalColumn(header, models.LocaleTR)
	return c == "correct" || c == "time_limit_sec" || c == "points"
}

// isBool Excel'in mantıksal hücresidir (ham değeri 1/0 olur).
func isBool(s string) bool { return s == "TRUE" || s == "FALSE" }

// withinElementLimit çalışma kitabını excelize'a vermeden önce açılmış boyutunu ve XML öğe sayısını denetler.
func withinElementLimit(data []byte) bool {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return false
	}
	left, elements := int64(xlsxUnzipLimit), 0
	buf := make([]byte, 32<<10)
	for _, f := range zr.File {
		rc, err := f.Open()
		if err != nil {
			return false
		}
		for err == nil {
			var n int
			n, err = rc.Read(buf)
			left -= int64(n)
			elements += bytes.Count(buf[:n], []byte{'<'})
			if left < 0 || elements > xlsxMaxElements {
				_ = rc.Close()
				return false
			}
		}
		_ = rc.Close()
		if !errors.Is(err, io.EOF) {
			return false
		}
	}
	return true
}

// readSheet sayfayı satır satır okur; sınırlar satır saklanmadan önce uygulanır. Sayı sütunlarında
// biçimlenmiş görüntü değil değer alınır: "1,000" görünen hücre 1000'dir. Hatada kod ve satır döner.
func readSheet(f *excelize.File, name string) (sh importSheet, code string, line int) {
	sh.name = name
	shown, err := f.Rows(name)
	if err != nil {
		return sh, CodeInvalidXLSX, 0
	}
	defer shown.Close()
	raw, err := f.Rows(name)
	if err != nil {
		return sh, CodeInvalidXLSX, 0
	}
	defer raw.Close()
	var number []bool
	total := 0
	for line = 1; shown.Next() && raw.Next(); line++ {
		cells, err := shown.Columns()
		if err != nil {
			return sh, CodeInvalidXLSX, line
		}
		values, err := raw.Columns(excelize.Options{RawCellValue: true})
		if err != nil {
			return sh, CodeInvalidXLSX, line
		}
		if total += len(cells); total > xlsxMaxCells {
			return sh, CodeTooManyColumns, line
		}
		if blankRecord(cells) {
			continue
		}
		if code := sh.sizeCode(cells); code != "" {
			return sh, code, line
		}
		if sh.header == nil {
			sh.header, sh.headerLine = cells, line
			for _, h := range cells {
				number = append(number, numberColumn(h))
			}
			continue
		}
		for j := range cells {
			if j < len(number) && number[j] && j < len(values) && !isBool(cells[j]) {
				cells[j] = values[j]
			}
		}
		sh.rows = append(sh.rows, importRow{line: line, cells: cells})
	}
	if shown.Error() != nil || raw.Error() != nil {
		return sh, CodeInvalidXLSX, line
	}
	return sh, "", 0
}

// readXLSX çalışma kitabını sayfalara ayırır: ana sayfa ilk sıradadır, çeviri sayfaları ardından gelir.
func (c *importCtx) readXLSX(data []byte) []importSheet {
	if !withinElementLimit(data) {
		c.add(0, "", CodeInvalidXLSX)
		return nil
	}
	f, err := excelize.OpenReader(bytes.NewReader(data), excelize.Options{UnzipSizeLimit: xlsxUnzipLimit, UnzipXMLSizeLimit: xlsxUnzipLimit})
	if err != nil {
		c.add(0, "", CodeInvalidXLSX)
		return nil
	}
	defer f.Close()
	if f.SheetCount > xlsxMaxSheets {
		c.add(0, "", CodeInvalidXLSX)
		return nil
	}
	var main, rest []importSheet
	for _, name := range f.GetSheetList() {
		if matchesAny(name, helpSheetNames) {
			continue
		}
		sh, code, line := readSheet(f, name)
		if code != "" {
			c.addAt(name, line, "", code)
			return nil
		}
		if sh.header == nil {
			continue
		}
		for l, n := range localeSheetName {
			if normLabel(name) == normLabel(n) {
				sh.loc = l
			}
		}
		if len(main) == 0 && (sh.loc == "" || sh.loc == c.comp.DefaultLocale) {
			sh.loc = c.comp.DefaultLocale
			main = append(main, sh)
			continue
		}
		if sh.loc == "" || sh.loc == c.comp.DefaultLocale {
			// Sessizce atlanan sayfa kayıp çeviri olurdu.
			c.addAt(name, 0, "", CodeUnknownSheet)
			continue
		}
		rest = append(rest, sh)
	}
	if len(main) == 0 {
		c.add(0, "", CodeEmptyFile)
		return nil
	}
	return append(main, rest...)
}

// templateStyles başlık, metin ve sayı hücrelerinin biçimleridir.
func templateStyles(f *excelize.File) (head, text, num int, err error) {
	head, err = f.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true}, Fill: excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"E8E3D5"}},
		Alignment: &excelize.Alignment{Vertical: "center"}, Border: []excelize.Border{{Type: "bottom", Color: "1A1611", Style: 2}}})
	if err != nil {
		return 0, 0, 0, fmt.Errorf("template style: %w", err)
	}
	// Metin biçimi (@): Excel "1/2" ya da "29 Ekim" yazılan şıkkı tarihe çevirmesin.
	text, err = f.NewStyle(&excelize.Style{NumFmt: 49, Alignment: &excelize.Alignment{WrapText: true, Vertical: "top"}})
	if err != nil {
		return 0, 0, 0, fmt.Errorf("template style: %w", err)
	}
	num, err = f.NewStyle(&excelize.Style{Alignment: &excelize.Alignment{Vertical: "top"}})
	if err != nil {
		return 0, 0, 0, fmt.Errorf("template style: %w", err)
	}
	return head, text, num, nil
}

// ImportTemplateXLSX quiz'in dillerine göre boş soru şablonudur; başlıklar lang dilindedir.
func ImportTemplateXLSX(q *models.Quiz, lang string) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()
	head, text, num, err := templateStyles(f)
	if err != nil {
		return nil, err
	}

	mainName := pick(lang, mainSheetNames[0], mainSheetNames[1])
	if err := f.SetSheetName("Sheet1", mainName); err != nil {
		return nil, fmt.Errorf("template sheet: %w", err)
	}
	mainCols := []string{"no", "text", "type"}
	for i := 1; i <= importMaxOptions; i++ {
		mainCols = append(mainCols, fmt.Sprintf("option%d", i))
	}
	mainCols = append(mainCols, "correct", "time_limit_sec", "points", "explanation", "passage", "answer_mode")
	if err := templateSheet(f, mainName, lang, mainCols, head, text, num); err != nil {
		return nil, err
	}
	for _, l := range q.ContentLocales {
		if l == q.DefaultLocale {
			continue
		}
		if _, err := f.NewSheet(localeSheetName[l]); err != nil {
			return nil, fmt.Errorf("template sheet: %w", err)
		}
		if err := templateSheet(f, localeSheetName[l], lang, append([]string{"no"}, localizedBases()...), head, text, num); err != nil {
			return nil, err
		}
	}

	help := pick(lang, helpSheetNames[0], helpSheetNames[1])
	if _, err := f.NewSheet(help); err != nil {
		return nil, fmt.Errorf("template sheet: %w", err)
	}
	for i, line := range templateHelp(q, lang) {
		for j, v := range line {
			cell, err := excelize.CoordinatesToCellName(j+1, i+1)
			if err != nil {
				return nil, fmt.Errorf("template cell: %w", err)
			}
			if err := f.SetCellStr(help, cell, v); err != nil {
				return nil, fmt.Errorf("template help: %w", err)
			}
		}
	}
	if err := f.SetColStyle(help, "A:B", text); err != nil {
		return nil, fmt.Errorf("template help: %w", err)
	}
	if err := f.SetColWidth(help, "A", "A", 18); err != nil {
		return nil, fmt.Errorf("template help: %w", err)
	}
	if err := f.SetColWidth(help, "B", "B", 90); err != nil {
		return nil, fmt.Errorf("template help: %w", err)
	}
	buf, err := f.WriteToBuffer()
	if err != nil {
		return nil, fmt.Errorf("write template: %w", err)
	}
	return buf.Bytes(), nil
}

func templateHelp(q *models.Quiz, lang string) [][]string {
	label := func(base string) string { return columnLabel(lang, base) }
	out := [][]string{
		{label("text"), pick(lang, "Soru metni, en çok 500 karakter. Kalın için **kelime**, italik için *kelime* yazın.",
			"Question text, up to 500 characters. Write **word** for bold, *word* for italic.")},
		{label("type"), pick(lang, "Çoktan seçmeli, Doğru / Yanlış ya da Değer tahmini. Boş bırakılırsa çoktan seçmeli.",
			"Multiple choice, True / False or Numeric estimate. Multiple choice if left empty.")},
		{"A – F", pick(lang, "Yalnız çoktan seçmelide. Şıklar, en çok 140 karakter. En az iki şık gerekir; arada boş bırakmayın.",
			"Multiple choice only. Options, up to 140 characters each. At least two, with no gaps.")},
		{label("correct"), pick(lang, "Çoktan seçmeli: doğru şıkkın harfi (B); birden çoksa virgülle (A, C). Doğru / Yanlış: Doğru ya da Yanlış. Değer tahmini: yalnız sayı, binlik ayırıcı ve birim yazmadan (1453 ya da 3,5).",
			"Multiple choice: letter of the correct option (B); if several, separate with commas (A, C). True / False: True or False. Numeric estimate: just the number, without thousands separators or units (1453 or 3.5).")},
		{label("time_limit_sec"), pick(lang, "5–3600 saniye. Boş bırakılırsa 20.", "5–3600 seconds. 20 if left empty.")},
		{label("points"), pick(lang, "1–10000. Boş bırakılırsa 10.", "1–10000. 10 if left empty.")},
		{label("explanation"), pick(lang, "Cevap açılınca gösterilir (isteğe bağlı).", "Shown once the answer is revealed (optional).")},
		{label("passage"), pick(lang, "Sorunun üstünde gösterilen metin, en çok 600 karakter (isteğe bağlı).", "Text shown above the question, up to 600 characters (optional).")},
		{label("answer_mode"), pick(lang, "Gruplar, Sunucu ya da İkisi. Boş bırakılırsa quiz ayarı geçerlidir.", "Teams, Host or Both. The quiz setting applies if left empty.")},
	}
	if len(q.ContentLocales) > 1 {
		out = append(out, []string{pick(lang, "Çeviriler", "Translations"), pick(lang,
			"Diğer diller kendi sayfasındadır. No sütunu, ana sayfadaki soruyla aynı olmalıdır.",
			"Other languages have their own sheet. The No column must match the question on the main sheet.")})
	}
	example := pick(lang, "Örnek", "Example")
	return append(out,
		[]string{example, pick(lang, "Soru: Türkiye'nin başkenti neresidir?   A: İstanbul   B: Ankara   Doğru: B",
			"Question: What is the capital of Turkey?   A: Istanbul   B: Ankara   Correct: B")},
		[]string{example, pick(lang, "Soru: Balina bir balıktır.   Tür: Doğru / Yanlış   Doğru: Yanlış",
			"Question: A whale is a fish.   Type: True / False   Correct: False")},
		[]string{example, pick(lang, "Soru: İstanbul hangi yıl fethedildi?   Tür: Değer tahmini   Doğru: 1453",
			"Question: In which year was Istanbul conquered?   Type: Numeric estimate   Correct: 1453")})
}

// templateSheet başlıkları, numaraları, sütun biçimlerini ve hücre denetimlerini yazar.
func templateSheet(f *excelize.File, sheet, lang string, cols []string, head, text, num int) error {
	last := strconv.Itoa(importMaxRows + 1)
	for i, base := range cols {
		col, err := excelize.ColumnNumberToName(i + 1)
		if err != nil {
			return fmt.Errorf("template column: %w", err)
		}
		width, style := 22.0, text
		dv := excelize.NewDataValidation(true)
		dv.Sqref = col + "2:" + col + last
		checked := true
		switch base {
		case "no":
			width, style, checked = 6, num, false
		case "text":
			width = 50
			err = dv.SetRange(0, ruleQuestion.max, excelize.DataValidationTypeTextLength, excelize.DataValidationOperatorBetween)
		case "passage":
			width = 40
			err = dv.SetRange(0, rulePassage.max, excelize.DataValidationTypeTextLength, excelize.DataValidationOperatorBetween)
		case "explanation":
			width = 40
			err = dv.SetRange(0, ruleExplanation.max, excelize.DataValidationTypeTextLength, excelize.DataValidationOperatorBetween)
		case "type":
			width = 16
			var types []string
			for _, t := range []string{questiontypes.MultipleChoice, questiontypes.TrueFalse, questiontypes.Numeric} {
				types = append(types, pick(lang, questionTypeLabels[t][0], questionTypeLabels[t][1]))
			}
			err = dv.SetDropList(types)
		case "correct":
			// Yalnız öneri listesi: "A, C" ya da sayı da yazılabilsin diye hata göstermez.
			width = 10
			dv.ShowErrorMessage = false
			err = dv.SetDropList([]string{"A", "B", "C", "D", "E", "F", pick(lang, "Doğru", "True"), pick(lang, "Yanlış", "False")})
		case "time_limit_sec":
			width, style = 11, num
			err = dv.SetRange(minTimeSec, maxTimeSec, excelize.DataValidationTypeWhole, excelize.DataValidationOperatorBetween)
		case "points":
			width, style = 9, num
			err = dv.SetRange(1, 10000, excelize.DataValidationTypeWhole, excelize.DataValidationOperatorBetween)
		case "answer_mode":
			width = 14
			var modes []string
			for _, m := range []string{models.ModePlayers, models.ModeHost, models.ModeBoth} {
				modes = append(modes, pick(lang, answerModeLabels[m][0], answerModeLabels[m][1]))
			}
			err = dv.SetDropList(modes)
		default: // şıklar
			err = dv.SetRange(0, ruleOption.max, excelize.DataValidationTypeTextLength, excelize.DataValidationOperatorBetween)
		}
		if err != nil {
			return fmt.Errorf("template validation: %w", err)
		}
		if err := f.SetColWidth(sheet, col, col, width); err != nil {
			return fmt.Errorf("template width: %w", err)
		}
		if err := f.SetColStyle(sheet, col, style); err != nil {
			return fmt.Errorf("template style: %w", err)
		}
		if checked {
			if err := f.AddDataValidation(sheet, dv); err != nil {
				return fmt.Errorf("template validation: %w", err)
			}
		}
		if err := f.SetCellStr(sheet, col+"1", columnLabel(lang, base)); err != nil {
			return fmt.Errorf("template header: %w", err)
		}
		if err := f.SetCellStyle(sheet, col+"1", col+"1", head); err != nil {
			return fmt.Errorf("template header: %w", err)
		}
	}
	for i := 1; i <= importMaxRows; i++ {
		if err := f.SetCellInt(sheet, "A"+strconv.Itoa(i+1), int64(i)); err != nil {
			return fmt.Errorf("template number: %w", err)
		}
	}
	if err := f.SetPanes(sheet, &excelize.Panes{Freeze: true, XSplit: 2, YSplit: 1, TopLeftCell: "C2", ActivePane: "bottomRight"}); err != nil {
		return fmt.Errorf("template panes: %w", err)
	}
	return nil
}
