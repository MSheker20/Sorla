package services

import (
	"bytes"
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"math"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/google/uuid"
)

// Bu dosya soru içe aktarmasıdır (PC §8.5, S12): Excel (.xlsx, sheet.go) ya da CSV; dosya diske
// yazılmaz, bellekte (sınırlı) ayrıştırılır. Soru kuralları buildQuestion ile aynıdır (tek doğrulama kaynağı); bu
// dosya yalnızca hatayı sütuna bağlamak için hücre bazlı ön denetim yapar. Hata raporunda hücre
// içeriği yankılanmaz: yalnızca satır numarası, sütun adı ve kararlı kod vardır.

// İçe aktarma sınırları.
const (
	// ImportMaxBytes yüklenen dosyanın üst sınırıdır (1 MiB).
	ImportMaxBytes = 1 << 20
	// importMaxRows veri satırı üst sınırıdır (quiz başına soru sınırıyla aynı).
	importMaxRows = maxQuestionsPerQuiz
	// importMaxCols başlıktaki sütun sayısı üst sınırıdır.
	importMaxCols = 40
	// importMaxRawRows okunurken saklanan dolu satır sınırıdır; yalnız "No" yazılı satırlar sonradan
	// atıldığı için asıl sınırdan (importMaxRows) geniştir.
	importMaxRawRows = 2000
	// ImportMaxReportedErrors yanıta konan hata sayısı üst sınırıdır (toplam sayı ayrıca verilir).
	importMaxReportedErrors = 100
	importMaxOptions        = 6
)

// İçe aktarmaya özgü kararlı hata kodları (satır raporunda; PC §8.5).
const (
	CodeInvalidEncoding = "invalid_encoding"
	CodeInvalidCSV      = "invalid_csv"
	CodeTooManyColumns  = "too_many_columns"
	CodeTooManyRows     = "too_many_rows"
	CodeUnknownColumn   = "unknown_column"
	CodeDuplicateColumn = "duplicate_column"
	CodeMissingColumn   = "missing_column"
	CodeTooLong         = "too_long"
	CodeEmptyFile       = "empty_file"
	CodeInvalidXLSX     = "invalid_xlsx"
	CodeUnknownSheet    = "unknown_sheet"
	CodeDuplicateNumber = "duplicate_number"
	CodeUnmatchedNumber = "unmatched_number"
	CodeUnknownType     = "unknown_question_type"
	CodeVersusImport    = "versus_not_importable"
	CodeOptionsNotUsed  = "options_not_used"
	CodeTrueFalseAnswer = "true_false_answer"
	CodeNumericAnswer   = "numeric_answer"
)

// ImportError rapordaki tek hatadır. Row dosyadaki satır numarasıdır (başlık = 1; çok satırlı
// tırnaklı hücrede kaydın başladığı satır); 0 dosya düzeyi hatadır. Column sütun adı ("" ya da
// "#<sıra>": adı bilinmeyen sütun). Sheet Excel sayfasıdır; CSV'de boştur.
type ImportError struct {
	Sheet  string `json:"sheet,omitempty"`
	Row    int    `json:"row"`
	Column string `json:"column"`
	Code   string `json:"code"`
}

// ImportResult önizleme ya da commit sonucudur. Errors boş değilse hiçbir kayıt yazılmamıştır.
type ImportResult struct {
	ValidCount int
	ErrorCount int
	Errors     []ImportError
	Imported   []uuid.UUID // yalnızca başarılı commit'te, dosya sırasıyla yeni soru kimlikleri
}

// importColumns iç sütun adlarıdır (CSV'de başlık olarak da kabul edilir; dil eki `_tr`, `_en`).
func importColumns() []string {
	var cols []string
	for _, base := range []string{"text", "passage"} {
		for _, l := range models.SupportedLocales {
			cols = append(cols, base+"_"+l)
		}
	}
	for i := 1; i <= importMaxOptions; i++ {
		for _, l := range models.SupportedLocales {
			cols = append(cols, fmt.Sprintf("option%d_%s", i, l))
		}
	}
	cols = append(cols, "type", "correct", "time_limit_sec", "points", "answer_mode")
	for _, l := range models.SupportedLocales {
		cols = append(cols, "explanation_"+l)
	}
	return cols
}

