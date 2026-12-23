package controllers_test

import (
	"archive/zip"
	"bytes"
	"encoding/csv"
	"fmt"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/xuri/excelize/v2"
)

// Soru içe aktarma (PC §8.5, S12): önizleme, tek transaction'lı commit, sınırlar, bozuk dosyalar.

var importHeader = []string{"text_tr", "text_en", "option1_tr", "option2_tr", "option3_tr", "correct", "time_limit_sec", "points"}

func csvBytes(t *testing.T, rows [][]string) []byte {
	t.Helper()
	var b bytes.Buffer
	w := csv.NewWriter(&b)
	require.NoError(t, w.WriteAll(rows))
	return b.Bytes()
}

// validRows başlık + n geçerli satır üretir.
func validRows(n int) [][]string {
	rows := [][]string{importHeader}
	for i := 1; i <= n; i++ {
		rows = append(rows, []string{fmt.Sprintf("Soru %d?", i), fmt.Sprintf("Question %d?", i), "A şıkkı", "B şıkkı", "C şıkkı", "2", "25", "15"})
	}
	return rows
}

// upload multipart/form-data ile dosya yollar (field adı `file`).
func (s *studioEnv) upload(path, filename string, content []byte, tok string) *httptest.ResponseRecorder {
	s.t.Helper()
	return s.uploadField(path, "file", filename, content, tok)
}

