package controllers

import (
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
)

// Bu dosya stüdyo (admin) yanıt tipleridir. Yalnızca AuthAdmin uçlarında kullanılır: doğru şık
// işareti (`is_correct`), açıklama ve giriş kodu burada görünür; play/display/host tipleri
// internal/dto'dadır ve bu tipleri kullanmaz (PC §5, CODING_RULES §5.1). Alan alan elle eşlenir
// (izinli liste); modeller doğrudan serileştirilmez. Host'a açık uçların tipleri (oyun grubu, etap
// grubu, çekilme) giriş kodu içermez.

type quizDTO struct {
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
	QuestionCount    int                  `json:"question_count"`
	OpenGameID       *uuid.UUID           `json:"open_game_id"`
	LastPlayedAt     *time.Time           `json:"last_played_at"`
	// MissingDefaultCount varsayılan dilde eksik zorunlu metin sayısıdır (PC §3.1).
	MissingDefaultCount int        `json:"missing_default_count"`
	CreatedAt           time.Time  `json:"created_at"`
	UpdatedAt           time.Time  `json:"updated_at"`
	Sharing             sharingDTO `json:"sharing"`
}

func toQuizDTO(r services.QuizResult) quizDTO {
	q := r.Row
	return quizDTO{ID: q.ID, Title: q.Title, Description: q.Description, ContentLocales: []string(q.ContentLocales),
		DefaultLocale: q.DefaultLocale, AnswerMode: q.AnswerMode, PlayersEnabled: q.PlayersEnabled, OptionsWithTimer: q.OptionsWithTimer, GrandFinal: q.GrandFinal,
		ThemeID: q.ThemeID, CoverAssetID: q.CoverAssetID, QuestionCount: q.QuestionCount,
		OpenGameID: q.OpenGameID, LastPlayedAt: utcPtr(q.LastPlayedAt),
		MissingDefaultCount: r.MissingDefaultCount, CreatedAt: q.CreatedAt.UTC(), UpdatedAt: q.UpdatedAt.UTC(),
		Sharing: toSharingDTO(q, r.ShareAllowed)}
}

type quizListItemDTO struct {
	ID              uuid.UUID            `json:"id"`
	Title           models.LocalizedText `json:"title"`
	CoverURL        *string              `json:"cover_url"`
	ThemeID         *uuid.UUID           `json:"theme_id"`
	ThemeCount      int                  `json:"theme_count"`
	QuestionCount   int                  `json:"question_count"`
	IncompleteCount int                  `json:"incomplete_count"`
	FirstQuestion   *cardQuestionDTO     `json:"first_question"`
	LastPlayedAt    *time.Time           `json:"last_played_at"`
	OpenGameID      *uuid.UUID           `json:"open_game_id"`
	UpdatedAt       time.Time            `json:"updated_at"`
	Sharing         sharingDTO           `json:"sharing"`
}

// cardQuestionDTO kapak çizimi içindir; doğru şık bilgisi bilerek yoktur.
type cardQuestionDTO struct {
	ThemeID *uuid.UUID             `json:"theme_id"`
	Text    models.LocalizedText   `json:"text"`
	Options []models.LocalizedText `json:"options"`
}

func toQuizListItemDTO(r services.QuizCard, shareAllowed bool, media map[uuid.UUID]string) quizListItemDTO {
	out := quizListItemDTO{ID: r.ID, Title: r.Title, ThemeID: r.ThemeID, ThemeCount: r.ThemeCount,
		QuestionCount: r.QuestionCount, IncompleteCount: r.IncompleteCount,
		LastPlayedAt: utcPtr(r.LastPlayedAt), OpenGameID: r.OpenGameID, UpdatedAt: r.UpdatedAt.UTC(),
		Sharing: toSharingDTO(r.QuizListRow, shareAllowed)}
	if r.First != nil {
		out.FirstQuestion = &cardQuestionDTO{ThemeID: r.First.ThemeID, Text: r.First.Text, Options: r.First.Options}
	}
	if r.CoverAssetID != nil {
		if u, ok := media[*r.CoverAssetID]; ok {
			out.CoverURL = &u
		}
	}
	return out
}

func utcPtr(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	u := t.UTC()
	return &u
}

// competitionTeamDTO hazır gruptur (giriş kodu dahil; yalnızca admin).
type competitionTeamDTO struct {
	ID                uuid.UUID            `json:"id"`
	CompetitionID     uuid.UUID            `json:"competition_id"`
	Position          int16                `json:"position"`
	Name              models.LocalizedText `json:"name"`
	Color             string               `json:"color"`
	Shape             string               `json:"shape"`
	Fill              string               `json:"fill"`
	LogoAssetID       *uuid.UUID           `json:"logo_asset_id"`
	JoinCode          string               `json:"join_code"`
	JoinCodeRotatedAt time.Time            `json:"join_code_rotated_at"`
	CreatedAt         time.Time            `json:"created_at"`
	UpdatedAt         time.Time            `json:"updated_at"`
}

