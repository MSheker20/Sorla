package controllers

import (
	"context"
	"net/http"
	"strconv"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Bu dosya stüdyo içerik uçlarıdır (PC §8.3–§8.5, §8.8): hepsi AuthAdmin. Doğrulama kuralları
// (dil, uzunluk, sayı sınırları) servis katmanındadır; burada yalnızca gövde/kimlik ayrıştırılır.

type studioController struct{ d Deps }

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
	add(http.MethodGet, "/competitions/:id/readiness", s.readiness)
	add(http.MethodPost, "/competitions/:id/ready", s.lifecycle(s.d.Studio.MarkReady))
	add(http.MethodPost, "/competitions/:id/draft", s.lifecycle(s.d.Studio.MarkDraft))
	add(http.MethodPost, "/competitions/:id/finish", s.lifecycle(s.d.Studio.Finish))
	add(http.MethodPost, "/competitions/:id/archive", s.lifecycle(s.d.Studio.Archive))
	add(http.MethodPost, "/competitions/:id/unarchive", s.lifecycle(s.d.Studio.Unarchive))
	add(http.MethodPost, "/competitions/:id/clone", s.clone)
	if d.Game != nil {
		add(http.MethodPost, "/competitions/:id/sessions/current/abort", s.abortSession)
	}
	add(http.MethodPut, "/competitions/:id/host-pin", s.setHostPIN)
	add(http.MethodDelete, "/competitions/:id/host-pin", s.clearHostPIN)

	registerAdminAccess(g, reg, d, lim)

	add(http.MethodGet, "/scoring-rules", s.scoringRules)
	add(http.MethodGet, "/competitions/:id/stages", s.listStages)
	add(http.MethodPost, "/competitions/:id/stages", s.createStage)
	add(http.MethodPut, "/competitions/:id/stages/order", s.reorderStages)
	add(http.MethodPatch, "/stages/:id", s.patchStage)
	add(http.MethodDelete, "/stages/:id", s.deleteStage)

	add(http.MethodGet, "/competitions/:id/teams", s.listTeams)
	add(http.MethodPost, "/competitions/:id/teams", s.createTeam)
	add(http.MethodPatch, "/teams/:id", s.patchTeam)
	add(http.MethodDelete, "/teams/:id", s.deleteTeam)
	add(http.MethodPost, "/teams/:id/rotate-code", s.rotateCode)
	add(http.MethodGet, "/stages/:id/teams", s.listStageTeams)
	add(http.MethodPut, "/stages/:id/teams", s.setStageTeams)

	add(http.MethodGet, "/stages/:id/questions", s.listQuestions)
	add(http.MethodPost, "/stages/:id/questions", s.createQuestion)
	add(http.MethodPut, "/stages/:id/questions/order", s.reorderQuestions)
	add(http.MethodGet, "/questions/:id", s.getQuestion)
	add(http.MethodPut, "/questions/:id", s.updateQuestion)
	add(http.MethodDelete, "/questions/:id", s.deleteQuestion)
	add(http.MethodPost, "/questions/:id/duplicate", s.duplicateQuestion)

	s.registerThemes(add)

	registerStudioIO(g, reg, d, lim)
}

// ---- yarışma

func (s *studioController) listCompetitions(c *gin.Context) {
	limit := 0
	if v := c.Query("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil {
			invalid(c)
			return
		}
		limit = n
	}
	page, err := s.d.Studio.ListCompetitions(c.Request.Context(), c.Query("status"), limit, c.Query("cursor"))
	if err != nil {
		Fail(c, err)
		return
	}
	var next any
	if page.NextCursor != "" {
		next = page.NextCursor
	}
	Respond(c, http.StatusOK, gin.H{"items": toCompetitionListDTO(page.Items), "next_cursor": next})
}

func (s *studioController) createCompetition(c *gin.Context) {
	var body services.CompetitionInput
	if !bindJSON(c, &body, false) {
		return
	}
	comp, err := s.d.Studio.CreateCompetition(c.Request.Context(), middleware.AdminFrom(c).UserID, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, toCompetitionDTO(*comp))
}