func (s *studioEnv) uploadField(path, field, filename string, content []byte, tok string) *httptest.ResponseRecorder {
	s.t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fw, err := mw.CreateFormFile(field, filename)
	require.NoError(s.t, err)
	_, err = fw.Write(content)
	require.NoError(s.t, err)
	require.NoError(s.t, mw.Close())
	req := httptest.NewRequest(http.MethodPost, "/api/v1"+path, &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	if tok != "" {
		req.Header.Set("Authorization", "Bearer "+tok)
	}
	rec := httptest.NewRecorder()
	s.r.ServeHTTP(rec, req)
	return rec
}

func (s *studioEnv) questionCount(quizID string) int {
	s.t.Helper()
	var n int64
	require.NoError(s.t, testDB.Model(&models.Question{}).Where("quiz_id = ?", quizID).Count(&n).Error)
	return int(n)
}

type importSetup struct {
	*studioEnv
	quiz string
	path string
}

func newImportSetup(t *testing.T, quizExtra obj) *importSetup {
	t.Helper()
	s := newStudioEnv(t)
	quiz := s.newQuiz(quizExtra)
	return &importSetup{studioEnv: s, quiz: quiz, path: "/quizzes/" + quiz + "/questions/import"}
}

func (i *importSetup) preview(content []byte) obj {
	i.t.Helper()
	return data(i.t, i.upload(i.path+"?mode=preview", "q.csv", content, i.tok), http.StatusOK)
}

func errList(d obj) []obj {
	var out []obj
	for _, e := range d["errors"].([]any) {
		out = append(out, e.(obj))
	}
	return out
}

// fillSheet şablonun ilk boş satırlarını doldurur (ilk sütun No hazırdır).
func fillSheet(t *testing.T, f *excelize.File, sheet string, rows ...[]any) {
	t.Helper()
	for i, row := range rows {
		require.NoError(t, f.SetSheetRow(sheet, fmt.Sprintf("B%d", i+2), &row))
	}
}

func xlsxBytes(t *testing.T, f *excelize.File) []byte {
	t.Helper()
	buf, err := f.WriteToBuffer()
	require.NoError(t, err)
	return buf.Bytes()
}

func (i *importSetup) template(lang string) *excelize.File {
	i.t.Helper()
	rec := i.do(http.MethodGet, "/quizzes/"+i.quiz+"/import-template.xlsx?lang="+lang, nil)
	require.Equal(i.t, http.StatusOK, rec.Code, rec.Body.String())
	assert.Contains(i.t, rec.Header().Get("Content-Disposition"), `filename="sorla-question-template.xlsx"`)
	f, err := excelize.OpenReader(bytes.NewReader(rec.Body.Bytes()))
	require.NoError(i.t, err)
	return f
}

// TestImportTemplateRoundTrip: şablon doldurulup geri yüklenir; çeviri kendi sayfasından No ile eşleşir.
func TestImportTemplateRoundTrip(t *testing.T) {
	for _, lang := range []string{"tr", "en"} {
		t.Run(lang, func(t *testing.T) {
			im := newImportSetup(t, nil)
			f := im.template(lang)
			main := map[string]string{"tr": "Sorular", "en": "Questions"}[lang]
			assert.Equal(t, []string{main, "English", map[string]string{"tr": "Nasıl doldurulur", "en": "How to fill in"}[lang]}, f.GetSheetList())
			// Boş şablon: hazır numaralar soru sayılmaz.
			assert.Equal(t, "empty_file", errList(im.preview(xlsxBytes(t, f)))[0]["code"])

			mode := map[string]string{"tr": "İkisi", "en": "Both"}[lang]
			fillSheet(t, f, main,
				[]any{"Başkent?", nil, "Ankara", "İzmir", nil, nil, nil, nil, "A", 25, 15, "Açıklama", "Pasaj\nikinci satır", mode},
				[]any{"=1+1 kaçtır?", nil, "1/2", 3, nil, nil, nil, nil, "a, B"})
			require.NoError(t, f.SetSheetRow("English", "A2", &[]any{2, "What is 1+1?"}))
			require.NoError(t, f.SetSheetRow("English", "A3", &[]any{1, "Capital?", "Ankara", "Izmir"}))
			d := data(t, im.upload(im.path+"?mode=commit", "q.xlsx", xlsxBytes(t, f), im.tok), http.StatusCreated)
			assert.EqualValues(t, 2, d["imported_count"])
			list := listData(t, im.do(http.MethodGet, "/quizzes/"+im.quiz+"/questions", nil))
			q0, q1 := list[0].(obj), list[1].(obj)
			assert.Equal(t, obj{"tr": "Başkent?", "en": "Capital?"}, q0["text"])
			assert.Equal(t, "both", q0["answer_mode"])
			assert.EqualValues(t, 25, q0["time_limit_sec"])
			assert.EqualValues(t, 15, q0["points"])
			assert.Equal(t, "Pasaj\nikinci satır", q0["passage"].(obj)["tr"])
			assert.Equal(t, obj{"tr": "İzmir", "en": "Izmir"}, q0["options"].([]any)[1].(obj)["text"])
			assert.Equal(t, "What is 1+1?", q1["text"].(obj)["en"])
			assert.Equal(t, "1/2", q1["options"].([]any)[0].(obj)["text"].(obj)["tr"])
			assert.Equal(t, true, q1["options"].([]any)[0].(obj)["is_correct"])
			assert.Equal(t, true, q1["options"].([]any)[1].(obj)["is_correct"])
		})
	}
}

// TestImportXLSXErrorsNameSheetAndHeader: hata dosyadaki sayfayı, satırı ve görünen başlığı söyler.
func TestImportXLSXErrorsNameSheetAndHeader(t *testing.T) {
	im := newImportSetup(t, nil)
	f := im.template("tr")
	fillSheet(t, f, "Sorular", []any{"S1", nil, "A", "B", nil, nil, nil, nil, "A", 3}, []any{"S2", nil, "A", "B", nil, nil, nil, nil, "A, Z"})
	require.NoError(t, f.SetSheetRow("English", "A2", &[]any{1, "Q1", strings.Repeat("x", 141)}))
	errs := errList(im.preview(xlsxBytes(t, f)))
	assert.ElementsMatch(t, []obj{
		{"sheet": "English", "row": 2.0, "column": "A", "code": "too_long"},
		{"sheet": "Sorular", "row": 2.0, "column": "Süre (sn)", "code": "validation_failed"},
		{"sheet": "Sorular", "row": 3.0, "column": "Doğru", "code": "correct_option_required"},
	}, errs)

	f = im.template("tr")
	fillSheet(t, f, "Sorular", []any{"S1", nil, "A", "B", nil, nil, nil, nil, "A"})
	require.NoError(t, f.SetSheetRow("English", "A2", &[]any{1, "Q1"}))
	require.NoError(t, f.SetSheetRow("English", "A3", &[]any{1, "Q1 again"}))
	require.NoError(t, f.SetSheetRow("English", "A4", &[]any{9, "Nobody"}))
	assert.Equal(t, []obj{
		{"sheet": "English", "row": 3.0, "column": "No", "code": "duplicate_number"},
		{"sheet": "English", "row": 4.0, "column": "No", "code": "unmatched_number"},
	}, errList(im.preview(xlsxBytes(t, f))))

	require.NoError(t, f.SetSheetName("English", "İngilizcesi"))
	assert.Equal(t, "unknown_sheet", errList(im.preview(xlsxBytes(t, f)))[0]["code"], "adı bozulan çeviri sayfası sessizce atlanmaz")

	assert.Equal(t, "invalid_xlsx", errList(im.preview([]byte("PK\x03\x04bozuk")))[0]["code"])

	// Sıkıştırılmış hâli küçük, açılmış hâli büyük dosya belleğe açılmaz.
	var bomb bytes.Buffer
	zw := zip.NewWriter(&bomb)
	w, err := zw.Create("xl/workbook.xml")
	require.NoError(t, err)
	_, err = w.Write(make([]byte, 64<<20))
	require.NoError(t, err)
	require.NoError(t, zw.Close())
	require.Less(t, bomb.Len(), services.ImportMaxBytes)
	assert.Equal(t, "invalid_xlsx", errList(im.preview(bomb.Bytes()))[0]["code"])
}

// TestImportQuestionTypes: üç soru türü şablondan geçer; şıksız türde yazılan şık ve yanlış cevap hatadır.
func TestImportQuestionTypes(t *testing.T) {
	im := newImportSetup(t, nil)
	f := im.template("tr")
	none := []any{nil, nil, nil, nil, nil, nil}
	row := func(text, typ string, correct any) []any { return append(append([]any{text, typ}, none...), correct) }
	fillSheet(t, f, "Sorular", row("Balina balıktır.", "Doğru / Yanlış", "Yanlış"), row("Kaç yılında?", "Değer tahmini", 1453),
		row("Pi?", "numeric estimate", "3,14"), row("Su ıslaktır.", "doğru/yanlış", true))
	// Binlik ayırıcıyla görünen hücrenin değeri okunur.
	style, err := f.NewStyle(&excelize.Style{NumFmt: 3})
	require.NoError(t, err)
	require.NoError(t, f.SetCellStyle("Sorular", "J3", "J3", style))
	require.NoError(t, f.SetSheetRow("English", "A2", &[]any{1, "A whale is a fish."}))
	data(t, im.upload(im.path+"?mode=commit", "q.xlsx", xlsxBytes(t, f), im.tok), http.StatusCreated)
	list := listData(t, im.do(http.MethodGet, "/quizzes/"+im.quiz+"/questions", nil))
	require.Len(t, list, 4)
	tf, num := list[0].(obj), list[1].(obj)
	assert.Equal(t, "true_false", tf["type"])
	opts := tf["options"].([]any)
	require.Len(t, opts, 2)
	assert.Equal(t, obj{"tr": "Yanlış", "en": "False"}, opts[1].(obj)["text"])
	assert.Equal(t, false, opts[0].(obj)["is_correct"])
	assert.Equal(t, true, opts[1].(obj)["is_correct"])
	assert.Equal(t, "numeric", num["type"])
	assert.EqualValues(t, 1453, num["correct_value"])
	assert.Empty(t, num["options"])
	assert.EqualValues(t, 3.14, list[2].(obj)["correct_value"])
	assert.Equal(t, true, list[3].(obj)["options"].([]any)[0].(obj)["is_correct"])

	d := im.preview([]byte("Soru;Tür;A;Doğru\nS1;Klasik;;A\nS2;Doğru / Yanlış;Evet;Doğru\nS3;Doğru / Yanlış;;C\nS4;Değer tahmini;;1.000,5\nS5;Değer tahmini;;NaN\nS6;O mu bu mu;;\n"))
	assert.Equal(t, []obj{
		{"row": 2.0, "column": "Tür", "code": "unknown_question_type"},
		{"row": 3.0, "column": "A", "code": "options_not_used"},
		{"row": 4.0, "column": "Doğru", "code": "true_false_answer"},
		{"row": 5.0, "column": "Doğru", "code": "numeric_answer"},
		{"row": 6.0, "column": "Doğru", "code": "numeric_answer"},
		{"row": 7.0, "column": "Tür", "code": "versus_not_importable"},
	}, errList(d))
}

// TestImportHumanHeadersInCSV: Excel/E-Tablolar'dan CSV kaydedilmiş ana sayfa da okunur.
func TestImportHumanHeadersInCSV(t *testing.T) {
	im := newImportSetup(t, nil)
	d := im.preview([]byte("No;SORU;A;B;DOĞRU;Süre\r\n1;Başkent?;Ankara;İzmir;A;30\r\n2;;;;;\r\n"))
	assert.EqualValues(t, 1, d["valid_count"], d)
	assert.Empty(t, d["errors"])
}

func TestImport20QuestionsCommit(t *testing.T) {
	im := newImportSetup(t, nil)
	content := csvBytes(t, validRows(20))

	// Önizleme hiçbir şey yazmaz.
	d := im.preview(content)
	assert.EqualValues(t, 20, d["valid_count"])
	assert.Equal(t, 0, im.questionCount(im.quiz))

	d = data(t, im.upload(im.path+"?mode=commit", "q.csv", content, im.tok), http.StatusCreated)
	assert.EqualValues(t, 20, d["imported_count"])
	assert.Len(t, d["question_ids"], 20)
	assert.Equal(t, 20, im.questionCount(im.quiz))

	list := listData(t, im.do(http.MethodGet, "/quizzes/"+im.quiz+"/questions", nil))
	require.Len(t, list, 20)
	for i, it := range list {
		q := it.(obj)
		assert.EqualValues(t, i, q["position"])
		assert.Equal(t, fmt.Sprintf("Soru %d?", i+1), q["text"].(obj)["tr"])
		assert.Equal(t, fmt.Sprintf("Question %d?", i+1), q["text"].(obj)["en"])
		assert.EqualValues(t, 25, q["time_limit_sec"])
		assert.EqualValues(t, 15, q["points"])
		opts := q["options"].([]any)
		require.Len(t, opts, 3)
		for j, o := range opts {
			assert.Equal(t, j == 1, o.(obj)["is_correct"], "doğru şık 2. şık")
		}
	}
	// Etapta var olan sorulardan sonra eklenir.
	data(t, im.upload(im.path+"?mode=commit", "q.csv", csvBytes(t, validRows(2)), im.tok), http.StatusCreated)
	assert.Equal(t, 22, im.questionCount(im.quiz))
}

func TestImportCommitIsAtomicAndRowNumbersExact(t *testing.T) {
	im := newImportSetup(t, nil)
	rows := validRows(10)
	rows[7][5] = "9" // rows[7] = dosyada 8. satır: geçersiz `correct`
	rows[3][6] = "x" // rows[3] = dosyada 4. satır: geçersiz süre
	content := csvBytes(t, rows)

	d := im.preview(content)
	assert.EqualValues(t, 8, d["valid_count"])
	assert.EqualValues(t, 2, d["error_count"])
	errs := errList(d)
	require.Len(t, errs, 2)
	assert.EqualValues(t, 4, errs[0]["row"])
	assert.Equal(t, "time_limit_sec", errs[0]["column"])
	assert.Equal(t, "validation_failed", errs[0]["code"])
	assert.EqualValues(t, 8, errs[1]["row"])
	assert.Equal(t, "correct", errs[1]["column"])
	assert.Equal(t, "correct_option_required", errs[1]["code"])

	// Commit: hiçbir kayıt yazılmaz (yarım yazma yok), 422 + aynı rapor.
	rec := im.upload(im.path+"?mode=commit", "q.csv", content, im.tok)
	errCode(t, rec, http.StatusUnprocessableEntity, "import_invalid")
	m := decode(t, rec)
	assert.EqualValues(t, 2, m["error_count"])
	assert.Equal(t, 0, im.questionCount(im.quiz))
	var qn, on int64
	require.NoError(t, testDB.Model(&models.Option{}).Joins("JOIN questions q ON q.id = options.question_id").Where("q.quiz_id = ?", im.quiz).Count(&on).Error)
	require.NoError(t, testDB.Model(&models.Question{}).Where("quiz_id = ?", im.quiz).Count(&qn).Error)
	assert.EqualValues(t, 0, on)
	assert.EqualValues(t, 0, qn)
}

func TestImportRowNumberCountsMultilineCells(t *testing.T) {
	im := newImportSetup(t, nil)
	cols := []string{"text_tr", "passage_tr", "option1_tr", "option2_tr", "correct"}
	content := csvBytes(t, [][]string{cols,
		{"Soru 1", "Satır bir\nSatır iki\nSatır üç", "A", "B", "1"}, // satır 2–4
		{"Soru 2", "", "A", "B", "7"},                               // satır 5: hatalı
	})
	d := im.preview(content)
	errs := errList(d)
	require.Len(t, errs, 1)
	assert.EqualValues(t, 5, errs[0]["row"])
	assert.EqualValues(t, 1, d["valid_count"])
}

func TestImportMalformedFiles(t *testing.T) {
	im := newImportSetup(t, nil)
	good := "text_tr,option1_tr,option2_tr,correct\n"
	cases := []struct {
		name    string
		content string
		row     int
		column  string
		code    string
	}{
		{"geçersiz UTF-8", good + "Soru\xff,A,B,1\n", 2, "", "invalid_encoding"},
		{"NUL baytı", good + "So\x00ru,A,B,1\n", 2, "", "invalid_encoding"},
		{"tırnak hatası", good + "\"Soru\"x,A,B,1\n", 2, "", "invalid_csv"},
		{"kapanmayan tırnak", good + "\"Soru,A,B,1\n", 2, "", "invalid_csv"},
		{"fazla sütun", good + "Soru,A,B,1,fazla\n", 2, "", "too_many_columns"},
		{"bilinmeyen sütun", "text_tr,option1_tr,option2_tr,correct,bogus\nS,A,B,1,x\n", 1, "#5", "unknown_column"},
		{"yinelenen sütun", "text_tr,text_tr,option1_tr,option2_tr,correct\nS,S,A,B,1\n", 1, "text_tr", "duplicate_column"},
		{"eksik zorunlu sütun", "text_tr,option1_tr,correct\nS,A,1\n", 1, "option2_tr", "missing_column"},
		{"boş dosya", "", 0, "", "empty_file"},
		{"yalnız başlık", good, 0, "", "empty_file"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if tc.content == "" {
				errCode(t, im.upload(im.path+"?mode=preview", "q.csv", []byte(tc.content), im.tok), http.StatusBadRequest, "file_missing")
				return
			}
			d := im.preview([]byte(tc.content))
			errs := errList(d)
			require.NotEmpty(t, errs)
			assert.EqualValues(t, tc.row, errs[0]["row"])
			assert.Equal(t, tc.column, errs[0]["column"])
			assert.Equal(t, tc.code, errs[0]["code"])
			assert.EqualValues(t, 0, d["valid_count"])
			// Aynı dosya commit'te de hiçbir şey yazmaz.
			errCode(t, im.upload(im.path+"?mode=commit", "q.csv", []byte(tc.content), im.tok), http.StatusUnprocessableEntity, "import_invalid")
			assert.Equal(t, 0, im.questionCount(im.quiz))
		})
	}
	// Sütun sayısı sınırı (40): 41 sütunlu başlık.
	var hdr []string
	for i := 0; i < 41; i++ {
		hdr = append(hdr, "text_tr")
	}
	d := im.preview([]byte(strings.Join(hdr, ",") + "\n"))
	assert.Equal(t, "too_many_columns", errList(d)[0]["code"])
}

