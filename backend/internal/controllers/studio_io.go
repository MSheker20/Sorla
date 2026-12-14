package controllers

import (
	"bytes"
	"context"

	"errors"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"path/filepath"
	"strings"

	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/MSheker20/Sorla/backend/pkg/csvsafe"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Bu dosya soru CSV içe aktarma ve admin dışa aktarma uçlarıdır (PC §8.5, §8.12). Hepsi AuthAdmin.

func registerStudioIO(g *gin.RouterGroup, reg *registrar, d Deps, lim gin.HandlerFunc) {
	s := &studioController{d: d}
	add := func(method, path string, h gin.HandlerFunc) { reg.add(g, method, path, AuthAdmin, lim, h) }

	add(http.MethodPost, "/quizzes/:id/questions/import", s.importQuestions)
	add(http.MethodGet, "/questions/import-template.csv", s.importTemplate)

	add(http.MethodGet, "/games/:id/results", s.results)
	add(http.MethodGet, "/games/:id/results.csv", s.resultsCSV)
	add(http.MethodGet, "/quizzes/:id/export.json", s.exportJSON)
	add(http.MethodGet, "/sessions/:id/answers.csv", s.answersCSV)
	add(http.MethodGet, "/sessions/:id/score-events.csv", s.scoreEventsCSV)
}

// ---- içe aktarma

// readImportFile multipart gövdesinden `file` parçasını okur (diske yazılmaz; en çok ImportMaxBytes).
// Hata durumunda yanıtı yazar ve false döner. Dosya adı/içeriği loglanmaz.
func readImportFile(c *gin.Context) ([]byte, bool) {
	mr, err := c.Request.MultipartReader()
	if err != nil {
		RespondError(c, http.StatusBadRequest, "file_missing")
		return nil, false
	}
	for i := 0; i < 8; i++ { // en çok 8 parça incelenir
		part, err := mr.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, importReadFail(c, err)
		}
		if part.FormName() != "file" {
			_ = part.Close()
			continue
		}
		return readCSVPart(c, part)
	}
	RespondError(c, http.StatusBadRequest, "file_missing")
	return nil, false
}

func readCSVPart(c *gin.Context, part *multipart.Part) ([]byte, bool) {
	defer part.Close()
	if !strings.EqualFold(filepath.Ext(part.FileName()), ".csv") {
		RespondError(c, http.StatusUnsupportedMediaType, "unsupported_media_type")
		return nil, false
	}
	data, err := io.ReadAll(io.LimitReader(part, services.ImportMaxBytes+1))
	if err != nil {
		return nil, importReadFail(c, err)
	}
	if len(data) > services.ImportMaxBytes {
		RespondError(c, http.StatusRequestEntityTooLarge, "file_too_large")
		return nil, false
	}
	// Excel/ZIP/OLE imzası: yanlış biçim (xlsx/xls) için net kod.
	if bytes.HasPrefix(data, []byte("PK\x03\x04")) || bytes.HasPrefix(data, []byte{0xD0, 0xCF, 0x11, 0xE0}) {
		RespondError(c, http.StatusUnsupportedMediaType, "unsupported_media_type")
		return nil, false
	}
	if len(data) == 0 {
		RespondError(c, http.StatusBadRequest, "file_missing")
		return nil, false
	}
	return data, true
}

func importReadFail(c *gin.Context, err error) bool {
	var mbe *http.MaxBytesError
	if errors.As(err, &mbe) {
		RespondError(c, http.StatusRequestEntityTooLarge, "file_too_large")
		return false
	}
	RespondError(c, http.StatusBadRequest, "file_missing") // biçimsiz multipart
	return false
}

type importReportDTO struct {
	ValidCount    int                    `json:"valid_count"`
	ErrorCount    int                    `json:"error_count"`
	Errors        []services.ImportError `json:"errors"`
	ImportedCount *int                   `json:"imported_count,omitempty"`
	QuestionIDs   []uuid.UUID            `json:"question_ids,omitempty"`
}

func (s *studioController) importQuestions(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	mode := c.Query("mode")
	if mode != "preview" && mode != "commit" {
		invalid(c)
		return
	}
	data, ok := readImportFile(c)
	if !ok {
		return
	}
	res, err := s.d.Studio.ImportQuestions(c.Request.Context(), id, data, mode == "commit")
	if err != nil {
		Fail(c, err)
		return
	}
	rep := importReportDTO{ValidCount: res.ValidCount, ErrorCount: res.ErrorCount, Errors: res.Errors}
	if res.ErrorCount > 0 && mode == "commit" {
		// Hiçbir kayıt yazılmadı; rapor zarfın yanında döner (PC §8.5).
		c.JSON(http.StatusUnprocessableEntity, gin.H{"success": false, "error": "import_invalid",
			"valid_count": rep.ValidCount, "error_count": rep.ErrorCount, "errors": rep.Errors})
		return
	}
	if mode == "commit" {
		n := len(res.Imported)
		rep.ImportedCount, rep.QuestionIDs = &n, res.Imported
		Respond(c, http.StatusCreated, rep)
		return
	}
	Respond(c, http.StatusOK, rep)
}