// ---- ayrıştırma ve doğrulama

// importRow tek veri satırıdır; line dosyadaki satır numarasıdır.
type importRow struct {
	line  int
	cells []string
}

// importSheet tek tablodur: CSV'nin kendisi (name boş) ya da Excel sayfası. idx iç sütun adı → konumdur.
type importSheet struct {
	name, loc  string
	header     []string
	headerLine int
	rows       []importRow
	idx        map[string]int
}

// sizeCode saklanmak üzere olan satır (ya da başlık) sınırları aşıyorsa hata kodunu döner.
func (sh *importSheet) sizeCode(cells []string) string {
	switch {
	case len(cells) > importMaxCols:
		return CodeTooManyColumns
	case len(sh.rows) >= importMaxRawRows:
		return CodeTooManyRows
	}
	return ""
}

func (sh *importSheet) cell(row importRow, name string) string {
	i, ok := sh.idx[name]
	if !ok || i >= len(row.cells) {
		return ""
	}
	return strings.TrimSpace(row.cells[i])
}

// label sütunun raporda görünen adıdır: dosyadaki başlık; başlık yoksa Excel'de insan adı, CSV'de iç ad.
func (sh *importSheet) label(name string) string {
	if i, ok := sh.idx[name]; ok {
		return strings.TrimSpace(sh.header[i])
	}
	if sh.name == "" || name == "" {
		return name
	}
	return columnLabel(sh.loc, strings.TrimSuffix(name, "_"+sh.loc))
}

// content satırın "No" dışında dolu hücresi olup olmadığıdır (şablonda numaralar hazır gelir).
func (sh *importSheet) content(row importRow) bool {
	no, has := sh.idx["no"]
	for i, c := range row.cells {
		if strings.TrimSpace(c) != "" && (!has || i != no) {
			return true
		}
	}
	return false
}

type importCtx struct {
	comp    *models.Quiz
	errs    []ImportError
	errsAll int
	// locate satır hatasını dosyadaki sayfa, satır ve başlığa çevirir (çeviri ayrı sayfada olabilir).
	locate func(row int, col string) (string, int, string)
}

func (c *importCtx) add(row int, col, code string) {
	sheet := ""
	if c.locate != nil {
		sheet, row, col = c.locate(row, col)
	}
	c.addAt(sheet, row, col, code)
}

func (c *importCtx) addAt(sheet string, row int, col, code string) {
	c.errsAll++
	if len(c.errs) < importMaxReportedErrors {
		c.errs = append(c.errs, ImportError{Sheet: sheet, Row: row, Column: col, Code: code})
	}
}

// lineOf byte konumunun satır numarasını (1'den) döner.
func lineOf(data []byte, off int) int { return bytes.Count(data[:off], []byte{'\n'}) + 1 }

// detectComma başlık satırına göre ayırıcıyı seçer: Türkçe Excel `;` ile kaydeder.
func detectComma(data []byte) rune {
	line := data
	if i := bytes.IndexByte(data, '\n'); i >= 0 {
		line = data[:i]
	}
	if bytes.Count(line, []byte{';'}) > bytes.Count(line, []byte{','}) {
		return ';'
	}
	return ','
}

// parsedRow doğrulanmış bir satırdır.
type parsedRow struct {
	row   int
	built *builtQuestion
}

// read dosyayı içeriğine göre Excel ya da CSV olarak okur; hata yoksa en az bir sayfa döner.
func (c *importCtx) read(data []byte) []importSheet {
	if bytes.HasPrefix(data, []byte("PK\x03\x04")) {
		return c.readXLSX(data)
	}
	return c.readCSV(data)
}

// result sayıları ve hataları rapora çevirir.
func (c *importCtx) result(valid int) *ImportResult {
	res := &ImportResult{ValidCount: valid, ErrorCount: c.errsAll, Errors: c.errs}
	if res.Errors == nil {
		res.Errors = []ImportError{}
	}
	return res
}

