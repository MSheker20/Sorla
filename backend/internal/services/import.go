package services

import (
	"bytes"
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya soru CSV içe aktarmasıdır (PC §8.5, S12). Yalnızca CSV; dosya diske yazılmaz, bellekte
// (sınırlı) ayrıştırılır. Soru kuralları buildQuestion ile aynıdır (tek doğrulama kaynağı); bu
// dosya yalnızca hatayı sütuna bağlamak için hücre bazlı ön denetim yapar. Hata raporunda hücre
// içeriği yankılanmaz: yalnızca satır numarası, sütun adı ve kararlı kod vardır.

// İçe aktarma sınırları.
const (
	// ImportMaxBytes yüklenen CSV dosyasının üst sınırıdır (1 MiB).
	ImportMaxBytes = 1 << 20
	// importMaxRows veri satırı üst sınırıdır (etap başına soru sınırıyla aynı).
	importMaxRows = maxQuestionsPerStage
	// importMaxCols başlıktaki sütun sayısı üst sınırıdır.
	importMaxCols = 40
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
)

// ImportError rapordaki tek hatadır. Row dosyadaki satır numarasıdır (başlık = 1; çok satırlı
// tırnaklı hücrede kaydın başladığı satır); 0 dosya düzeyi hatadır. Column sütun adı ("" ya da
// "#<sıra>": adı bilinmeyen/yinelenen sütun).
type ImportError struct {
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
	// CompetitionStatus commit sonrası yarışmanın durumudur (`ready` içerik değişince `draft`'a düşer, PC §3.3).
	CompetitionStatus string
	compID            uuid.UUID
}

// importColumns şablonun sütun sırasıdır (başlıklar küçük harf; dil eki `_tr`, `_en`).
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
	cols = append(cols, "correct", "time_limit_sec", "points", "answer_mode")
	for _, l := range models.SupportedLocales {
		cols = append(cols, "explanation_"+l)
	}
	return cols
}

// ImportTemplateCSV örnek şablonu (UTF-8 BOM'lu) döner: başlık + iki örnek satır.
func ImportTemplateCSV() []byte {
	cols := importColumns()
	ex := func(vals map[string]string) []string {
		row := make([]string, len(cols))
		for i, c := range cols {
			row[i] = vals[c]
		}
		return row
	}
	rows := [][]string{cols,
		ex(map[string]string{"text_tr": "Türkiye'nin başkenti neresidir?", "text_en": "What is the capital of Turkey?",
			"option1_tr": "Ankara", "option1_en": "Ankara", "option2_tr": "İstanbul", "option2_en": "Istanbul",
			"option3_tr": "İzmir", "option3_en": "Izmir", "correct": "1", "time_limit_sec": "20", "points": "10",
			"answer_mode": "players", "explanation_tr": "Başkent 1923'ten beri Ankara'dır.", "explanation_en": "The capital has been Ankara since 1923."}),
		ex(map[string]string{"text_tr": "Aşağıdaki dizeyi tamamlayın.", "passage_tr": "Bir varmış, bir yokmuş,\nevvel zaman içinde...",
			"option1_tr": "Develer tellal iken", "option2_tr": "Pireler berber iken", "correct": "B"}),
	}
	var buf bytes.Buffer
	buf.WriteString("\uFEFF")
	w := csv.NewWriter(&buf)
	w.UseCRLF = true
	_ = w.WriteAll(rows) // bytes.Buffer'a yazım hata vermez
	return buf.Bytes()
}

// ---- ayrıştırma ve doğrulama

type importCtx struct {
	comp    *models.Competition
	errs    []ImportError
	errsAll int
}