func toCompetitionTeamDTO(t models.CompetitionTeam) competitionTeamDTO {
	return competitionTeamDTO{ID: t.ID, CompetitionID: t.CompetitionID, Position: t.Position, Name: t.Name, Color: t.Color, Shape: t.Shape,
		Fill: t.Fill, LogoAssetID: t.LogoAssetID, JoinCode: t.JoinCode, JoinCodeRotatedAt: t.JoinCodeRotatedAt.UTC(),
		CreatedAt: t.CreatedAt.UTC(), UpdatedAt: t.UpdatedAt.UTC()}
}

func toCompetitionTeamDTOs(ts []models.CompetitionTeam) []competitionTeamDTO {
	out := make([]competitionTeamDTO, len(ts))
	for i, t := range ts {
		out[i] = toCompetitionTeamDTO(t)
	}
	return out
}

// gameTeamDTO oyundaki gruptur (host'a açık; giriş kodu yoktur).
type gameTeamDTO struct {
	ID                uuid.UUID            `json:"id"`
	GameID            uuid.UUID            `json:"game_id"`
	CompetitionTeamID *uuid.UUID           `json:"competition_team_id"`
	Name              models.LocalizedText `json:"name"`
	Color             string               `json:"color"`
	Shape             string               `json:"shape"`
	Fill              string               `json:"fill"`
	LogoAssetID       *uuid.UUID           `json:"logo_asset_id"`
}

func toGameTeamDTO(t models.GameTeam) gameTeamDTO {
	return gameTeamDTO{ID: t.ID, GameID: t.GameID, CompetitionTeamID: t.CompetitionTeamID, Name: t.Name, Color: t.Color, Shape: t.Shape,
		Fill: t.Fill, LogoAssetID: t.LogoAssetID}
}

type stageTeamDTO struct {
	ID        uuid.UUID   `json:"id"`
	StageID   uuid.UUID   `json:"stage_id"`
	TeamID    uuid.UUID   `json:"team_id"`
	Position  int16       `json:"position"`
	Status    string      `json:"status"`
	Entry     string      `json:"entry"`
	FinalRank *int16      `json:"final_rank"`
	Team      gameTeamDTO `json:"team"`
}

func toStageTeamDTOs(vs []services.StageTeamView) []stageTeamDTO {
	out := make([]stageTeamDTO, len(vs))
	for i, v := range vs {
		st := v.StageTeam
		out[i] = stageTeamDTO{ID: st.ID, StageID: st.StageID, TeamID: st.TeamID, Position: st.Position, Status: st.Status,
			Entry: st.Entry, FinalRank: st.FinalRank, Team: toGameTeamDTO(v.Team)}
	}
	return out
}

// withdrawnDTO POST /host/game/stages/:id/teams/:teamId/withdraw yanıtıdır (PC §8.4): yalnızca etap
// kaydının kendi alanları.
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
	return withdrawnDTO{ID: st.ID, StageID: st.StageID, TeamID: st.TeamID, Position: st.Position, Status: st.Status,
		WithdrawReason: st.WithdrawReason, WithdrawnBy: st.WithdrawnBy, WithdrawnAt: utcPtr(st.WithdrawnAt)}
}

type optionDTO struct {
	ID            uuid.UUID            `json:"id"`
	Position      int16                `json:"position"`
	Text          models.LocalizedText `json:"text"`
	IsCorrect     bool                 `json:"is_correct"`
	AudioAssetID  *uuid.UUID           `json:"audio_asset_id"`
	AudioStartSec *int                 `json:"audio_start_sec"`
	AudioEndSec   *int                 `json:"audio_end_sec"`
}

type entryDTO struct {
	ID           uuid.UUID            `json:"id"`
	Text         models.LocalizedText `json:"text"`
	ImageAssetID *uuid.UUID           `json:"image_asset_id"`
}