// readCSV dosyayı tek tablo olarak okur; hata eklenirse nil döner.
func (c *importCtx) readCSV(data []byte) []importSheet {
	data = bytes.TrimPrefix(data, []byte("\uFEFF"))
	if len(bytes.TrimSpace(data)) == 0 {
		c.add(0, "", CodeEmptyFile)
		return nil
	}
	if !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 {
		off := 0
		for off < len(data) {
			ru, size := utf8.DecodeRune(data[off:])
			if (ru == utf8.RuneError && size <= 1) || ru == 0 {
				break
			}
			off += size
		}
		c.add(lineOf(data, min(off, len(data))), "", CodeInvalidEncoding)
		return nil
	}
	cr := csv.NewReader(bytes.NewReader(data))
	cr.Comma = detectComma(data)
	cr.FieldsPerRecord = -1
	header, err := cr.Read()
	if err != nil {
		c.add(csvErrLine(err, 1), "", CodeInvalidCSV)
		return nil
	}
	sh := importSheet{loc: c.comp.DefaultLocale, header: header, headerLine: 1}
	if code := sh.sizeCode(header); code != "" {
		c.add(1, "", code)
		return nil
	}
	for {
		rec, err := cr.Read()
		if errors.Is(err, io.EOF) {
			return []importSheet{sh}
		}
		if err != nil {
			c.add(csvErrLine(err, 0), "", CodeInvalidCSV)
			return nil
		}
		line, _ := cr.FieldPos(0)
		if !blankRecord(rec) {
			if code := sh.sizeCode(rec); code != "" {
				c.add(line, "", code)
				return nil
			}
			sh.rows = append(sh.rows, importRow{line: line, cells: rec})
		}
	}
}

// index başlıkları iç sütun adlarına bağlar ve boş satırları atar.
func (c *importCtx) index(sh *importSheet, main bool) {
	sh.idx = map[string]int{}
	for i, h := range sh.header {
		if sh.name != "" && strings.TrimSpace(h) == "" && !slices.ContainsFunc(sh.rows, func(r importRow) bool {
			return i < len(r.cells) && strings.TrimSpace(r.cells[i]) != ""
		}) {
			continue // Excel'de başlıksız ve tamamen boş sütun
		}
		name, ok := canonicalColumn(h, sh.loc)
		if ok && !main && name != "no" && !strings.HasSuffix(name, "_"+sh.loc) {
			ok = false // çeviri sayfasında yalnız metin sütunları vardır
		}
		if !ok {
			c.addAt(sh.name, sh.headerLine, "#"+strconv.Itoa(i+1), CodeUnknownColumn)
			continue
		}
		if _, dup := sh.idx[name]; dup {
			c.addAt(sh.name, sh.headerLine, strings.TrimSpace(h), CodeDuplicateColumn)
			continue
		}
		sh.idx[name] = i
	}
	sh.rows = slices.DeleteFunc(sh.rows, func(r importRow) bool { return !sh.content(r) })
}

// byNumber satırları "No" değerine göre dizer; boş numara satırın sırasıdır.
func (c *importCtx) byNumber(sh *importSheet) map[string]importRow {
	out := make(map[string]importRow, len(sh.rows))
	for i, row := range sh.rows {
		no := rowNumber(sh, row, i)
		if _, dup := out[no]; dup {
			c.addAt(sh.name, row.line, sh.label("no"), CodeDuplicateNumber)
		}
		out[no] = row
	}
	return out
}

func rowNumber(sh *importSheet, row importRow, i int) string {
	if no := sh.cell(row, "no"); no != "" {
		return no
	}
	return strconv.Itoa(i + 1)
}