// TestImportLimitsApplyWhileReading: sınır aşan dosya bütünüyle belleğe alınmadan reddedilir;
// şablonla gelen numaralı boş satırlar sorun değildir.
func TestImportLimitsApplyWhileReading(t *testing.T) {
	im := newImportSetup(t, nil)
	code := func(content []byte) any {
		t.Helper()
		errs := errList(im.preview(content))
		require.NotEmpty(t, errs)
		return errs[0]["code"]
	}
	set := func(f *excelize.File, cell, value string) {
		t.Helper()
		require.NoError(t, f.SetCellValue("Sorular", cell, value))
	}

	assert.Equal(t, "too_many_rows", code(csvBytes(t, validRows(2001))))

	wide := im.template("tr")
	set(wide, "XFD2", "x")
	assert.Equal(t, "too_many_columns", code(xlsxBytes(t, wide)))

	// Çok sayıda geniş satır: her satır son hücresine kadar doldurulur.
	padded := im.template("tr")
	for row := 2; row <= 300; row++ {
		set(padded, fmt.Sprintf("XFD%d", row), " ")
	}
	assert.Equal(t, "too_many_columns", code(xlsxBytes(t, padded)))

	sheets := im.template("tr")
	for i := range 60 {
		_, err := sheets.NewSheet(fmt.Sprintf("S%d", i))
		require.NoError(t, err)
	}
	assert.Equal(t, "invalid_xlsx", code(xlsxBytes(t, sheets)))

	var bomb bytes.Buffer
	zw := zip.NewWriter(&bomb)
	w, err := zw.Create("xl/sharedStrings.xml")
	require.NoError(t, err)
	_, err = w.Write([]byte("<sst>" + strings.Repeat("<si/>", 400_000) + "</sst>"))
	require.NoError(t, err)
	require.NoError(t, zw.Close())
	assert.Equal(t, "invalid_xlsx", code(bomb.Bytes()))

	ok := im.template("tr")
	header, err := ok.GetRows("Sorular")
	require.NoError(t, err)
	for j, h := range header[0] {
		cell, err := excelize.CoordinatesToCellName(j+1, 2)
		require.NoError(t, err)
		switch {
		case strings.HasPrefix(h, "Soru"):
			set(ok, cell, "Soru?")
		case strings.HasPrefix(h, "A"), strings.HasPrefix(h, "B"):
			set(ok, cell, "şık")
		case strings.HasPrefix(h, "Doğru"):
			set(ok, cell, "A")
		}
	}
	d := im.preview(xlsxBytes(t, ok))
	assert.Empty(t, errList(d), "%v", header[0])
	assert.EqualValues(t, 1, d["valid_count"])
}

