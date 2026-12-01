package controllers

import (
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
)

// Bu dosya stüdyo (admin) yanıt tipleridir. Yalnızca AuthAdmin uçlarında kullanılır: doğru şık
// işareti (`is_correct`), açıklama ve katılım kodu burada görünür; play/display/host tipleri
// internal/dto'dadır ve bu tipleri kullanmaz (PC §5, CODING_RULES §5.1). Alan alan elle eşlenir
// (izinli liste); modeller doğrudan serileştirilmez.

type competitionDTO struct {
	ID             uuid.UUID            `json:"id"`
	Title          models.LocalizedText `json:"title"`
	Description    models.LocalizedText `json:"description"`
	Status         string               `json:"status"`
	ContentLocales []string             `json:"content_locales"`
	DefaultLocale  string               `json:"default_locale"`
	AnswerMode     string               `json:"answer_mode"`
	PlayersEnabled bool                 `json:"players_enabled"`
	ThemeID        *uuid.UUID           `json:"theme_id"`
	HostPINSet     bool                 `json:"host_pin_set"`
	HostPINSetAt   *time.Time           `json:"host_pin_set_at"`
	CreatedBy      *uuid.UUID           `json:"created_by"`
	CreatedAt      time.Time            `json:"created_at"`
	UpdatedAt      time.Time            `json:"updated_at"`
	// MissingDefaultCount yalnızca PATCH yanıtında bulunur (PC §3.1).
	MissingDefaultCount *int `json:"missing_default_count,omitempty"`
}

func toCompetitionDTO(c models.Competition) competitionDTO {
	return competitionDTO{ID: c.ID, Title: c.Title, Description: c.Description, Status: c.Status,
		ContentLocales: []string(c.ContentLocales), DefaultLocale: c.DefaultLocale, AnswerMode: c.AnswerMode,
		PlayersEnabled: c.PlayersEnabled, ThemeID: c.ThemeID, HostPINSet: c.HostPINHash != nil, HostPINSetAt: c.HostPINSetAt,
		CreatedBy: c.CreatedBy, CreatedAt: c.CreatedAt.UTC(), UpdatedAt: c.UpdatedAt.UTC()}
}

type competitionListItemDTO struct {
	ID         uuid.UUID            `json:"id"`
	Title      models.LocalizedText `json:"title"`
	Status     string               `json:"status"`
	UpdatedAt  time.Time            `json:"updated_at"`
	StageCount int                  `json:"stage_count"`
	TeamCount  int                  `json:"team_count"`
}

func toCompetitionListDTO(rows []repository.CompetitionListRow) []competitionListItemDTO {
	out := make([]competitionListItemDTO, len(rows))
	for i, r := range rows {
		out[i] = competitionListItemDTO{ID: r.ID, Title: r.Title, Status: r.Status, UpdatedAt: r.UpdatedAt.UTC(),
			StageCount: r.StageCount, TeamCount: r.TeamCount}
	}
	return out
}

type stageDTO struct {
	ID            uuid.UUID            `json:"id"`
	CompetitionID uuid.UUID            `json:"competition_id"`
	Position      int16                `json:"position"`
	Title         models.LocalizedText `json:"title"`
	AnswerMode    *string              `json:"answer_mode"`
	ScoringRule   string               `json:"scoring_rule"`
	AdvanceCount  *int16               `json:"advance_count"`
	CarryPoints   bool                 `json:"carry_points"`
	Status        string               `json:"status"`
	CompletedAt   *time.Time           `json:"completed_at"`
	QuestionCount int                  `json:"question_count"`
	TeamCount     int                  `json:"team_count"`
	CreatedAt     time.Time            `json:"created_at"`
	UpdatedAt     time.Time            `json:"updated_at"`
}

func toStageDTO(r repository.StageListRow) stageDTO {
	return stageDTO{ID: r.ID, CompetitionID: r.CompetitionID, Position: r.Position, Title: r.Title, AnswerMode: r.AnswerMode,
		ScoringRule: r.ScoringRule, AdvanceCount: r.AdvanceCount, CarryPoints: r.CarryPoints, Status: r.Status,
		CompletedAt: r.CompletedAt, QuestionCount: r.QuestionCount, TeamCount: r.TeamCount,
		CreatedAt: r.CreatedAt.UTC(), UpdatedAt: r.UpdatedAt.UTC()}
}

func toStageDTOs(rows []repository.StageListRow) []stageDTO {
	out := make([]stageDTO, len(rows))
	for i, r := range rows {
		out[i] = toStageDTO(r)
	}
	return out
}

type teamDTO struct {
	ID                uuid.UUID            `json:"id"`
	CompetitionID     uuid.UUID            `json:"competition_id"`
	Name              models.LocalizedText `json:"name"`
	Color             string               `json:"color"`
	Shape             string               `json:"shape"`
	Fill              string               `json:"fill"`
	LogoAssetID       *uuid.UUID           `json:"logo_asset_id"`
	JoinCode          string               `json:"join_code"`
	JoinCodeRotatedAt time.Time            `json:"join_code_rotated_at"`
	DeviceCount       *int                 `json:"device_count,omitempty"`
	CreatedAt         time.Time            `json:"created_at"`
	UpdatedAt         time.Time            `json:"updated_at"`
}