func (s *studioController) importTemplate(c *gin.Context) {
	sendCSVBytes(c, "sorla-question-template.csv", services.ImportTemplateCSV())
}

// ---- dışa aktarma

// attachment güvenli bir Content-Disposition başlığı yazar (dosya adı yalnızca [a-z0-9.-]).
func attachment(c *gin.Context, filename string) {
	c.Header("Content-Disposition", `attachment; filename="`+filename+`"`)
	c.Header("Cache-Control", "no-store")
	c.Header("X-Content-Type-Options", "nosniff")
}

func shortID(id uuid.UUID) string { return strings.ReplaceAll(id.String(), "-", "")[:8] }

// sendCSVBytes hazır (BOM'lu) CSV baytlarını zarfsız yollar.
func sendCSVBytes(c *gin.Context, filename string, body []byte) {
	attachment(c, filename)
	c.Data(http.StatusOK, "text/csv; charset=utf-8", body)
}

// streamCSV başlıkları yazar, UTF-8 BOM'u koyar ve fill ile satırları akıtır. Bu noktadan sonra
// durum kodu değişemez: akış hatası loglanır (istek kimliğiyle) ve yanıt orada biter.
func streamCSV(c *gin.Context, filename string, fill func(w *csvsafe.Writer) error) {
	attachment(c, filename)
	c.Header("Content-Type", "text/csv; charset=utf-8")
	c.Status(http.StatusOK)
	if _, err := c.Writer.Write([]byte("\uFEFF")); err != nil {
		return
	}
	w := csvsafe.NewWriter(c.Writer) // metin hücreleri her zaman tırnaklı, satır sonu CRLF
	if err := fill(w); err != nil {
		slog.ErrorContext(c.Request.Context(), "csv export stream failed",
			"request_id", c.Writer.Header().Get(requestIDHeader), "path", c.FullPath(), "err", err)
		c.Abort() // durum kodu gitti; kesik dosya yalnızca logdan anlaşılır
		return
	}
	c.Writer.Flush()
}

type resultRowDTO struct {
	TeamID       uuid.UUID `json:"team_id"`
	Name         any       `json:"name"`
	Total        int       `json:"total"`
	CorrectCount int       `json:"correct_count"`
	Tiebreak     int       `json:"tiebreak_points"`
	Rank         *int      `json:"rank"`
	Status       string    `json:"status"`
}

type stageResultDTO struct {
	StageID       uuid.UUID      `json:"stage_id"`
	Position      int16          `json:"position"`
	Title         any            `json:"title"`
	Status        string         `json:"status"`
	Ranking       []resultRowDTO `json:"ranking"`
	TieResolution any            `json:"tie_resolution"`
}

func (s *studioController) results(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	res, err := s.d.Studio.GameResults(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	stages := make([]stageResultDTO, len(res.Stages))
	for i, st := range res.Stages {
		rows := make([]resultRowDTO, len(st.Ranking))
		for j, r := range st.Ranking {
			rows[j] = resultRowDTO{TeamID: r.TeamID, Name: r.Name, Total: r.Total, CorrectCount: r.CorrectCount, Tiebreak: r.Tiebreak, Rank: r.Rank, Status: r.Status}
		}
		var tie any
		if len(st.TieResolution) > 0 {
			tie = st.TieResolution
		}
		stages[i] = stageResultDTO{StageID: st.StageID, Position: st.Position, Title: st.Title, Status: st.Status, Ranking: rows, TieResolution: tie}
	}
	Respond(c, http.StatusOK, gin.H{"stages": stages})
}

func (s *studioController) resultsCSV(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	res, err := s.d.Studio.GameResults(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	streamCSV(c, "sorla-"+shortID(id)+"-results.csv", func(w *csvsafe.Writer) error { return services.WriteResultsCSV(w, res) })
}

func (s *studioController) exportJSON(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	exp, err := s.d.Studio.ExportQuiz(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	attachment(c, "sorla-"+shortID(id)+"-export.json")
	Respond(c, http.StatusOK, exp)
}

func (s *studioController) answersCSV(c *gin.Context) {
	s.sessionCSV(c, "answers", s.d.Studio.StreamAnswersCSV)
}

func (s *studioController) scoreEventsCSV(c *gin.Context) {
	s.sessionCSV(c, "score-events", s.d.Studio.StreamScoreEventsCSV)
}

func (s *studioController) sessionCSV(c *gin.Context, name string, fn func(ctx context.Context, se *services.SessionExport, w *csvsafe.Writer) error) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	se, err := s.d.Studio.SessionForExport(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	streamCSV(c, "sorla-"+shortID(id)+"-"+name+".csv", func(w *csvsafe.Writer) error {
		return fn(c.Request.Context(), se, w)
	})
}