func TestImportRequestLevelLimitsAndFileTypes(t *testing.T) {
	im := newImportSetup(t, nil)
	p := im.path + "?mode=preview"
	good := csvBytes(t, validRows(1))

	errCode(t, im.upload(im.path, "q.csv", good, im.tok), http.StatusBadRequest, "validation_failed")
	errCode(t, im.upload(im.path+"?mode=nope", "q.csv", good, im.tok), http.StatusBadRequest, "validation_failed")
	errCode(t, im.uploadField(p, "other", "q.csv", good, im.tok), http.StatusBadRequest, "file_missing")
	errCode(t, im.do(http.MethodPost, "/quizzes/"+im.quiz+"/questions/import?mode=preview", obj{}), http.StatusBadRequest, "file_missing")
	errCode(t, im.upload("/quizzes/"+uuid.NewString()+"/questions/import?mode=preview", "q.csv", good, im.tok), http.StatusNotFound, "not_found")
	errCode(t, im.upload("/quizzes/zzz/questions/import?mode=preview", "q.csv", good, im.tok), http.StatusNotFound, "not_found")

	// Yalnızca .xlsx ve .csv: başka uzantı ve eski .xls imzası reddedilir.
	errCode(t, im.upload(p, "q.txt", good, im.tok), http.StatusUnsupportedMediaType, "unsupported_media_type")
	errCode(t, im.upload(p, "q.csv", append([]byte{0xD0, 0xCF, 0x11, 0xE0}, good...), im.tok), http.StatusUnsupportedMediaType, "unsupported_media_type")
	assert.Equal(t, http.StatusOK, im.upload(p, "q.CSV", good, im.tok).Code)
}