func (s *studioController) getCompetition(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	comp, err := s.d.Studio.GetCompetition(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toCompetitionDTO(*comp))
}

func (s *studioController) patchCompetition(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.CompetitionPatch
	if !bindJSON(c, &body, false) {
		return
	}
	res, err := s.d.Studio.PatchCompetition(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	dto := toCompetitionDTO(res.Competition)
	dto.MissingDefaultCount = &res.MissingDefaultCnt
	Respond(c, http.StatusOK, dto)
}

func (s *studioController) deleteCompetition(c *gin.Context) {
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
	if err := s.d.Studio.DeleteCompetition(c.Request.Context(), id, body.ConfirmTitle); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

// ---- yaşam döngüsü (PC §3.3, §8.3)

type readinessIssueDTO struct {
	Code    string    `json:"code"`
	RefType string    `json:"ref_type"`
	RefID   uuid.UUID `json:"ref_id"`
	Locale  string    `json:"locale,omitempty"`
}

func toIssueDTOs(in []services.ReadinessIssue) []readinessIssueDTO {
	out := make([]readinessIssueDTO, len(in))
	for i, it := range in {
		out[i] = readinessIssueDTO{Code: it.Code, RefType: it.RefType, RefID: it.RefID, Locale: it.Locale}
	}
	return out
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
	Respond(c, http.StatusOK, gin.H{"ready": rep.Ready, "problems": toIssueDTOs(rep.Problems), "warnings": toIssueDTOs(rep.Warnings)})
}

// lifecycle bir durum geçişi servis çağrısını yarışma yanıtına bağlar.
func (s *studioController) lifecycle(fn func(context.Context, uuid.UUID) (*models.Competition, error)) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := pathUUID(c, "id")
		if !ok {
			return
		}
		comp, err := fn(c.Request.Context(), id)
		if err != nil {
			Fail(c, err)
			return
		}
		Respond(c, http.StatusOK, toCompetitionDTO(*comp))
	}
}

func (s *studioController) clone(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	comp, err := s.d.Studio.CloneCompetition(c.Request.Context(), id, middleware.AdminFrom(c).UserID)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, toCompetitionDTO(*comp))
}

// abortSession POST /competitions/:id/sessions/current/abort {confirm: "ABORT"}.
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

// registerStageWithdraw POST /stages/:id/teams/:teamId/withdraw (admin ya da host, PC §8.4).
func registerStageWithdraw(api *gin.RouterGroup, reg *registrar, d Deps) {
	if d.Studio == nil {
		return
	}
	s := &studioController{d: d}
	g := api.Group("/stages", middleware.NoStore(), adminOrHost(d))
	reg.add(g, http.MethodPost, "/:id/teams/:teamId/withdraw", AuthAdminHost,
		middleware.RateLimit(d.Limiter, middleware.ByPrincipal("withdraw"), 20, 20), s.withdraw)
}

func (s *studioController) withdraw(c *gin.Context) {
	stageID, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	teamID, ok := pathUUID(c, "teamId")
	if !ok {
		return
	}
	var body struct {
		Reason string `json:"reason"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	var scope *uuid.UUID // host yalnızca kendi yarışmasında çalışır; admin kapsamsızdır
	if h := middleware.HostFrom(c); h != nil {
		scope = &h.CompetitionID
	}
	row, compStatus, err := s.d.Studio.WithdrawTeam(c.Request.Context(), stageID, teamID, body.Reason, scope)
	if err != nil {
		Fail(c, err)
		return
	}
	// Dar DTO: uç host'a da açıktır; admin grup DTO'su (join_code, logo) burada dönmez.
	RespondContent(c, http.StatusOK, toWithdrawnDTO(*row), compStatus)
}

// setHostPIN PUT /competitions/:id/host-pin. PIN gövdeden okunur, hiçbir yerde loglanmaz.
func (s *studioController) setHostPIN(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body struct {
		PIN string `json:"pin"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if err := s.d.Studio.SetHostPIN(c.Request.Context(), id, body.PIN); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{"host_pin_set": true})
}