type questionDTO struct {
	ID            uuid.UUID            `json:"id"`
	QuizID        uuid.UUID            `json:"quiz_id"`
	Position      int16                `json:"position"`
	Type          string               `json:"type"`
	Text          models.LocalizedText `json:"text"`
	Passage       models.LocalizedText `json:"passage"`
	Explanation   models.LocalizedText `json:"explanation"`
	TimeLimitSec  int16                `json:"time_limit_sec"`
	Points        int                  `json:"points"`
	AnswerMode    *string              `json:"answer_mode"`
	AudioAssetID  *uuid.UUID           `json:"audio_asset_id"`
	ImageAssetID  *uuid.UUID           `json:"image_asset_id"`
	ImageLayout   string               `json:"image_layout"`
	TextSize      string               `json:"text_size"`
	Font          string               `json:"font"`
	ThemeID       *uuid.UUID           `json:"theme_id"`
	VideoID       *string              `json:"video_id"`
	VideoStartSec *int                 `json:"video_start_sec"`
	VideoEndSec   *int                 `json:"video_end_sec"`
	VideoAutoplay bool                 `json:"video_autoplay"`
	AudioStartSec *int                 `json:"audio_start_sec"`
	AudioEndSec   *int                 `json:"audio_end_sec"`
	AudioManual   bool                 `json:"audio_manual"`
	CorrectValue  *float64             `json:"correct_value,omitempty"`
	Options       []optionDTO          `json:"options"`
	// versus; girişler konum sırasıyladır.
	Entries        []entryDTO `json:"entries,omitempty"`
	ShuffleEntries bool       `json:"shuffle_entries"`
	LiveTally      bool       `json:"live_tally"`
	CreatedAt      time.Time  `json:"created_at"`
	UpdatedAt      time.Time  `json:"updated_at"`
}

func toQuestionDTO(v services.QuestionView) questionDTO {
	q := v.Question
	opts := make([]optionDTO, len(v.Options))
	for i, o := range v.Options {
		opts[i] = optionDTO{ID: o.ID, Position: o.Position, Text: o.Text, IsCorrect: o.IsCorrect,
			AudioAssetID: o.AudioAssetID, AudioStartSec: o.AudioStartSec, AudioEndSec: o.AudioEndSec}
	}
	var entries []entryDTO
	for _, e := range q.Entries {
		entries = append(entries, entryDTO{ID: e.ID, Text: e.Text, ImageAssetID: e.ImageAssetID})
	}
	return questionDTO{ID: q.ID, QuizID: q.QuizID, Position: q.Position, Type: q.Type, Text: q.Text, Passage: q.Passage,
		Explanation: q.Explanation, TimeLimitSec: q.TimeLimitSec, Points: q.Points, AnswerMode: q.AnswerMode,
		AudioAssetID: q.AudioAssetID, ImageAssetID: q.ImageAssetID, ImageLayout: q.ImageLayout, TextSize: q.TextSize, Font: q.Font, ThemeID: q.ThemeID,
		VideoID: q.VideoID, VideoStartSec: q.VideoStartSec, VideoEndSec: q.VideoEndSec, VideoAutoplay: q.VideoAutoplay,
		AudioStartSec: q.AudioStartSec, AudioEndSec: q.AudioEndSec, AudioManual: q.AudioManual, CorrectValue: q.CorrectValue, Options: opts,
		Entries: entries, ShuffleEntries: q.ShuffleEntries, LiveTally: q.LiveTally,
		CreatedAt: q.CreatedAt.UTC(), UpdatedAt: q.UpdatedAt.UTC()}
}

func toQuestionDTOs(vs []services.QuestionView) []questionDTO {
	out := make([]questionDTO, len(vs))
	for i, v := range vs {
		out[i] = toQuestionDTO(v)
	}
	return out
}

// gameDTO oyun kaydıdır (POST /quizzes/:id/games, POST /games/:id/finish).
type gameDTO struct {
	ID             uuid.UUID            `json:"id"`
	CompetitionID  *uuid.UUID           `json:"competition_id"`
	QuizID         *uuid.UUID           `json:"quiz_id"`
	JoinMode       string               `json:"join_mode"`
	Status         string               `json:"status"`
	PIN            *string              `json:"pin"`
	Title          models.LocalizedText `json:"title"`
	ContentLocales []string             `json:"content_locales"`
	DefaultLocale  string               `json:"default_locale"`
	AnswerMode     string               `json:"answer_mode"`
	PlayersEnabled bool                 `json:"players_enabled"`
	ThemeID        *uuid.UUID           `json:"theme_id"`
	StartedAt      time.Time            `json:"started_at"`
	FinishedAt     *time.Time           `json:"finished_at"`
}

func toGameDTO(g models.Game) gameDTO {
	return gameDTO{ID: g.ID, QuizID: g.QuizID, CompetitionID: g.CompetitionID, JoinMode: g.JoinMode, Status: g.Status, PIN: g.PIN, Title: g.Title,
		ContentLocales: []string(g.ContentLocales), DefaultLocale: g.DefaultLocale, AnswerMode: g.AnswerMode,
		PlayersEnabled: g.PlayersEnabled, ThemeID: g.ThemeID, StartedAt: g.StartedAt.UTC(), FinishedAt: utcPtr(g.FinishedAt)}
}

