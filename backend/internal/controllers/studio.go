package controllers

import (
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Bu dosya stüdyo uçlarıdır (PC §8.3–§8.5): quiz, hazır grup, soru ve admin oyun uçları; hepsi
// AuthAdmin. Doğrulama kuralları servis katmanındadır; burada yalnızca gövde/kimlik ayrıştırılır.

type studioController struct {
	d        Deps
	restores sync.Map // süren geri yüklemeler (hesap kimliği)
}

func registerStudio(g *gin.RouterGroup, reg *registrar, d Deps, lim gin.HandlerFunc) {
	if d.Studio == nil {
		return
	}
	s := &studioController{d: d}
	add := func(method, path string, h gin.HandlerFunc) { reg.add(g, method, path, AuthAdmin, lim, h) }

	add(http.MethodGet, "/competitions", s.listCompetitions)
	add(http.MethodPost, "/competitions", s.createCompetition)
	add(http.MethodGet, "/competitions/:id", s.getCompetition)
	add(http.MethodPatch, "/competitions/:id", s.patchCompetition)
	add(http.MethodDelete, "/competitions/:id", s.deleteCompetition)
	add(http.MethodGet, "/competitions/:id/readiness", s.competitionReadiness)
	add(http.MethodGet, "/competitions/:id/games", s.competitionGames)
	add(http.MethodPost, "/competitions/:id/games", s.openCompetition)
	add(http.MethodGet, "/competitions/:id/stages", s.competitionStages)
	add(http.MethodPut, "/competitions/:id/stages", s.replaceCompetitionStages)

	add(http.MethodGet, "/quizzes", s.listQuizzes)
	add(http.MethodPost, "/quizzes", s.createQuiz)
	add(http.MethodGet, "/quizzes/:id", s.getQuiz)
	add(http.MethodPatch, "/quizzes/:id", s.patchQuiz)
	add(http.MethodDelete, "/quizzes/:id", s.deleteQuiz)
	add(http.MethodGet, "/quizzes/:id/readiness", s.readiness)
	add(http.MethodGet, "/quizzes/:id/games", s.listGames)
	add(http.MethodPost, "/quizzes/:id/games", s.openGame)

	add(http.MethodPost, "/demo", s.startDemo)
	add(http.MethodDelete, "/demo", s.endDemo)

	add(http.MethodGet, "/games", s.accountGames)
	add(http.MethodGet, "/games/:id", s.getGame)
	add(http.MethodPost, "/games/:id/host-sessions", s.createHostSession)
	add(http.MethodGet, "/games/:id/host-sessions", s.listHostSessions)
	add(http.MethodDelete, "/games/:id/host-sessions/:hsId", s.revokeHostSession)
	add(http.MethodPost, "/games/:id/finish", s.finishGame)
	add(http.MethodPost, "/games/:id/sessions/current/abort", s.abortSession)
	add(http.MethodDelete, "/games/:id", s.deleteGame)
	add(http.MethodGet, "/games/:id/sessions", s.listSessions)

	add(http.MethodGet, "/scoring-rules", s.scoringRules)

	add(http.MethodGet, "/competitions/:id/teams", s.listTeams)
	add(http.MethodPost, "/competitions/:id/teams", s.createTeam)
	add(http.MethodPut, "/competitions/:id/teams/order", s.reorderTeams)
	add(http.MethodPatch, "/competition-teams/:id", s.patchTeam)
	add(http.MethodDelete, "/competition-teams/:id", s.deleteTeam)
	add(http.MethodPost, "/competition-teams/:id/rotate-code", s.rotateCode)

	add(http.MethodGet, "/quizzes/:id/questions", s.listQuestions)
	add(http.MethodPost, "/quizzes/:id/questions", s.createQuestion)
	add(http.MethodPut, "/quizzes/:id/questions/order", s.reorderQuestions)
	add(http.MethodPatch, "/quizzes/:id/questions", s.setQuestionValues)
	add(http.MethodPost, "/quizzes/:id/questions/:questionId/restore", s.restoreQuestion)
	add(http.MethodGet, "/questions/:id", s.getQuestion)
	add(http.MethodPut, "/questions/:id", s.updateQuestion)
	add(http.MethodDelete, "/questions/:id", s.deleteQuestion)
	add(http.MethodPost, "/questions/:id/duplicate", s.duplicateQuestion)

	add(http.MethodGet, "/quizzes/:id/slides", s.listSlides)
	add(http.MethodPost, "/quizzes/:id/slides", s.createSlide)
	add(http.MethodPut, "/slides/:id", s.updateSlide)
	add(http.MethodDelete, "/slides/:id", s.deleteSlide)

	s.registerThemes(add)

	registerStudioIO(g, reg, d, lim)
}

// clientOf isteğin IP ve User-Agent bilgisidir (host oturumu kaydı için; loglanmaz).
func clientOf(c *gin.Context) services.Client {
	return services.Client{IP: c.ClientIP(), UserAgent: c.GetHeader("User-Agent")}
}

// ---- quiz

func (s *studioController) listQuizzes(c *gin.Context) {
	limit := 0
	if v := c.Query("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil {
			invalid(c)
			return
		}
		limit = n
	}
	ctx := c.Request.Context()
	page, err := s.d.Studio.ListQuizzes(ctx, middleware.AdminFrom(c).UserID, c.Query("q"), limit, c.Query("cursor"))
	if err != nil {
		Fail(c, err)
		return
	}
	var covers []uuid.UUID
	for _, r := range page.Items {
		if r.CoverAssetID != nil {
			covers = append(covers, *r.CoverAssetID)
		}
	}
	if page.Resume != nil && page.Resume.Card.CoverAssetID != nil {
		covers = append(covers, *page.Resume.Card.CoverAssetID)
	}
	media := map[uuid.UUID]string{}
	if s.d.Game != nil && len(covers) > 0 {
		if media, err = s.d.Game.MediaURLs(ctx, covers); err != nil {
			Fail(c, err)
			return
		}
	}
	var next any
	if page.NextCursor != "" {
		next = page.NextCursor
	}
	items := make([]quizListItemDTO, len(page.Items))
	for i, card := range page.Items {
		items[i] = toQuizListItemDTO(card, page.ShareAllowed, media)
	}
	var resume any
	if r := page.Resume; r != nil {
		resume = gin.H{"quiz": toQuizListItemDTO(r.Card, page.ShareAllowed, media), "question": r.Game.Question, "team_count": r.Game.TeamCount}
	}
	Respond(c, http.StatusOK, gin.H{"items": items, "next_cursor": next, "resume": resume})
}