func TestImportOversizeFile(t *testing.T) {
	im := newImportSetup(t, nil)
	p := im.path + "?mode=preview"
	// Dosya sınırının biraz üstü: gövde sınırının altında → 413 file_too_large.
	big := bytes.Repeat([]byte("a"), services.ImportMaxBytes+10)
	errCode(t, im.upload(p, "q.csv", big, im.tok), http.StatusRequestEntityTooLarge, "file_too_large")
	// Tam sınırda olan dosya kabul edilir (geçersiz içerik de olsa 413 değildir).
	hdr := []byte("text_tr,option1_tr,option2_tr,correct\n")
	atLimit := append(hdr, bytes.Repeat([]byte(" "), services.ImportMaxBytes-len(hdr))...)
	require.Equal(t, services.ImportMaxBytes, len(atLimit))
	assert.Equal(t, http.StatusOK, im.upload(p, "q.csv", atLimit, im.tok).Code)
	// Gövde sınırının çok üstü: ara katman gövdeyi okumadan 413 body_too_large.
	huge := bytes.Repeat([]byte("a"), 2*services.ImportMaxBytes)
	errCode(t, im.upload(p, "q.csv", huge, im.tok), http.StatusRequestEntityTooLarge, "body_too_large")
	assert.Equal(t, 0, im.questionCount(im.quiz))
}