// parseImport veriyi ayrıştırıp doğrular. Dönen satırlar yalnızca hatasız dosyada anlamlıdır.
func parseImport(r *repository.Repo, comp *models.Quiz, data []byte) ([]parsedRow, *importCtx) {
	ic := &importCtx{comp: comp}
	sheets := ic.read(data)
	if ic.errsAll > 0 {
		return nil, ic
	}
	for i := range sheets {
		ic.index(&sheets[i], i == 0)
	}
	main := &sheets[0]
	def := comp.DefaultLocale
	if main.idx != nil {
		required := []string{"text_" + def, "correct"}
		if _, typed := main.idx["type"]; !typed {
			required = append(required, "option1_"+def, "option2_"+def) // tür sütunu yoksa hepsi çoktan seçmelidir
		}
		for _, req := range required {
			if _, ok := main.idx[req]; !ok {
				ic.addAt(main.name, main.headerLine, main.label(req), CodeMissingColumn)
			}
		}
	}
	if ic.errsAll > 0 {
		return nil, ic
	}
	for i := range sheets {
		if len(sheets[i].rows) > importMaxRows {
			ic.addAt(sheets[i].name, sheets[i].rows[importMaxRows].line, "", CodeTooManyRows)
			return nil, ic
		}
	}

	trans := map[string]map[string]importRow{}
	sheetOf := map[string]*importSheet{}
	for i := range sheets[1:] {
		sh := &sheets[i+1]
		trans[sh.loc], sheetOf[sh.loc] = ic.byNumber(sh), sh
	}
	if len(trans) > 0 {
		numbers := ic.byNumber(main)
		for i := range sheets[1:] {
			sh := &sheets[i+1]
			for j, row := range sh.rows {
				if _, ok := numbers[rowNumber(sh, row, j)]; !ok {
					ic.addAt(sh.name, row.line, sh.label("no"), CodeUnmatchedNumber)
				}
			}
		}
	}

	var rows []parsedRow
	for i, row := range main.rows {
		if len(row.cells) > len(main.header) {
			ic.addAt(main.name, row.line, "", CodeTooManyColumns)
			continue
		}
		no := rowNumber(main, row, i)
		// source hücrenin geldiği sayfa ve satırdır: çeviri sayfası varsa o, yoksa ana sayfa.
		source := func(name string) (*importSheet, importRow) {
			if k := strings.LastIndexByte(name, '_'); k >= 0 {
				if t, ok := trans[name[k+1:]][no]; ok {
					return sheetOf[name[k+1:]], t
				}
			}
			return main, row
		}
		ic.locate = func(_ int, col string) (string, int, string) {
			sh, src := source(col)
			return sh.name, src.line, sh.label(col)
		}
		if b := ic.row(r, row.line, func(name string) string { sh, src := source(name); return sh.cell(src, name) }); b != nil {
			rows = append(rows, parsedRow{row: row.line, built: b})
		}
		ic.locate = nil
	}
	if len(main.rows) == 0 {
		ic.add(0, "", CodeEmptyFile)
	}
	return rows, ic
}

func blankRecord(rec []string) bool {
	for _, c := range rec {
		if strings.TrimSpace(c) != "" {
			return false
		}
	}
	return true
}

func csvErrLine(err error, fallback int) int {
	var pe *csv.ParseError
	if errors.As(err, &pe) && pe.Line > 0 {
		return pe.Line
	}
	return fallback
}

// localized bir metin alanının dil sütunlarını okur ve hücre kurallarını sütun bazında denetler.
// Dönen değer ok=false ise en az bir hata eklenmiştir.
func (ic *importCtx) localized(row int, base string, rule textRule, cell func(string) string) (models.LocalizedText, bool) {
	out := models.LocalizedText{}
	ok := true
	for _, l := range models.SupportedLocales {
		col := base + "_" + l
		v := cell(col)
		if v == "" {
			continue
		}
		if !contains(ic.comp.ContentLocales, l) {
			ic.add(row, col, "unsupported_locale")
			ok = false
			continue
		}
		cv, clean := cleanText(v, rule.multiline)
		switch {
		case !clean:
			ic.add(row, col, "validation_failed")
			ok = false
		case utf8.RuneCountInString(cv) > rule.max:
			ic.add(row, col, CodeTooLong)
			ok = false
		case cv != "":
			out[l] = cv
		}
	}
	return out, ok
}