func (s *studioController) createQuiz(c *gin.Context) {
	var body services.QuizInput
	if !bindJSON(c, &body, false) {
		return
	}
	q, err := s.d.Studio.CreateQuiz(c.Request.Context(), middleware.AdminFrom(c).UserID, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, toQuizDTO(*q))
}

func (s *studioController) getQuiz(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	q, err := s.d.Studio.GetQuiz(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toQuizDTO(*q))
}

func (s *studioController) patchQuiz(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.QuizPatch
	if !bindJSON(c, &body, false) {
		return
	}
	q, err := s.d.Studio.PatchQuiz(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toQuizDTO(*q))
}

func (s *studioController) deleteQuiz(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body struct {
		ConfirmTitle string `json:"confirm_title"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if err := s.d.Studio.DeleteQuiz(c.Request.Context(), id, body.ConfirmTitle); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

func (s *studioController) readiness(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	rep, err := s.d.Studio.Readiness(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, rep)
}

// ---- oyunlar

func (s *studioController) listGames(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	rows, err := s.d.Studio.ListGames(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toGameListDTO(rows))
}

func (s *studioController) accountGames(c *gin.Context) {
	open, finished, err := s.d.Studio.AccountGames(c.Request.Context(), middleware.AdminFrom(c).UserID)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{"open": toGameListDTO(open), "finished": toGameListDTO(finished)})
}

func (s *studioController) competitionReadiness(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	report, err := s.d.Studio.CompetitionReadiness(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, report)
}

func (s *studioController) competitionGames(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	rows, err := s.d.Studio.ListCompetitionGames(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toGameListDTO(rows))
}

type openGameBody struct {
	HostLabel string `json:"host_label"`
	RequestID string `json:"request_id"`
}

func (s *studioController) openGame(c *gin.Context) {
	var body openGameBody
	if bindJSON(c, &body, false) {
		s.startGame(c, body, services.OpenGameInput{})
	}
}

func (s *studioController) openCompetition(c *gin.Context) {
	var body struct {
		openGameBody
		TeamIDs []uuid.UUID `json:"team_ids"`
	}
	if bindJSON(c, &body, false) {
		s.startGame(c, body.openGameBody, services.OpenGameInput{Competition: true, TeamIDs: body.TeamIDs})
	}
}

func (s *studioController) startGame(c *gin.Context, body openGameBody, in services.OpenGameInput) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	rid, ok := parseRequestID(c, body.RequestID)
	if !ok {
		return
	}
	in.RequestID, in.HostLabel = rid, body.HostLabel
	res, err := s.d.Studio.OpenGame(c.Request.Context(), id, in, clientOf(c))
	if err != nil {
		Fail(c, err)
		return
	}
	status := http.StatusCreated
	if res.Replayed {
		status = http.StatusOK
	}
	Respond(c, status, gin.H{"game": toGameDTO(res.Game), "host_token": res.HostToken, "host_expires_at": res.HostExpiresAt})
}

// startDemo POST /demo?lang= {quiz_id? | competition_id?}: hesabın önceki demosunu silip yenisini açar (PC §8.4).
func (s *studioController) startDemo(c *gin.Context) {
	var body struct {
		QuizID        *uuid.UUID `json:"quiz_id"`
		CompetitionID *uuid.UUID `json:"competition_id"`
	}
	if !bindJSON(c, &body, true) {
		return
	}
	res, err := s.d.Studio.StartDemo(c.Request.Context(), middleware.AdminFrom(c).UserID,
		services.DemoInput{Lang: c.Query("lang"), QuizID: body.QuizID, CompetitionID: body.CompetitionID}, clientOf(c))
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, gin.H{"game": toGameDTO(res.Game), "host_token": res.HostToken, "host_expires_at": res.HostExpiresAt, "bots": res.Bots})
}

// endDemo DELETE /demo: demoyu iz bırakmadan siler; demo yoksa da başarılıdır.
func (s *studioController) endDemo(c *gin.Context) {
	if err := s.d.Studio.EndDemo(c.Request.Context(), middleware.AdminFrom(c).UserID); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

func (s *studioController) getGame(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	o, err := s.d.Studio.GetGame(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toGameDetailDTO(o))
}

type labelBody struct {
	Label string `json:"label"`
}

// createHostSession POST /games/:id/host-sessions → {host_token, expires_at} (stüdyonun "Host paneline git").
func (s *studioController) createHostSession(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body labelBody
	if !bindJSON(c, &body, true) {
		return
	}
	res, err := s.d.Studio.CreateHostSession(c.Request.Context(), id, body.Label, clientOf(c))
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, gin.H{"host_token": res.Token, "expires_at": res.ExpiresAt})
}

type hostSessionDTO struct {
	ID         uuid.UUID `json:"id"`
	Label      *string   `json:"label"`
	Origin     string    `json:"origin"`
	CreatedAt  time.Time `json:"created_at"`
	LastSeenAt time.Time `json:"last_seen_at"`
	ExpiresAt  time.Time `json:"expires_at"`
	Connected  bool      `json:"connected"`
}

// listHostSessions GET /games/:id/host-sessions.
func (s *studioController) listHostSessions(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	hs, err := s.d.Access.ListHostSessions(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]hostSessionDTO, 0, len(hs))
	for _, h := range hs {
		out = append(out, hostSessionDTO{ID: h.ID, Label: h.Label, Origin: h.Origin, CreatedAt: h.CreatedAt,
			LastSeenAt: h.LastSeenAt, ExpiresAt: h.ExpiresAt, Connected: s.d.Presence.HostSessionConnected(h.ID)})
	}
	Respond(c, http.StatusOK, out)
}

// revokeHostSession DELETE /games/:id/host-sessions/:hsId (iptal servis içinden `revoked` gönderir).
func (s *studioController) revokeHostSession(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	hsID, ok := pathUUID(c, "hsId")
	if !ok {
		return
	}
	if err := s.d.Access.RevokeGameHostSession(c.Request.Context(), id, hsID, uuid.Nil); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

// Gövde isteğe bağlıdır: {"abort_session": true} açık oturumu da kapatır; açılmış soru varsa sonuçlar saklanır.
func (s *studioController) finishGame(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body struct {
		AbortSession bool `json:"abort_session"`
	}
	if !bindJSON(c, &body, true) {
		return
	}
	if body.AbortSession {
		err := s.d.Studio.EndGameKeepingResults(c.Request.Context(), id, services.AdminActor(middleware.AdminFrom(c).UserID))
		if err != nil {
			Fail(c, err)
			return
		}
		o, err := s.d.Studio.GetGame(c.Request.Context(), id)
		if err != nil {
			Fail(c, err)
			return
		}
		Respond(c, http.StatusOK, toGameDTO(o.Game))
		return
	}
	g, err := s.d.Studio.FinishGame(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toGameDTO(*g))
}

// abortSession POST /games/:id/sessions/current/abort {confirm: "ABORT"}.
func (s *studioController) abortSession(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body struct {
		Confirm string `json:"confirm"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if err := s.d.Game.AbortOpenSession(c.Request.Context(), id, middleware.AdminFrom(c).UserID, body.Confirm); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

// deleteGame DELETE /games/:id {confirm: "DELETE"}.
func (s *studioController) deleteGame(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body struct {
		Confirm string `json:"confirm"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if err := s.d.Studio.DeleteGame(c.Request.Context(), id, body.Confirm); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

type sessionSummaryDTO struct {
	ID            uuid.UUID  `json:"id"`
	StageID       uuid.UUID  `json:"stage_id"`
	Status        string     `json:"status"`
	StartedAt     time.Time  `json:"started_at"`
	EndedAt       *time.Time `json:"ended_at"`
	QuestionCount int        `json:"question_count"`
}

// listSessions GET /games/:id/sessions.
func (s *studioController) listSessions(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	rows, err := s.d.Studio.ListSessions(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]sessionSummaryDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, sessionSummaryDTO{ID: r.ID, StageID: r.StageID, Status: r.Status, StartedAt: r.StartedAt, EndedAt: r.EndedAt, QuestionCount: r.QuestionCount})
	}
	Respond(c, http.StatusOK, out)
}

func (s *studioController) scoringRules(c *gin.Context) {
	Respond(c, http.StatusOK, s.d.Studio.ScoringRules())
}

// ---- hazır gruplar

func (s *studioController) listTeams(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	ts, err := s.d.Studio.ListCompetitionTeams(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toCompetitionTeamDTOs(ts))
}

func (s *studioController) createTeam(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.TeamInput
	if !bindJSON(c, &body, false) {
		return
	}
	t, err := s.d.Studio.CreateCompetitionTeam(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, toCompetitionTeamDTO(*t))
}

func (s *studioController) patchTeam(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.TeamPatch
	if !bindJSON(c, &body, false) {
		return
	}
	t, err := s.d.Studio.PatchCompetitionTeam(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toCompetitionTeamDTO(*t))
}

func (s *studioController) deleteTeam(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	if err := s.d.Studio.DeleteCompetitionTeam(c.Request.Context(), id); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

func (s *studioController) reorderTeams(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body struct {
		TeamIDs []uuid.UUID `json:"team_ids"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	ts, err := s.d.Studio.ReorderCompetitionTeams(c.Request.Context(), id, body.TeamIDs)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toCompetitionTeamDTOs(ts))
}

// rotateCode POST /competition-teams/:id/rotate-code → {join_code}; açık oyundaki kopyanın cihazları iptal edilir.
func (s *studioController) rotateCode(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	code, err := s.d.Studio.RotateCode(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{"join_code": code})
}

// ---- soru

func (s *studioController) listQuestions(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	vs, err := s.d.Studio.ListQuestions(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toQuestionDTOs(vs))
}

func (s *studioController) createQuestion(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.QuestionInput
	if !bindJSON(c, &body, false) {
		return
	}
	v, err := s.d.Studio.CreateQuestion(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, toQuestionDTO(*v))
}

func (s *studioController) getQuestion(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	v, err := s.d.Studio.GetQuestion(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toQuestionDTO(*v))
}

func (s *studioController) updateQuestion(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.QuestionInput
	if !bindJSON(c, &body, false) {
		return
	}
	if body.AfterQuestionID != nil {
		invalid(c) // yalnız POST'ta anlamlı
		return
	}
	v, err := s.d.Studio.UpdateQuestion(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toQuestionDTO(*v))
}

func (s *studioController) deleteQuestion(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	if err := s.d.Studio.DeleteQuestion(c.Request.Context(), id); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

func (s *studioController) reorderQuestions(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body struct {
		QuestionIDs []uuid.UUID `json:"question_ids"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	vs, err := s.d.Studio.ReorderQuestions(c.Request.Context(), id, body.QuestionIDs)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toQuestionDTOs(vs))
}

// setQuestionValues soruların süre/puan/temasını topluca değiştirir.
func (s *studioController) setQuestionValues(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body struct {
		Items []services.QuestionValues `json:"items"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	vs, err := s.d.Studio.SetQuestionValues(c.Request.Context(), id, body.Items)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toQuestionDTOs(vs))
}

// restoreQuestion az önce silinen soruyu geri koyar ("Geri al").
func (s *studioController) restoreQuestion(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	qid, ok := pathUUID(c, "questionId")
	if !ok {
		return
	}
	vs, err := s.d.Studio.RestoreQuestion(c.Request.Context(), id, qid)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toQuestionDTOs(vs))
}

func (s *studioController) duplicateQuestion(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	v, err := s.d.Studio.DuplicateQuestion(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, toQuestionDTO(*v))
}

func (s *studioController) listSlides(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	vs, err := s.d.Studio.ListSlides(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]slideDTO, len(vs))
	for i, v := range vs {
		out[i] = toSlideDTO(v)
	}
	Respond(c, http.StatusOK, out)
}

func (s *studioController) createSlide(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.SlideInput
	if !bindJSON(c, &body, false) {
		return
	}
	v, err := s.d.Studio.CreateSlide(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, toSlideDTO(*v))
}

func (s *studioController) updateSlide(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.SlideInput
	if !bindJSON(c, &body, false) {
		return
	}
	v, err := s.d.Studio.UpdateSlide(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toSlideDTO(*v))
}

func (s *studioController) deleteSlide(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	if err := s.d.Studio.DeleteSlide(c.Request.Context(), id); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}
