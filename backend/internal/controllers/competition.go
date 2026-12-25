package controllers

import (
	"net/http"
	"strconv"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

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
	ctx := c.Request.Context()
	page, err := s.d.Studio.ListCompetitions(ctx, middleware.AdminFrom(c).UserID, c.Query("q"), limit, c.Query("cursor"))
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
	media := map[uuid.UUID]string{}
	if s.d.Game != nil && len(covers) > 0 {
		if media, err = s.d.Game.MediaURLs(ctx, covers); err != nil {
			Fail(c, err)
			return
		}
	}
	Respond(c, http.StatusOK, gin.H{"items": toCompetitionListDTO(page.Items, media), "next_cursor": page.NextCursor})
}

func (s *studioController) createCompetition(c *gin.Context) {
	var body services.CompetitionInput
	if !bindJSON(c, &body, false) {
		return
	}
	q, err := s.d.Studio.CreateCompetition(c.Request.Context(), middleware.AdminFrom(c).UserID, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, toCompetitionDTO(*q))
}

func (s *studioController) getCompetition(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	q, err := s.d.Studio.FindCompetition(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toCompetitionDTO(*q))
}

func (s *studioController) patchCompetition(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.CompetitionInput
	if !bindJSON(c, &body, false) {
		return
	}
	q, err := s.d.Studio.PatchCompetition(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toCompetitionDTO(*q))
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

type competitionDTO struct {
	TiebreakQuizID   *uuid.UUID           `json:"tiebreak_quiz_id"`
	ID               uuid.UUID            `json:"id"`
	Title            models.LocalizedText `json:"title"`
	Description      models.LocalizedText `json:"description"`
	ContentLocales   []string             `json:"content_locales"`
	DefaultLocale    string               `json:"default_locale"`
	AnswerMode       string               `json:"answer_mode"`
	PlayersEnabled   bool                 `json:"players_enabled"`
	OptionsWithTimer bool                 `json:"options_with_timer"`
	GrandFinal       bool                 `json:"grand_final"`
	ThemeID          *uuid.UUID           `json:"theme_id"`
	CoverAssetID     *uuid.UUID           `json:"cover_asset_id"`
	StageCount       int                  `json:"stage_count"`
	OpenGameID       *uuid.UUID           `json:"open_game_id"`
	LastPlayedAt     *time.Time           `json:"last_played_at"`
	CreatedAt        time.Time            `json:"created_at"`
	UpdatedAt        time.Time            `json:"updated_at"`
}

func toCompetitionDTO(q repository.CompetitionRow) competitionDTO {
	return competitionDTO{ID: q.ID, Title: q.Title, Description: q.Description, ContentLocales: []string(q.ContentLocales),
		DefaultLocale: q.DefaultLocale, AnswerMode: q.AnswerMode, PlayersEnabled: q.PlayersEnabled, OptionsWithTimer: q.OptionsWithTimer, GrandFinal: q.GrandFinal,
		TiebreakQuizID: q.TiebreakQuizID, ThemeID: q.ThemeID, CoverAssetID: q.CoverAssetID, StageCount: q.StageCount,
		OpenGameID: q.OpenGameID, LastPlayedAt: utcPtr(q.LastPlayedAt),
		CreatedAt: q.CreatedAt.UTC(), UpdatedAt: q.UpdatedAt.UTC()}
}

type competitionListItemDTO struct {
	ID      uuid.UUID            `json:"id"`
	Title   models.LocalizedText `json:"title"`
	ThemeID *uuid.UUID           `json:"theme_id"`
	// StageNames kart kapağında yazılır; adı boş etapta quiz başlığı gelir.
	StageNames   repository.StageNames `json:"stage_names"`
	CoverURL     *string               `json:"cover_url"`
	StageCount   int                   `json:"stage_count"`
	LastPlayedAt *time.Time            `json:"last_played_at"`
	OpenGameID   *uuid.UUID            `json:"open_game_id"`
	UpdatedAt    time.Time             `json:"updated_at"`
}

func toCompetitionListDTO(rows []repository.CompetitionRow, media map[uuid.UUID]string) []competitionListItemDTO {
	out := make([]competitionListItemDTO, len(rows))
	for i, r := range rows {
		out[i] = competitionListItemDTO{ID: r.ID, Title: r.Title, ThemeID: r.ThemeID, StageNames: r.StageNames, StageCount: r.StageCount,
			LastPlayedAt: utcPtr(r.LastPlayedAt), OpenGameID: r.OpenGameID, UpdatedAt: r.UpdatedAt.UTC()}
		if r.CoverAssetID != nil {
			if u, ok := media[*r.CoverAssetID]; ok {
				out[i].CoverURL = &u
			}
		}
	}
	return out
}

type competitionStageDTO struct {
	ID            uuid.UUID `json:"id"`
	CompetitionID uuid.UUID `json:"competition_id"`
	Position      int16     `json:"position"`
	services.CompetitionStageInput
}

func competitionStagesDTO(rows []models.CompetitionStage) []competitionStageDTO {
	out := make([]competitionStageDTO, len(rows))
	for i, r := range rows {
		out[i] = competitionStageDTO{ID: r.ID, CompetitionID: r.CompetitionID, Position: r.Position,
			CompetitionStageInput: services.CompetitionStageInput{QuizID: r.QuizID, Title: r.Title, QuestionCount: r.QuestionCount,
				AdvanceCount: r.AdvanceCount, CarryPoints: r.CarryPoints, AnswerMode: r.AnswerMode, ScoringRule: r.ScoringRule}}
	}
	return out
}

func (s *studioController) competitionStages(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	rows, err := s.d.Studio.CompetitionStages(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, competitionStagesDTO(rows))
}

func (s *studioController) replaceCompetitionStages(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body struct {
		Stages []services.CompetitionStageInput `json:"stages"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	rows, err := s.d.Studio.ReplaceCompetitionStages(c.Request.Context(), id, body.Stages)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, competitionStagesDTO(rows))
}