func (c *importCtx) add(row int, col, code string) {
	c.errsAll++
	if len(c.errs) < importMaxReportedErrors {
		c.errs = append(c.errs, ImportError{Row: row, Column: col, Code: code})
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

// parseImport veriyi ayrıştırıp doğrular. Dönen satırlar yalnızca hatasız dosyada anlamlıdır.
func parseImport(r *repository.Repo, comp *models.Competition, data []byte) ([]parsedRow, *importCtx) {
	ic := &importCtx{comp: comp}
	data = bytes.TrimPrefix(data, []byte("\uFEFF"))
	if len(bytes.TrimSpace(data)) == 0 {
		ic.add(0, "", CodeEmptyFile)
		return nil, ic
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
		ic.add(lineOf(data, min(off, len(data))), "", CodeInvalidEncoding)
		return nil, ic
	}

	cr := csv.NewReader(bytes.NewReader(data))
	cr.Comma = detectComma(data)
	cr.FieldsPerRecord = -1
	cr.ReuseRecord = false

	header, err := cr.Read()
	if err != nil {
		ic.add(csvErrLine(err, 1), "", CodeInvalidCSV)
		return nil, ic
	}
	if len(header) > importMaxCols {
		ic.add(1, "", CodeTooManyColumns)
		return nil, ic
	}
	known := map[string]bool{}
	for _, c := range importColumns() {
		known[c] = true
	}
	idx := map[string]int{}
	headerOK := true
	for i, h := range header {
		name := strings.ToLower(strings.TrimSpace(h))
		switch {
		case !known[name]:
			ic.add(1, "#"+strconv.Itoa(i+1), CodeUnknownColumn)
			headerOK = false
		case idx[name] != 0:
			ic.add(1, name, CodeDuplicateColumn)
			headerOK = false
		default:
			idx[name] = i + 1 // 0 = yok; gerçek indeks değer-1
		}
	}
	def := comp.DefaultLocale
	for _, req := range []string{"text_" + def, "option1_" + def, "option2_" + def, "correct"} {
		if idx[req] == 0 {
			ic.add(1, req, CodeMissingColumn)
			headerOK = false
		}
	}
	if !headerOK {
		return nil, ic
	}

	var rows []parsedRow
	n := 0
	for {
		rec, err := cr.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			ic.add(csvErrLine(err, 0), "", CodeInvalidCSV)
			return nil, ic
		}
		line, _ := cr.FieldPos(0)
		if blankRecord(rec) {
			continue
		}
		n++
		if n > importMaxRows {
			ic.add(line, "", CodeTooManyRows)
			return nil, ic
		}
		if len(rec) > len(header) {
			ic.add(line, "", CodeTooManyColumns)
			continue
		}
		cell := func(name string) string {
			i := idx[name]
			if i == 0 || i-1 >= len(rec) {
				return ""
			}
			return strings.TrimSpace(rec[i-1])
		}
		if b := ic.row(r, line, cell); b != nil {
			rows = append(rows, parsedRow{row: line, built: b})
		}
	}
	if n == 0 {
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

	// Doğru şık: 1–6 ya da A–F.
	correct := -1
	switch v := strings.ToUpper(cell("correct")); {
	case len(v) == 1 && v[0] >= 'A' && v[0] <= 'F':
		correct = int(v[0] - 'A')
	case v != "":
		if n, err := strconv.Atoi(v); err == nil && n >= 1 && n <= importMaxOptions {
			correct = n - 1
		}
	}
	if correct < 0 || correct >= len(opts) {
		if len(opts) >= 2 || correct < 0 {
			ic.add(row, "correct", "exactly_one_correct_required")
		}
	} else {
		opts[correct].IsCorrect = true
	}
	in.Options = opts

	if v := cell("time_limit_sec"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 5 || n > 300 {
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
	if v := strings.ToLower(cell("answer_mode")); v != "" {
		if !validAnswerMode(v) {
			ic.add(row, "answer_mode", "validation_failed")
		} else {
			in.AnswerMode = &v
		}
	}
	if ic.errsAll != before {
		return nil
	}
	if len(opts) < 2 {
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

// ---- servis

// ImportQuestions etabın sonuna CSV'deki soruları ekler. commit=false önizlemedir (hiçbir şey
// yazılmaz). commit=true tek transaction'dadır: tek hata varsa hiçbir kayıt yazılmaz ve Errors
// dolu döner. Etap/yarışma yoksa ErrNotFound.
func (s *Studio) ImportQuestions(ctx context.Context, stageID uuid.UUID, data []byte, commit bool) (*ImportResult, error) {
	if !commit {
		res, _, err := s.runImport(s.store.Repo(ctx), stageID, data, false)
		return res, err
	}
	var res *ImportResult
	var compID uuid.UUID
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		var err error
		res, status, err = s.runImport(r, stageID, data, true)
		compID = res.compID
		return err
	})
	if err != nil {
		return nil, err
	}
	res.CompetitionStatus = status
	if len(res.Imported) > 0 {
		s.contentChanged(compID, status)
	}
	return res, nil
}

func (s *Studio) runImport(r *repository.Repo, stageID uuid.UUID, data []byte, commit bool) (*ImportResult, string, error) {
	st, err := r.FindStage(stageID)
	if err != nil {
		return nil, "", mapRepoErr(err)
	}
	find := r.FindCompetition
	if commit {
		find = r.LockCompetition // kilit sırası: yarışma → etap (PC §4.4)
	}
	c, err := find(st.CompetitionID)
	if err != nil {
		return nil, "", mapRepoErr(err)
	}
	if commit {
		if _, err := r.LockStage(stageID); err != nil {
			return nil, "", mapRepoErr(err)
		}
	}
	rows, ic := parseImport(r, c, data)
	res := &ImportResult{ValidCount: len(rows), compID: c.ID}
	if ic.errsAll == 0 {
		n, err := r.CountQuestions(stageID)
		if err != nil {
			return nil, "", fmt.Errorf("count questions: %w", err)
		}
		if int(n)+len(rows) > maxQuestionsPerStage {
			ic.add(0, "", ErrQuestionLimit.Code)
		}
	}
	res.ErrorCount = ic.errsAll
	res.Errors = ic.errs
	if res.Errors == nil {
		res.Errors = []ImportError{}
	}
	if ic.errsAll > 0 {
		return res, c.Status, nil
	}
	if !commit {
		return res, c.Status, nil
	}
	for _, pr := range rows {
		id, err := s.insertQuestion(r, stageID, pr.built)
		if err != nil {
			return nil, "", err
		}
		res.Imported = append(res.Imported, id)
	}
	status := c.Status
	if err := touchContent(r, c.ID, s.clock.Now(), &status); err != nil {
		return nil, "", err
	}
	return res, status, nil
}