type gameStageDTO struct {
	ID            uuid.UUID            `json:"id"`
	Position      int                  `json:"position"`
	Title         models.LocalizedText `json:"title"`
	Status        string               `json:"status"`
	AdvanceCount  *int16               `json:"advance_count"`
	CarryPoints   bool                 `json:"carry_points"`
	QuestionCount int64                `json:"question_count"`
}

// gameDetailDTO GET /games/:id yanıtıdır.
type gameDetailDTO struct {
	ID            uuid.UUID            `json:"id"`
	CompetitionID *uuid.UUID           `json:"competition_id"`
	QuizID        *uuid.UUID           `json:"quiz_id"`
	JoinMode      string               `json:"join_mode"`
	Status        string               `json:"status"`
	PIN           *string              `json:"pin"`
	Title         models.LocalizedText `json:"title"`
	Stages        []gameStageDTO       `json:"stages"`
	TeamCount     int                  `json:"team_count"`
	StartedAt     time.Time            `json:"started_at"`
	FinishedAt    *time.Time           `json:"finished_at"`
	OpenSessionID *uuid.UUID           `json:"open_session_id"`
}

func toGameDetailDTO(o *services.Overview) gameDetailDTO {
	g := o.Game
	out := gameDetailDTO{ID: g.ID, QuizID: g.QuizID, CompetitionID: g.CompetitionID, JoinMode: g.JoinMode, Status: g.Status, PIN: g.PIN, Title: g.Title,
		Stages: make([]gameStageDTO, len(o.Stages)), TeamCount: len(o.Teams), StartedAt: g.StartedAt.UTC(),
		FinishedAt: utcPtr(g.FinishedAt), OpenSessionID: o.OpenSessionID}
	for i, st := range o.Stages {
		out.Stages[i] = gameStageDTO{ID: st.ID, Position: i, Title: st.Title, Status: st.Status, AdvanceCount: st.AdvanceCount,
			CarryPoints: st.CarryPoints, QuestionCount: st.QuestionCount}
	}
	return out
}

type gameWinnerDTO struct {
	Name models.LocalizedText `json:"name"`
}

type gameListItemDTO struct {
	ID            uuid.UUID            `json:"id"`
	QuizID        *uuid.UUID           `json:"quiz_id"`
	CompetitionID *uuid.UUID           `json:"competition_id"`
	Title         models.LocalizedText `json:"title"`
	JoinMode      string               `json:"join_mode"`
	Status        string               `json:"status"`
	StartedAt     time.Time            `json:"started_at"`
	FinishedAt    *time.Time           `json:"finished_at"`
	TeamCount     int                  `json:"team_count"`
	StageCount    int                  `json:"stage_count"`
	Winner        *gameWinnerDTO       `json:"winner"`
}

func toGameListDTO(rows []repository.GameListRow) []gameListItemDTO {
	out := make([]gameListItemDTO, len(rows))
	for i, r := range rows {
		out[i] = gameListItemDTO{ID: r.ID, QuizID: r.QuizID, CompetitionID: r.CompetitionID, Title: r.Title, JoinMode: r.JoinMode, Status: r.Status, StartedAt: r.StartedAt.UTC(),
			FinishedAt: utcPtr(r.FinishedAt), TeamCount: r.TeamCount, StageCount: r.StageCount}
		if len(r.WinnerName) > 0 {
			out[i].Winner = &gameWinnerDTO{Name: r.WinnerName}
		}
	}
	return out
}

type slideDTO struct {
	ID              uuid.UUID            `json:"id"`
	QuizID          uuid.UUID            `json:"quiz_id"`
	AfterQuestionID *uuid.UUID           `json:"after_question_id"`
	Position        int16                `json:"position"`
	Title           models.LocalizedText `json:"title"`
	ImageAssetID    *uuid.UUID           `json:"image_asset_id"`
	VideoID         *string              `json:"video_id"`
	VideoStartSec   *int                 `json:"video_start_sec"`
	VideoEndSec     *int                 `json:"video_end_sec"`
	VideoAutoplay   bool                 `json:"video_autoplay"`
	ThemeID         *uuid.UUID           `json:"theme_id"`
	CreatedAt       time.Time            `json:"created_at"`
	UpdatedAt       time.Time            `json:"updated_at"`
}

func toSlideDTO(v models.QuizSlide) slideDTO {
	title := v.Title
	if title == nil {
		title = models.LocalizedText{}
	}
	return slideDTO{ID: v.ID, QuizID: v.QuizID, AfterQuestionID: v.AfterQuestionID, Position: v.Position, Title: title,
		ImageAssetID: v.ImageAssetID, VideoID: v.VideoID, VideoStartSec: v.VideoStartSec, VideoEndSec: v.VideoEndSec,
		VideoAutoplay: v.VideoAutoplay, ThemeID: v.ThemeID, CreatedAt: v.CreatedAt.UTC(), UpdatedAt: v.UpdatedAt.UTC()}
}