func toTeamDTO(t models.Team, devices *int) teamDTO {
	return teamDTO{ID: t.ID, CompetitionID: t.CompetitionID, Name: t.Name, Color: t.Color, Shape: t.Shape, Fill: t.Fill,
		LogoAssetID: t.LogoAssetID, JoinCode: t.JoinCode, JoinCodeRotatedAt: t.JoinCodeRotatedAt.UTC(), DeviceCount: devices,
		CreatedAt: t.CreatedAt.UTC(), UpdatedAt: t.UpdatedAt.UTC()}
}

func toTeamViewDTO(v services.TeamView) teamDTO {
	n := v.DeviceCount
	return toTeamDTO(v.Team, &n)
}

type stageTeamDTO struct {
	ID        uuid.UUID `json:"id"`
	StageID   uuid.UUID `json:"stage_id"`
	TeamID    uuid.UUID `json:"team_id"`
	Position  int16     `json:"position"`
	Status    string    `json:"status"`
	Entry     string    `json:"entry"`
	FinalRank *int16    `json:"final_rank"`
	Team      teamDTO   `json:"team"`
}

func toStageTeamDTOs(vs []services.StageTeamView) []stageTeamDTO {
	out := make([]stageTeamDTO, len(vs))
	for i, v := range vs {
		st := v.StageTeam
		out[i] = stageTeamDTO{ID: st.ID, StageID: st.StageID, TeamID: st.TeamID, Position: st.Position, Status: st.Status,
			Entry: st.Entry, FinalRank: st.FinalRank, Team: toTeamDTO(v.Team, nil)}
	}
	return out
}

// withdrawnDTO POST /stages/:id/teams/:teamId/withdraw yanıtıdır (PC §8.4). Admin ve host'a açık uç
// olduğu için yalnızca etap kaydının kendi alanlarını taşır: grup ayrıntısı (join_code, logo) yoktur.
type withdrawnDTO struct {
	ID             uuid.UUID  `json:"id"`
	StageID        uuid.UUID  `json:"stage_id"`
	TeamID         uuid.UUID  `json:"team_id"`
	Position       int16      `json:"position"`
	Status         string     `json:"status"`
	WithdrawnAt    *time.Time `json:"withdrawn_at"`
	WithdrawReason *string    `json:"withdraw_reason"`
	WithdrawnBy    *string    `json:"withdrawn_by"`
}

func toWithdrawnDTO(st models.StageTeam) withdrawnDTO {
	d := withdrawnDTO{ID: st.ID, StageID: st.StageID, TeamID: st.TeamID, Position: st.Position, Status: st.Status,
		WithdrawReason: st.WithdrawReason, WithdrawnBy: st.WithdrawnBy}
	if st.WithdrawnAt != nil {
		t := st.WithdrawnAt.UTC()
		d.WithdrawnAt = &t
	}
	return d
}

type optionDTO struct {
	ID           uuid.UUID            `json:"id"`
	Position     int16                `json:"position"`
	Text         models.LocalizedText `json:"text"`
	IsCorrect    bool                 `json:"is_correct"`
	AudioAssetID *uuid.UUID           `json:"audio_asset_id"`
}

type questionDTO struct {
	ID           uuid.UUID            `json:"id"`
	StageID      uuid.UUID            `json:"stage_id"`
	Position     int16                `json:"position"`
	Type         string               `json:"type"`
	Text         models.LocalizedText `json:"text"`
	Passage      models.LocalizedText `json:"passage"`
	Explanation  models.LocalizedText `json:"explanation"`
	TimeLimitSec int16                `json:"time_limit_sec"`
	Points       int                  `json:"points"`
	AnswerMode   *string              `json:"answer_mode"`
	AudioAssetID *uuid.UUID           `json:"audio_asset_id"`
	ImageAssetID *uuid.UUID           `json:"image_asset_id"`
	Played       bool                 `json:"played"`
	Options      []optionDTO          `json:"options"`
	CreatedAt    time.Time            `json:"created_at"`
	UpdatedAt    time.Time            `json:"updated_at"`
}

func toQuestionDTO(v services.QuestionView) questionDTO {
	q := v.Question
	opts := make([]optionDTO, len(v.Options))
	for i, o := range v.Options {
		opts[i] = optionDTO{ID: o.ID, Position: o.Position, Text: o.Text, IsCorrect: o.IsCorrect, AudioAssetID: o.AudioAssetID}
	}
	return questionDTO{ID: q.ID, StageID: q.StageID, Position: q.Position, Type: q.Type, Text: q.Text, Passage: q.Passage,
		Explanation: q.Explanation, TimeLimitSec: q.TimeLimitSec, Points: q.Points, AnswerMode: q.AnswerMode,
		AudioAssetID: q.AudioAssetID, ImageAssetID: q.ImageAssetID, Played: v.Played, Options: opts,
		CreatedAt: q.CreatedAt.UTC(), UpdatedAt: q.UpdatedAt.UTC()}
}

func toQuestionDTOs(vs []services.QuestionView) []questionDTO {
	out := make([]questionDTO, len(vs))
	for i, v := range vs {
		out[i] = toQuestionDTO(v)
	}
	return out
}