// row tek satırı doğrular; hatasızsa buildQuestion çıktısını döner.
func (ic *importCtx) row(r *repository.Repo, row int, cell func(string) string) *builtQuestion {
	before := ic.errsAll
	def := ic.comp.DefaultLocale
	in := QuestionInput{}

	text, ok := ic.localized(row, "text", ruleQuestion, cell)
	if ok && text[def] == "" {
		ic.add(row, "text_"+def, "missing_default_locale")
	}
	in.Text = text
	in.Passage, ok = ic.localized(row, "passage", rulePassage, cell)
	if ok && len(in.Passage) > 0 && in.Passage[def] == "" {
		ic.add(row, "passage_"+def, "missing_default_locale")
	}
	in.Explanation, ok = ic.localized(row, "explanation", ruleExplanation, cell)
	if ok && len(in.Explanation) > 0 && in.Explanation[def] == "" {
		ic.add(row, "explanation_"+def, "missing_default_locale")
	}

	switch in.Type = questionType(cell("type")); in.Type {
	case "":
		ic.add(row, "type", CodeUnknownType)
	case questiontypes.Versus:
		ic.add(row, "type", CodeVersusImport)
	case questiontypes.MultipleChoice:
		in.Options = ic.choices(row, cell)
	default:
		ic.noOptions(row, cell)
		ic.fixedAnswer(row, cell("correct"), &in)
	}

	if v := cell("time_limit_sec"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < minTimeSec || n > maxTimeSec {
			ic.add(row, "time_limit_sec", "validation_failed")
		} else {
			in.TimeLimitSec = &n
		}
	}
	if v := cell("points"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 10000 {
			ic.add(row, "points", "validation_failed")
		} else {
			in.Points = &n
		}
	}
	if raw := cell("answer_mode"); raw != "" {
		v := strings.ToLower(raw)
		for mode, labels := range answerModeLabels {
			if matchesAny(raw, labels) {
				v = mode
			}
		}
		if !validAnswerMode(v) {
			ic.add(row, "answer_mode", "validation_failed")
		} else {
			in.AnswerMode = &v
		}
	}
	if ic.errsAll != before {
		return nil
	}
	if in.Type == questiontypes.MultipleChoice && len(in.Options) < 2 {
		ic.add(row, "", "option_count")
		return nil
	}
	// Son kapı: tek doğrulama kaynağı.
	b, err := buildQuestion(r, ic.comp, in, nil)
	if err != nil {
		code := Code(err)
		if code == "" {
			code = "validation_failed"
		}
		ic.add(row, "", code)
		return nil
	}
	return b
}

// questionType "Tür" hücresini iç ada çevirir; boş hücre çoktan seçmelidir, tanınmayan "" döner.
func questionType(v string) string {
	if v == "" {
		return questiontypes.MultipleChoice
	}
	squash := func(s string) string { return strings.ReplaceAll(normLabel(s), " ", "") }
	for typ, labels := range questionTypeLabels {
		if n := squash(v); n == typ || n == squash(labels[0]) || n == squash(labels[1]) {
			return typ
		}
	}
	// Girişler şablona sığmaz; tür tanınır ki satır "bilinmeyen tür" yerine anlaşılır hata alsın.
	switch squash(v) {
	case questiontypes.Versus, "omubumu", "thisorthat":
		return questiontypes.Versus
	}
	return ""
}

// noOptions şıksız türlerde A–F'nin boş olmasını ister (yazılan şık sessizce düşmesin).
func (ic *importCtx) noOptions(row int, cell func(string) string) {
	for i := 1; i <= importMaxOptions; i++ {
		for _, l := range models.SupportedLocales {
			if name := fmt.Sprintf("option%d_%s", i, l); cell(name) != "" {
				ic.add(row, name, CodeOptionsNotUsed)
			}
		}
	}
}

// fixedAnswer doğru/yanlış ve tahmin sorusunun "Doğru" hücresini okur.
func (ic *importCtx) fixedAnswer(row int, v string, in *QuestionInput) {
	if in.Type == questiontypes.Numeric {
		n, err := strconv.ParseFloat(strings.Replace(v, ",", ".", 1), 64)
		if err != nil || math.IsNaN(n) || math.Abs(n) > maxNumericAnswer {
			ic.add(row, "correct", CodeNumericAnswer)
			return
		}
		in.CorrectValue = &n
		return
	}
	switch normLabel(v) {
	case "doğru", "true", "d", "t", "a", "1":
		in.Options = []OptionInput{{IsCorrect: true}, {}}
	case "yanliş", "false", "y", "f", "b", "2", "0":
		in.Options = []OptionInput{{}, {IsCorrect: true}}
	default:
		ic.add(row, "correct", CodeTrueFalseAnswer)
	}
}

