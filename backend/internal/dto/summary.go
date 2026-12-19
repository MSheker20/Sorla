package dto

import (
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
)

// Bu dosya oyun özetinin yönetici ve host görünümüdür (PC §8.12): ham çok dilli metin ve bütün
// grupların bulguları. Play ve display bu tipleri KULLANMAZ (PC §5.1).

// WrongPick en çok seçilen yanlış şıktır.
type WrongPick struct {
	Option string `json:"option"`
	Count  int    `json:"count"`
}

// QuestionFinding soru bulgusudur.
type QuestionFinding struct {
	StageID        uuid.UUID            `json:"stage_id"`
	StagePosition  int16                `json:"stage_position"`
	Ordinal        int                  `json:"ordinal"`
	Text           models.LocalizedText `json:"text"`
	CorrectLetters string               `json:"correct_letters"`
	CorrectValue   *float64             `json:"correct_value"`
	Correct        int                  `json:"correct"`
	Teams          int                  `json:"teams"`
	AvgMS          *int                 `json:"avg_ms"`
	TopWrong       *WrongPick           `json:"top_wrong"`
}

// TeamFinding grup bulgusudur.
type TeamFinding struct {
	TeamID        uuid.UUID            `json:"team_id"`
	Name          models.LocalizedText `json:"name"`
	Color         string               `json:"color"`
	Shape         string               `json:"shape"`
	Fill          string               `json:"fill"`
	Rank          *int                 `json:"rank"`
	Total         int                  `json:"total"`
	Correct       int                  `json:"correct"`
	Questions     int                  `json:"questions"`
	AvgMS         *int                 `json:"avg_ms"`
	LongestStreak int                  `json:"longest_streak"`
	KnewHardest   bool                 `json:"knew_hardest"`
	Status        string               `json:"status"`
}

// FastestTeam en hızlı gruptur.
type FastestTeam struct {
	TeamID uuid.UUID `json:"team_id"`
	AvgMS  int       `json:"avg_ms"`
}

// LongestStreak en uzun seri ve ona ulaşan gruplardır.
type LongestStreak struct {
	TeamIDs []uuid.UUID `json:"team_ids"`
	Length  int         `json:"length"`
}

// GameSummary bitmiş oyunun özetidir. Views display'de gösterilebilecek bulgulardır (gösterim sırasıyla).
type GameSummary struct {
	TeamCount int              `json:"team_count"`
	Correct   int              `json:"correct"`
	Possible  int              `json:"possible"`
	Hardest   *QuestionFinding `json:"hardest"`
	Easiest   *QuestionFinding `json:"easiest"`
	Fastest   *FastestTeam     `json:"fastest"`
	Streak    *LongestStreak   `json:"streak"`
	Views     []string         `json:"views"`
	Teams     []TeamFinding    `json:"teams"`
	// VersusWinners tamamlanmış "O mu bu mu" oylamaları; yoksa boş dizi.
	VersusWinners []VersusWinner `json:"versus_winners"`
}

// VersusWinner bir oylamanın kazananıdır.
type VersusWinner struct {
	StageID       uuid.UUID            `json:"stage_id"`
	StagePosition int16                `json:"stage_position"`
	Ordinal       int                  `json:"ordinal"`
	Text          models.LocalizedText `json:"text"`
	Winner        models.LocalizedText `json:"winner"`
}

func newQuestionFinding(q *services.QuestionFinding) *QuestionFinding {
	if q == nil {
		return nil
	}
	return &QuestionFinding{StageID: q.StageID, StagePosition: q.StagePosition, Ordinal: q.Ordinal, Text: q.Text,
		CorrectLetters: q.CorrectLetters, CorrectValue: q.CorrectValue, Correct: q.Correct, Teams: q.Teams, AvgMS: q.AvgMS,
		TopWrong: (*WrongPick)(q.TopWrong)}
}

// NewGameSummary özeti DTO'ya çevirir; özet yoksa nil.
func NewGameSummary(sum *services.GameSummary) *GameSummary {
	if sum == nil {
		return nil
	}
	teams := make([]TeamFinding, len(sum.Teams))
	for i, t := range sum.Teams {
		teams[i] = TeamFinding{TeamID: t.TeamID, Name: t.Name, Color: t.Mark.Color, Shape: t.Mark.Shape, Fill: t.Mark.Fill, Rank: t.Rank, Total: t.Total, Correct: t.Correct, Questions: t.Questions,
			AvgMS: t.AvgMS, LongestStreak: t.LongestStreak, KnewHardest: t.KnewHardest, Status: t.Status}
	}
	winners := make([]VersusWinner, len(sum.VersusWinners))
	for i, w := range sum.VersusWinners {
		winners[i] = VersusWinner(w)
	}
	return &GameSummary{TeamCount: sum.TeamCount, Correct: sum.Correct, Possible: sum.Possible,
		Hardest: newQuestionFinding(sum.Hardest), Easiest: newQuestionFinding(sum.Easiest),
		Fastest: (*FastestTeam)(sum.Fastest), Streak: (*LongestStreak)(sum.Streak), Views: sum.Views(), Teams: teams, VersusWinners: winners}
}