func (s *studioController) clearHostPIN(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	if err := s.d.Studio.ClearHostPIN(c.Request.Context(), id); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

// ---- etap

func (s *studioController) scoringRules(c *gin.Context) {
	Respond(c, http.StatusOK, s.d.Studio.ScoringRules())
}

func (s *studioController) listStages(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	rows, err := s.d.Studio.ListStages(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toStageDTOs(rows))
}

func (s *studioController) createStage(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.StageInput
	if !bindJSON(c, &body, false) {
		return
	}
	row, compStatus, err := s.d.Studio.CreateStage(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	RespondContent(c, http.StatusCreated, toStageDTO(*row), compStatus)
}

func (s *studioController) patchStage(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.StagePatch
	if !bindJSON(c, &body, false) {
		return
	}
	row, compStatus, err := s.d.Studio.PatchStage(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	RespondContent(c, http.StatusOK, toStageDTO(*row), compStatus)
}

func (s *studioController) deleteStage(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	compStatus, err := s.d.Studio.DeleteStage(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	RespondContent(c, http.StatusOK, gin.H{}, compStatus)
}

func (s *studioController) reorderStages(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body struct {
		StageIDs []uuid.UUID `json:"stage_ids"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	rows, compStatus, err := s.d.Studio.ReorderStages(c.Request.Context(), id, body.StageIDs)
	if err != nil {
		Fail(c, err)
		return
	}
	RespondContent(c, http.StatusOK, toStageDTOs(rows), compStatus)
}

// ---- grup

func (s *studioController) listTeams(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	vs, err := s.d.Studio.ListTeams(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]teamDTO, len(vs))
	for i, v := range vs {
		out[i] = toTeamViewDTO(v)
	}
	Respond(c, http.StatusOK, out)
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
	v, compStatus, err := s.d.Studio.CreateTeam(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	RespondContent(c, http.StatusCreated, toTeamViewDTO(*v), compStatus)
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
	v, compStatus, err := s.d.Studio.PatchTeam(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	RespondContent(c, http.StatusOK, toTeamViewDTO(*v), compStatus)
}

func (s *studioController) deleteTeam(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	compStatus, err := s.d.Studio.DeleteTeam(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	RespondContent(c, http.StatusOK, gin.H{}, compStatus)
}

// rotateCode POST /teams/:id/rotate-code → {join_code}; cihazlar iptal edilir, `revoked` olayını
// RevocationHook yayınlar.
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

func (s *studioController) listStageTeams(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	vs, err := s.d.Studio.ListStageTeams(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toStageTeamDTOs(vs))
}

func (s *studioController) setStageTeams(c *gin.Context) {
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
	vs, compStatus, err := s.d.Studio.SetStageTeams(c.Request.Context(), id, body.TeamIDs)
	if err != nil {
		Fail(c, err)
		return
	}
	RespondContent(c, http.StatusOK, toStageTeamDTOs(vs), compStatus)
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
	v, compStatus, err := s.d.Studio.CreateQuestion(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	RespondContent(c, http.StatusCreated, toQuestionDTO(*v), compStatus)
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
	v, compStatus, err := s.d.Studio.UpdateQuestion(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	RespondContent(c, http.StatusOK, toQuestionDTO(*v), compStatus)
}

func (s *studioController) deleteQuestion(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	compStatus, err := s.d.Studio.DeleteQuestion(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	RespondContent(c, http.StatusOK, gin.H{}, compStatus)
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
	vs, compStatus, err := s.d.Studio.ReorderQuestions(c.Request.Context(), id, body.QuestionIDs)
	if err != nil {
		Fail(c, err)
		return
	}
	RespondContent(c, http.StatusOK, toQuestionDTOs(vs), compStatus)
}

func (s *studioController) duplicateQuestion(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body struct {
		TargetStageID *uuid.UUID `json:"target_stage_id"`
	}
	if !bindJSON(c, &body, true) {
		return
	}
	v, compStatus, err := s.d.Studio.DuplicateQuestion(c.Request.Context(), id, body.TargetStageID)
	if err != nil {
		Fail(c, err)
		return
	}
	RespondContent(c, http.StatusCreated, toQuestionDTO(*v), compStatus)
}