func TestImportRowLimit(t *testing.T) {
	im := newImportSetup(t, nil)
	d := im.preview(csvBytes(t, validRows(200)))
	assert.EqualValues(t, 200, d["valid_count"])
	d = im.preview(csvBytes(t, validRows(201)))
	errs := errList(d)
	require.Len(t, errs, 1)
	assert.Equal(t, "too_many_rows", errs[0]["code"])
	assert.EqualValues(t, 202, errs[0]["row"]) // başlık = 1, 201. veri satırı = 202

	// Quiz'de zaten soru varsa toplam 200'ü aşamaz (question_limit).
	now := models.Question{}
	_ = now
	for i := 0; i < 199; i++ {
		require.NoError(t, testDB.Create(&models.Question{QuizID: uuid.MustParse(im.quiz), Position: int16(i), TimeLimitSec: 20, Points: 10,
			Text: models.LocalizedText{"tr": "x"}}).Error)
	}
	d = im.preview(csvBytes(t, validRows(2)))
	errs = errList(d)
	require.Len(t, errs, 1)
	assert.Equal(t, "question_limit", errs[0]["code"])
	assert.EqualValues(t, 0, errs[0]["row"])
	errCode(t, im.upload(im.path+"?mode=commit", "q.csv", csvBytes(t, validRows(2)), im.tok), http.StatusUnprocessableEntity, "import_invalid")
	assert.Equal(t, 199, im.questionCount(im.quiz))
}

func TestImportBOMSemicolonCRLFAndAliases(t *testing.T) {
	im := newImportSetup(t, nil)
	// Türkçe Excel: BOM + `;` + CRLF; doğru şık harfle (b), alan boşlukları kırpılır.
	content := "\uFEFFtext_tr;option1_tr;option2_tr;correct;answer_mode\r\n  Başkent?  ;Ankara;İzmir; b ;HOST\r\n"
	d := im.preview([]byte(content))
	assert.EqualValues(t, 1, d["valid_count"])
	assert.Empty(t, d["errors"])
	data(t, im.upload(im.path+"?mode=commit", "q.csv", []byte(content), im.tok), http.StatusCreated)
	q := listData(t, im.do(http.MethodGet, "/quizzes/"+im.quiz+"/questions", nil))[0].(obj)
	assert.Equal(t, "Başkent?", q["text"].(obj)["tr"])
	assert.Equal(t, "host", q["answer_mode"])
	assert.EqualValues(t, 20, q["time_limit_sec"], "boş sütun varsayılan")
	assert.Equal(t, true, q["options"].([]any)[1].(obj)["is_correct"])
}

func TestImportCellRulesMatchQuestionRules(t *testing.T) {
	im := newImportSetup(t, obj{"content_locales": []string{"tr"}, "title": obj{"tr": "Tek dil"}})
	row := func(mod func(m map[string]string)) []string {
		m := map[string]string{"text_tr": "Soru", "option1_tr": "A", "option2_tr": "B", "correct": "1"}
		mod(m)
		cols := []string{"text_tr", "text_en", "passage_tr", "option1_tr", "option2_tr", "option3_tr", "correct", "time_limit_sec", "points", "answer_mode"}
		out := make([]string, len(cols))
		for i, c := range cols {
			out[i] = m[c]
		}
		return out
	}
	hdr := []string{"text_tr", "text_en", "passage_tr", "option1_tr", "option2_tr", "option3_tr", "correct", "time_limit_sec", "points", "answer_mode"}
	cases := []struct {
		name   string
		mod    func(m map[string]string)
		column string
		code   string // boş = geçerli
	}{
		{"soru 500 rune", func(m map[string]string) { m["text_tr"] = strings.Repeat("ş", 500) }, "", ""},
		{"soru 501 rune", func(m map[string]string) { m["text_tr"] = strings.Repeat("ş", 501) }, "text_tr", "too_long"},
		{"şık 140 rune", func(m map[string]string) { m["option1_tr"] = strings.Repeat("ş", 140) }, "", ""},
		{"şık 141 rune", func(m map[string]string) { m["option2_tr"] = strings.Repeat("ş", 141) }, "option2_tr", "too_long"},
		{"pasaj 600", func(m map[string]string) { m["passage_tr"] = strings.Repeat("a", 600) }, "", ""},
		{"pasaj 601", func(m map[string]string) { m["passage_tr"] = strings.Repeat("a", 601) }, "passage_tr", "too_long"},
		{"pasaj satır sonu serbest", func(m map[string]string) { m["passage_tr"] = "a\nb" }, "", ""},
		{"soruda satır sonu yasak", func(m map[string]string) { m["text_tr"] = "a\nb" }, "text_tr", "validation_failed"},
		{"soru boş", func(m map[string]string) { m["text_tr"] = "" }, "text_tr", "missing_default_locale"},
		{"içerik dili dışında dil", func(m map[string]string) { m["text_en"] = "Question" }, "text_en", "unsupported_locale"},
		{"tek şık", func(m map[string]string) { m["option2_tr"] = "" }, "", "option_count"},
		{"şık boşluğu", func(m map[string]string) { m["option2_tr"] = ""; m["option3_tr"] = "C" }, "option3_tr", "validation_failed"},
		{"doğru şık yok", func(m map[string]string) { m["correct"] = "" }, "correct", "correct_option_required"},
		{"doğru şık olmayan şığı gösterir", func(m map[string]string) { m["correct"] = "3" }, "correct", "correct_option_required"},
		{"süre 4", func(m map[string]string) { m["time_limit_sec"] = "4" }, "time_limit_sec", "validation_failed"},
		{"süre 3601", func(m map[string]string) { m["time_limit_sec"] = "3601" }, "time_limit_sec", "validation_failed"},
		{"puan 0", func(m map[string]string) { m["points"] = "0" }, "points", "validation_failed"},
		{"puan 10001", func(m map[string]string) { m["points"] = "10001" }, "points", "validation_failed"},
		{"kötü cevap modu", func(m map[string]string) { m["answer_mode"] = "everyone" }, "answer_mode", "validation_failed"},
		{"kontrol karakteri", func(m map[string]string) { m["option1_tr"] = "A\x07" }, "option1_tr", "validation_failed"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			d := im.preview(csvBytes(t, [][]string{hdr, row(tc.mod)}))
			if tc.code == "" {
				assert.EqualValues(t, 1, d["valid_count"], d)
				return
			}
			errs := errList(d)
			require.Len(t, errs, 1, d)
			assert.Equal(t, tc.code, errs[0]["code"])
			assert.Equal(t, tc.column, errs[0]["column"])
			assert.EqualValues(t, 2, errs[0]["row"])
		})
	}
}