// choices çoktan seçmeli sorunun şıklarını ve doğru şık(lar)ını okur.
func (ic *importCtx) choices(row int, cell func(string) string) []OptionInput {
	def := ic.comp.DefaultLocale
	// Şıklar: 1'den başlayıp aralıksız dolu olmalı (boşluktan sonra dolu şık hatadır).
	var opts []OptionInput
	gap := false
	for i := 1; i <= importMaxOptions; i++ {
		base := fmt.Sprintf("option%d", i)
		t, ook := ic.localized(row, base, ruleOption, cell)
		if len(t) == 0 {
			if ook {
				gap = true // bu şık boş
			}
			continue
		}
		if t[def] == "" {
			ic.add(row, base+"_"+def, "missing_default_locale")
			continue
		}
		if gap {
			ic.add(row, base+"_"+def, "validation_failed")
			continue
		}
		opts = append(opts, OptionInput{Text: t})
	}

	// Doğru şık(lar): 1–6 ya da A–F; birden çoksa virgülle ("A,C").
	marked, bad := 0, false
	for _, part := range strings.Split(strings.ToUpper(cell("correct")), ",") {
		v := strings.TrimSpace(part)
		correct := -1
		switch {
		case len(v) == 1 && v[0] >= 'A' && v[0] <= 'F':
			correct = int(v[0] - 'A')
		case v != "":
			if n, err := strconv.Atoi(v); err == nil && n >= 1 && n <= importMaxOptions {
				correct = n - 1
			}
		}
		switch {
		case correct >= 0 && correct < len(opts):
			opts[correct].IsCorrect = true
			marked++
		case v != "":
			bad = true // "A, Z": yanlış harf sessizce düşmesin
		}
	}
	if marked == 0 || bad {
		ic.add(row, "correct", "correct_option_required")
	}
	return opts
}

// ---- servis

// ImportQuestions quiz'in sonuna dosyadaki soruları ekler. commit=false önizlemedir (hiçbir şey
// yazılmaz). commit=true tek transaction'dadır ve quiz satırını kilitler: tek hata varsa hiçbir kayıt
// yazılmaz ve Errors dolu döner. Quiz yoksa ErrNotFound.
func (s *Studio) ImportQuestions(ctx context.Context, quizID uuid.UUID, data []byte, commit bool) (*ImportResult, error) {
	if !commit {
		return s.runImport(s.store.Repo(ctx), quizID, data, false)
	}
	var res *ImportResult
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		var err error
		res, err = s.runImport(r, quizID, data, true)
		return err
	})
	if err != nil {
		return nil, err
	}
	return res, nil
}

func (s *Studio) runImport(r *repository.Repo, quizID uuid.UUID, data []byte, commit bool) (*ImportResult, error) {
	find := r.FindQuiz
	if commit {
		find = r.LockQuiz
	}
	q, err := find(quizID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	rows, ic := parseImport(r, q, data)
	if ic.errsAll == 0 {
		n, err := r.CountQuizQuestions(quizID)
		if err != nil {
			return nil, fmt.Errorf("count questions: %w", err)
		}
		if int(n)+len(rows) > maxQuestionsPerQuiz {
			ic.add(0, "", ErrQuestionLimit.Code)
		}
	}
	res := ic.result(len(rows))
	if ic.errsAll > 0 || !commit {
		return res, nil
	}
	now := s.clock.Now()
	for _, pr := range rows {
		pos, err := r.NextQuestionPosition(quizID)
		if err != nil {
			return nil, fmt.Errorf("next question position: %w", err)
		}
		qq := questionFromFields(quizID, pos, pr.built.fields)
		if err := r.CreateQuestion(&qq); err != nil {
			return nil, fmt.Errorf("create question: %w", err)
		}
		if err := r.ReplaceOptions(qq.ID, optionRows(qq.ID, pr.built.options, nil, now)); err != nil {
			return nil, err
		}
		res.Imported = append(res.Imported, qq.ID)
	}
	if err := r.TouchQuiz(quizID, now); err != nil {
		return nil, err
	}
	return res, nil
}
