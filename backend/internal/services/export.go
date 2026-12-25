package services

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya admin dışa aktarma servisidir (PC §8.12, §10.4). Dışa aktarma admin yüzeyidir: doğru
// şık ve açıklama görünür; play/display/host DTO'larıyla ilgisi yoktur.
// Sonuç dosyası results_xlsx.go'da, quiz yedeği backup.go'dadır. Zamanlar Europe/Istanbul,
// `YYYY-MM-DD HH:MM:SS`.

// istanbul sabit dışa aktarma saat dilimidir (S18). tzdata yoksa Türkiye'nin kalıcı UTC+3 ofsetine düşülür.
var istanbul = func() *time.Location {
	if l, err := time.LoadLocation("Europe/Istanbul"); err == nil {
		return l
	}
	return time.FixedZone("Europe/Istanbul", 3*3600)
}()

func fmtTime(t time.Time) string { return t.In(istanbul).Format("2006-01-02 15:04:05") }

// ---- sonuçlar

// ResultRow bir grubun bir etaptaki sonuç satırıdır. Rank çekilmiş (withdrawn) grupta nil'dir.
type ResultRow struct {
	TeamID       uuid.UUID
	Name         models.LocalizedText
	Mark         TeamMark
	Total        int
	CorrectCount int
	Tiebreak     int // eşitlik turu puanı (PC §6.6)
	Rank         *int
	Status       string
	JoinedAt     time.Time
	WithdrawnAt  *time.Time
}

// TeamMark grubun pulu: renk, şekil ve dolgu (sonuç kartı).
type TeamMark struct {
	Color, Shape, Fill string
}

// StageResultExport bir etabın sonuçlarıdır; oturumu olmayan etapta Ranking boştur.
type StageResultExport struct {
	StageID       uuid.UUID
	Position      int16
	Title         models.LocalizedText
	Status        string
	Ranking       []ResultRow
	TieResolution json.RawMessage
}

// GameResults oyunun etap bazlı sonuçlarıdır.
type GameResults struct {
	Game   *models.Game
	Stages []StageResultExport
}

// GameResults oyunun etap sonuçlarını hesaplar. Her etap için kesinleşmiş ya da açık en son oturum
// kullanılır (puanlar her seferinde olaylardan hesaplanır, S07).
func (s *Studio) GameResults(ctx context.Context, gameID uuid.UUID) (*GameResults, error) {
	return gameResults(s.store.Repo(ctx), gameID)
}

func gameResults(r *repository.Repo, gameID uuid.UUID) (*GameResults, error) {
	c, err := r.FindGame(gameID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	stages, err := r.ListStages(gameID)
	if err != nil {
		return nil, fmt.Errorf("list stages: %w", err)
	}
	teams, err := r.ListGameTeams(gameID)
	if err != nil {
		return nil, fmt.Errorf("list teams: %w", err)
	}
	byID := make(map[uuid.UUID]models.GameTeam, len(teams))
	for _, t := range teams {
		byID[t.ID] = t
	}
	mark := func(id uuid.UUID) TeamMark {
		return TeamMark{Color: byID[id].Color, Shape: byID[id].Shape, Fill: byID[id].Fill}
	}
	out := &GameResults{Game: c, Stages: make([]StageResultExport, 0, len(stages))}
	for _, st := range stages {
		row := StageResultExport{StageID: st.ID, Position: st.Position, Title: st.Title, Status: st.Status, Ranking: []ResultRow{}}
		sess, err := r.LatestSessionOfStage(st.ID)
		if err != nil {
			if mapRepoErr(err) == ErrNotFound {
				out.Stages = append(out.Stages, row)
				continue
			}
			return nil, err
		}
		if len(sess.TieResolution) > 0 {
			row.TieResolution = json.RawMessage(sess.TieResolution)
		}
		sts, err := r.ListStageTeams(st.ID)
		if err != nil {
			return nil, err
		}
		totals, err := r.StageTotals(st.ID, sess.ID)
		if err != nil {
			return nil, err
		}
		correct, err := r.CorrectCounts(sess.ID)
		if err != nil {
			return nil, err
		}
		tiebreak, err := r.TiebreakTotals(sess.ID)
		if err != nil {
			return nil, err
		}
		var in []RankInput
		var withdrawn []models.StageTeam
		joined := make(map[uuid.UUID]time.Time, len(sts))
		for _, t := range sts {
			joined[t.TeamID] = t.CreatedAt
			if t.Status == models.StageTeamWithdrawn {
				withdrawn = append(withdrawn, t)
				continue
			}
			in = append(in, RankInput{TeamID: t.TeamID, StageTeamID: t.ID, Position: t.Position, Total: totals[t.TeamID], Correct: correct[t.TeamID], Tiebreak: tiebreak[t.TeamID]})
		}
		res := Rank(in, nil)
		if err := applyWinner(&res, &st, sess); err != nil {
			return nil, err
		}
		for _, rr := range res.Ranking {
			rank := rr.Rank
			row.Ranking = append(row.Ranking, ResultRow{TeamID: rr.TeamID, Name: byID[rr.TeamID].Name, Mark: mark(rr.TeamID), Total: rr.Total,
				CorrectCount: rr.Correct, Tiebreak: rr.Tiebreak, Rank: &rank, Status: models.StageTeamActive, JoinedAt: joined[rr.TeamID]})
		}
		for _, w := range withdrawn {
			row.Ranking = append(row.Ranking, ResultRow{TeamID: w.TeamID, Name: byID[w.TeamID].Name, Mark: mark(w.TeamID), Total: totals[w.TeamID],
				CorrectCount: correct[w.TeamID], Tiebreak: tiebreak[w.TeamID], Status: w.Status, JoinedAt: w.CreatedAt, WithdrawnAt: w.WithdrawnAt})
		}
		out.Stages = append(out.Stages, row)
	}
	return out, nil
}