func TestImportFormulaCellsAcceptedAsIs(t *testing.T) {
	im := newImportSetup(t, nil)
	content := csvBytes(t, [][]string{{"text_tr", "option1_tr", "option2_tr", "correct"},
		{"=1+1 kaçtır?", "+2", "-3", "1"}, {"@SUM(A1)", "=cmd|' /C calc'!A0", "ok", "2"}})
	data(t, im.upload(im.path+"?mode=commit", "q.csv", content, im.tok), http.StatusCreated)
	list := listData(t, im.do(http.MethodGet, "/quizzes/"+im.quiz+"/questions", nil))
	require.Len(t, list, 2)
	q0 := list[0].(obj)
	assert.Equal(t, "=1+1 kaçtır?", q0["text"].(obj)["tr"], "içe aktarmada kaçırma yapılmaz")
	assert.Equal(t, "+2", q0["options"].([]any)[0].(obj)["text"].(obj)["tr"])
	assert.Equal(t, "=cmd|' /C calc'!A0", list[1].(obj)["options"].([]any)[0].(obj)["text"].(obj)["tr"])
}

func TestImportErrorsDoNotEchoCellContentOrLog(t *testing.T) {
	buf := &syncBuffer{}
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(prev) })

	im := newImportSetup(t, nil)
	const secret = "GIZLI-HUCRE-ICERIGI-7431"
	long := strings.Repeat("x", 300) + secret
	for _, content := range []string{
		"text_tr,option1_tr,option2_tr,correct\n" + long + ",A,B,1\n",
		"text_tr,option1_tr,option2_tr,correct\n\"" + secret + "\"x,A,B,1\n",
		"text_tr,option1_tr,option2_tr,correct\nS,A,B," + secret + "\n",
		"text_tr,option1_tr,option2_tr," + secret + "\nS,A,B,1\n",
		"text_tr,option1_tr,option2_tr,correct\nS\xff" + secret + ",A,B,1\n",
	} {
		rec := im.upload(im.path+"?mode=preview", "q.csv", []byte(content), im.tok)
		assert.NotContains(t, rec.Body.String(), secret)
		rec = im.upload(im.path+"?mode=commit", "q.csv", []byte(content), im.tok)
		assert.NotContains(t, rec.Body.String(), secret)
	}
	assert.NotContains(t, buf.String(), secret)
	assert.NotContains(t, buf.String(), "q.csv", "dosya adı loglanmaz")
}

func TestImportRoleMatrixAndRoutes(t *testing.T) {
	im := newImportSetup(t, nil)
	w := im.world
	host, player := w.hostLogin(), w.join(0)
	display := w.displayKey(host)
	good := csvBytes(t, validRows(1))
	for _, tok := range []string{host, player, display} {
		errCode(t, im.upload(im.path+"?mode=commit", "q.csv", good, tok), http.StatusForbidden, "forbidden")
		errCode(t, w.call(http.MethodGet, "/quizzes/"+im.quiz+"/import-template.xlsx", tok, nil), http.StatusForbidden, "forbidden")
	}
	errCode(t, im.upload(im.path+"?mode=commit", "q.csv", good, ""), http.StatusUnauthorized, "unauthorized")
	errCode(t, w.call(http.MethodGet, "/quizzes/"+im.quiz+"/import-template.xlsx", "", nil), http.StatusUnauthorized, "unauthorized")
	assert.Equal(t, 0, im.questionCount(im.quiz))

	got := map[string]string{}
	for _, ri := range w.routes {
		got[ri.Method+" "+ri.Path] = ri.Auth
	}
	assert.Equal(t, "admin", got["POST /api/v1/quizzes/:id/questions/import"])
	assert.Equal(t, "admin", got["GET /api/v1/quizzes/:id/import-template.xlsx"])
	// /questions/:id ile çakışmaz.
	q := im.newQuestion(im.quiz, "Q")
	assert.Equal(t, http.StatusOK, im.do(http.MethodGet, "/questions/"+q["id"].(string), nil).Code)
}

