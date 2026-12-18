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
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/MSheker20/Sorla/backend/pkg/mediaproc"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Bu dosya soru içe aktarma, sonuç dosyası ve quiz yedeği uçlarıdır (PC §8.5, §8.12). Hepsi AuthAdmin.

func registerStudioIO(g *gin.RouterGroup, reg *registrar, d Deps, lim gin.HandlerFunc) {
	s := &studioController{d: d}
	add := func(method, path string, h gin.HandlerFunc) { reg.add(g, method, path, AuthAdmin, lim, h) }

	add(http.MethodPost, "/quizzes/:id/questions/import", s.importQuestions)
	add(http.MethodGet, "/quizzes/:id/import-template.xlsx", s.importTemplate)
	add(http.MethodPost, "/competitions/:id/teams/import", s.importTeams)
	add(http.MethodGet, "/competitions/:id/teams/import-template.xlsx", s.teamTemplate)

	add(http.MethodGet, "/games/:id/results", s.results)
	add(http.MethodGet, "/games/:id/summary", s.summary)
	add(http.MethodGet, "/games/:id/results.xlsx", s.resultsXLSX)
	if d.Media != nil {
		add(http.MethodGet, "/quizzes/:id/backup.zip", s.backup)
		add(http.MethodPost, "/quizzes/restore", s.restore)
	}
}

// ---- içe aktarma

// filePart multipart gövdesindeki `file` parçasını bulur. Hata durumunda yanıtı yazar ve false döner.
func filePart(c *gin.Context) (*multipart.Part, bool) {
	mr, err := c.Request.MultipartReader()
	if err != nil {
		RespondError(c, http.StatusBadRequest, "file_missing")
		return nil, false
	}
	for range 8 { // en çok 8 parça incelenir
		part, err := mr.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, importReadFail(c, err)
		}
		if part.FormName() == "file" {
			return part, true
		}
		_ = part.Close() // bilinmeyen parça atlanır
	}
	RespondError(c, http.StatusBadRequest, "file_missing")
	return nil, false
}

// readImportFile .xlsx ya da .csv dosyasını okur (diske yazılmaz; en çok ImportMaxBytes). Dosya
// adı/içeriği loglanmaz; biçimi servis içerikten belirler.
func readImportFile(c *gin.Context) ([]byte, bool) {
	part, ok := filePart(c)
	if !ok {
		return nil, false
	}
	defer part.Close()
	if ext := strings.ToLower(filepath.Ext(part.FileName())); ext != ".csv" && ext != ".xlsx" {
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
	// OLE imzası: eski .xls (ya da parolalı .xlsx) okunamaz.
	if bytes.HasPrefix(data, []byte{0xD0, 0xCF, 0x11, 0xE0}) {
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
	importFile(c, s.d.Studio.ImportQuestions, func(rep *importReportDTO, ids []uuid.UUID) { rep.QuestionIDs = ids })
}

func (s *studioController) importTeams(c *gin.Context) {
	importFile(c, s.d.Studio.ImportCompetitionTeams, nil)
}

// importFile `?mode=preview|commit` ile dosyayı run'a verir ve raporu yazar; ids yeni kimlikleri rapora koyar.
func importFile(c *gin.Context, run func(context.Context, uuid.UUID, []byte, bool) (*services.ImportResult, error), ids func(*importReportDTO, []uuid.UUID)) {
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
	res, err := run(c.Request.Context(), id, data, mode == "commit")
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
		rep.ImportedCount = &n
		if ids != nil {
			ids(&rep, res.Imported)
		}
		Respond(c, http.StatusCreated, rep)
		return
	}
	Respond(c, http.StatusOK, rep)
}

// sheetLang `?lang=` değeridir; desteklenmeyen ya da boşsa "" (içeriğin varsayılan dili).
func sheetLang(c *gin.Context) string {
	if l := c.Query("lang"); models.IsSupportedLocale(l) {
		return l
	}
	return ""
}

func (s *studioController) importTemplate(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	q, err := s.d.Studio.GetQuiz(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	lang := sheetLang(c)
	if lang == "" {
		lang = q.Row.DefaultLocale
	}
	body, err := services.ImportTemplateXLSX(&q.Row.Quiz, lang)
	if err != nil {
		Fail(c, err)
		return
	}
	sendXLSX(c, "sorla-question-template.xlsx", body)
}

// ---- dışa aktarma

// attachment güvenli bir Content-Disposition başlığı yazar (dosya adı yalnızca [a-z0-9.-]).
func attachment(c *gin.Context, filename string) {
	c.Header("Content-Disposition", `attachment; filename="`+filename+`"`)
	c.Header("Cache-Control", "no-store")
	c.Header("X-Content-Type-Options", "nosniff")
}

func shortID(id uuid.UUID) string { return strings.ReplaceAll(id.String(), "-", "")[:8] }

func (s *studioController) teamTemplate(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	q, err := s.d.Studio.FindCompetition(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	lang := sheetLang(c)
	if lang == "" {
		lang = q.DefaultLocale
	}
	body, err := services.TeamTemplateXLSX(&q.Competition, lang)
	if err != nil {
		Fail(c, err)
		return
	}
	sendXLSX(c, "sorla-team-template.xlsx", body)
}

func sendXLSX(c *gin.Context, filename string, body []byte) {
	attachment(c, filename)
	c.Data(http.StatusOK, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", body)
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

type wrongPickDTO struct {
	Option string `json:"option"`
	Count  int    `json:"count"`
}

type questionFindingDTO struct {
	StageID        uuid.UUID     `json:"stage_id"`
	StagePosition  int16         `json:"stage_position"`
	Ordinal        int           `json:"ordinal"`
	Text           any           `json:"text"`
	CorrectLetters string        `json:"correct_letters"`
	CorrectValue   *float64      `json:"correct_value"`
	Correct        int           `json:"correct"`
	Teams          int           `json:"teams"`
	AvgMS          *int          `json:"avg_ms"`
	TopWrong       *wrongPickDTO `json:"top_wrong"`
}

type teamFindingDTO struct {
	TeamID        uuid.UUID `json:"team_id"`
	Name          any       `json:"name"`
	Rank          *int      `json:"rank"`
	Total         int       `json:"total"`
	Correct       int       `json:"correct"`
	Questions     int       `json:"questions"`
	AvgMS         *int      `json:"avg_ms"`
	LongestStreak int       `json:"longest_streak"`
	KnewHardest   bool      `json:"knew_hardest"`
	Status        string    `json:"status"`
}

type fastestDTO struct {
	TeamID uuid.UUID `json:"team_id"`
	AvgMS  int       `json:"avg_ms"`
}

type streakDTO struct {
	TeamIDs []uuid.UUID `json:"team_ids"`
	Length  int         `json:"length"`
}

type gameSummaryDTO struct {
	TeamCount int                 `json:"team_count"`
	Correct   int                 `json:"correct"`
	Possible  int                 `json:"possible"`
	Hardest   *questionFindingDTO `json:"hardest"`
	Easiest   *questionFindingDTO `json:"easiest"`
	Fastest   *fastestDTO         `json:"fastest"`
	Streak    *streakDTO          `json:"streak"`
	Teams     []teamFindingDTO    `json:"teams"`
}

func newQuestionFinding(q *services.QuestionFinding) *questionFindingDTO {
	if q == nil {
		return nil
	}
	return &questionFindingDTO{StageID: q.StageID, StagePosition: q.StagePosition, Ordinal: q.Ordinal, Text: q.Text,
		CorrectLetters: q.CorrectLetters, CorrectValue: q.CorrectValue, Correct: q.Correct, Teams: q.Teams, AvgMS: q.AvgMS,
		TopWrong: (*wrongPickDTO)(q.TopWrong)}
}

func (s *studioController) summary(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	sum, err := s.d.Studio.GameSummary(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	if sum == nil {
		Respond(c, http.StatusOK, gin.H{"summary": nil})
		return
	}
	teams := make([]teamFindingDTO, len(sum.Teams))
	for i, t := range sum.Teams {
		teams[i] = teamFindingDTO{TeamID: t.TeamID, Name: t.Name, Rank: t.Rank, Total: t.Total, Correct: t.Correct, Questions: t.Questions,
			AvgMS: t.AvgMS, LongestStreak: t.LongestStreak, KnewHardest: t.KnewHardest, Status: t.Status}
	}
	Respond(c, http.StatusOK, gin.H{"summary": gameSummaryDTO{TeamCount: sum.TeamCount, Correct: sum.Correct, Possible: sum.Possible,
		Hardest: newQuestionFinding(sum.Hardest), Easiest: newQuestionFinding(sum.Easiest),
		Fastest: (*fastestDTO)(sum.Fastest), Streak: (*streakDTO)(sum.Streak), Teams: teams}})
}

func (s *studioController) resultsXLSX(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	body, err := s.d.Studio.ResultsXLSX(c.Request.Context(), id, sheetLang(c))
	if err != nil {
		Fail(c, err)
		return
	}
	sendXLSX(c, "sorla-"+shortID(id)+"-results.xlsx", body)
}

// ---- quiz yedeği

// restoreReadTimeout büyük yedeğin yükleme süresidir (sunucunun genel ReadTimeout'u 30 sn'dir).
const restoreReadTimeout = 10 * time.Minute

func (s *studioController) backup(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	b, err := s.d.Studio.PrepareBackup(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	attachment(c, "sorla-"+shortID(id)+"-backup.zip")
	c.Header("Content-Type", "application/zip")
	c.Status(http.StatusOK)
	if err := b.Write(c.Request.Context(), s.d.Media.Storage(), c.Writer); err != nil {
		slog.ErrorContext(c.Request.Context(), "backup stream failed",
			"request_id", c.Writer.Header().Get(requestIDHeader), "path", c.FullPath(), "err", err)
		// Durum kodu gitti: bağlantı kesilir ki istemci yarım zip'i tamamlanmış sanmasın.
		panic(http.ErrAbortHandler)
	}
}

func (s *studioController) restore(c *gin.Context) {
	// Desteklemeyen yazıcıda (test kaydedicisi) genel süre geçerli kalır.
	_ = http.NewResponseController(c.Writer).SetReadDeadline(time.Now().Add(restoreReadTimeout))
	part, ok := filePart(c)
	if !ok {
		return
	}
	defer part.Close()
	f, err := s.d.Media.Storage().Spool()
	if err != nil {
		Fail(c, err)
		return
	}
	defer f.Close()
	n, err := io.Copy(f, io.LimitReader(part, services.BackupMaxBytes+1))
	switch {
	case mediaproc.IsNoSpace(err):
		Fail(c, services.ErrStorageFull)
		return
	case err != nil:
		importReadFail(c, err)
		return
	case n > services.BackupMaxBytes:
		Fail(c, services.ErrBackupTooLarge)
		return
	}
	res, err := s.d.Studio.RestoreBackup(c.Request.Context(), s.d.Media, middleware.AdminFrom(c).UserID, f, n)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, gin.H{"quiz_id": res.Quiz.Row.ID, "missing_media": res.MissingMedia, "missing_theme": res.MissingTheme})
}