// Quiz'in açık oyunu varken içe aktarma serbesttir (oyun anlık kopyadır).
func TestImportWhileGameOpenAllowed(t *testing.T) {
	im := newImportSetup(t, nil)
	im.newQuestion(im.quiz, "Q")
	im.openGame(im.quiz, obj{})
	data(t, im.upload(im.path+"?mode=commit", "q.csv", csvBytes(t, validRows(3)), im.tok), http.StatusCreated)
	assert.Equal(t, 4, im.questionCount(im.quiz))
}

// TestImportTeams: grup şablonu doldurulup yüklenir; kod ve kimlik atanır, aynı dosya ikinci kez eklenmez.
func TestImportTeams(t *testing.T) {
	s := newStudioEnv(t)
	comp := data(t, s.do(http.MethodPost, "/competitions", obj{"title": obj{"tr": "Kupa"}, "content_locales": []string{"tr", "en"}, "default_locale": "tr"}), http.StatusCreated)["id"].(string)
	path := "/competitions/" + comp + "/teams"
	rec := s.do(http.MethodGet, path+"/import-template.xlsx?lang=tr", nil)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	f, err := excelize.OpenReader(bytes.NewReader(rec.Body.Bytes()))
	require.NoError(t, err)
	header, err := f.GetRows("Gruplar")
	require.NoError(t, err)
	assert.Equal(t, [][]string{{"Grup adı (Türkçe)", "Grup adı (English)"}}, header)
	assert.Equal(t, "empty_file", errList(data(t, s.upload(path+"/import?mode=preview", "g.xlsx", xlsxBytes(t, f), s.tok), http.StatusOK))[0]["code"])

	require.NoError(t, f.SetSheetRow("Gruplar", "A2", &[]any{"=Kartallar", "Eagles"}))
	require.NoError(t, f.SetSheetRow("Gruplar", "A4", &[]any{"9-A"}))
	file := xlsxBytes(t, f)
	assert.EqualValues(t, 2, data(t, s.upload(path+"/import?mode=preview", "g.xlsx", file, s.tok), http.StatusOK)["valid_count"])
	assert.Empty(t, listData(t, s.do(http.MethodGet, path, nil)))
	d := data(t, s.upload(path+"/import?mode=commit", "g.xlsx", file, s.tok), http.StatusCreated)
	assert.EqualValues(t, 2, d["imported_count"])
	list := listData(t, s.do(http.MethodGet, path, nil))
	require.Len(t, list, 2)
	a, b := list[0].(obj), list[1].(obj)
	assert.Equal(t, obj{"tr": "=Kartallar", "en": "Eagles"}, a["name"])
	assert.Equal(t, obj{"tr": "9-A"}, b["name"])
	assert.NotEqual(t, a["color"], b["color"])
	assert.NotEqual(t, a["join_code"], b["join_code"])

	again := s.upload(path+"/import?mode=commit", "g.xlsx", file, s.tok)
	errCode(t, again, http.StatusUnprocessableEntity, "import_invalid")
	assert.Equal(t, obj{"sheet": "Gruplar", "row": 2.0, "column": "Grup adı (Türkçe)", "code": "team_name_taken"}, errList(decode(t, again))[0])

	// CSV; tek hatalı satır hepsini durdurur.
	d = data(t, s.upload(path+"/import?mode=preview", "g.csv", []byte("Grup adı;Grup adı (İngilizce)\nA;\na;\n;Only EN\n"+strings.Repeat("x", 121)+";\nB;"+strings.Repeat("y", 121)+"\n"), s.tok), http.StatusOK)
	assert.Equal(t, []obj{
		{"row": 3.0, "column": "Grup adı", "code": "team_name_taken"},
		{"row": 4.0, "column": "Grup adı", "code": "missing_default_locale"},
		{"row": 5.0, "column": "Grup adı", "code": "too_long"},
		{"row": 6.0, "column": "Grup adı (İngilizce)", "code": "too_long"},
	}, errList(d))
	assert.Equal(t, "unknown_column", errList(data(t, s.upload(path+"/import?mode=preview", "g.csv", []byte("Renk\nA\n"), s.tok), http.StatusOK))[0]["code"])

	// 40 sınırı mevcut gruplarla birlikte sayılır.
	var b40 strings.Builder
	b40.WriteString("Grup\n")
	for i := range 39 {
		fmt.Fprintf(&b40, "G%d\n", i)
	}
	errs := errList(data(t, s.upload(path+"/import?mode=preview", "g.csv", []byte(b40.String()), s.tok), http.StatusOK))
	assert.Equal(t, "team_limit", errs[0]["code"])
	errs = errList(data(t, s.upload(path+"/import?mode=preview", "g.csv", []byte("Grup\n"+strings.Repeat("A\n", 2001)), s.tok), http.StatusOK))
	assert.Equal(t, "too_many_rows", errs[0]["code"])
	errs = errList(data(t, s.upload(path+"/import?mode=preview", "g.csv", []byte(strings.Repeat("Grup,", 40)+"Grup\nA\n"), s.tok), http.StatusOK))
	assert.Equal(t, "too_many_columns", errs[0]["code"])
	assert.Len(t, listData(t, s.do(http.MethodGet, path, nil)), 2)
}
