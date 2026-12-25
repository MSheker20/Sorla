package services

import (
	"fmt"
	"sync"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya özetin canlı ekranlardaki halidir (PC §4.3 set_final_view, §5.1): host görünümü seçer,
// display yalnız ekrandaki bulguyu, play yalnız kendi grubunu alır.

// minStreak ekranda gösterilmeye değer en kısa seridir.
const minStreak = 2

// maxCachedSummaries önbellekteki en çok oyundur; dolunca boşaltılır.
const maxCachedSummaries = 64

// Views display'de gösterilebilecek bulgulardır, gösterim sırasıyla.
func (g *GameSummary) Views() []string {
	out := []string{}
	if g.Hardest != nil && g.Hardest.Correct < g.Hardest.Teams {
		out = append(out, models.FinalHardest)
	}
	if g.Fastest != nil {
		out = append(out, models.FinalFastest)
	}
	if g.Streak != nil && g.Streak.Length >= minStreak {
		out = append(out, models.FinalStreak)
	}
	return out
}

// PublicPick en zor sorunun bir şıkkı ve onu seçen grup sayısı.
type PublicPick struct {
	Position int16        `json:"position"`
	Text     ResolvedText `json:"text"`
	Count    int          `json:"count"`
	Correct  bool         `json:"correct"`
}

// PublicFinding display'de o an ekranda olan bulgudur. Question yalnız hardest'ta; Teams, AvgMS ve
// Length fastest/streak'te dolar.
type PublicFinding struct {
	Question *PublicFindingQuestion `json:"question,omitempty"`
	Teams    []TeamInfo             `json:"teams,omitempty"`
	AvgMS    *int                   `json:"avg_ms,omitempty"`
	Length   int                    `json:"length,omitempty"`
}

// PublicFindingQuestion en zor soru; açılmış bir soru olduğundan doğru cevabı taşır.
type PublicFindingQuestion struct {
	Text           ResolvedText `json:"text"`
	Options        []PublicPick `json:"options"`
	CorrectValue   *float64     `json:"correct_value,omitempty"`
	Correct, Teams int
	TopWrong       *WrongPick `json:"top_wrong,omitempty"`
}

// OwnSummary play: isteyen grubun kendi bulguları. Soru metni taşımaz (PC §5.1, K3).
type OwnSummary struct {
	TeamFinding
	TeamCount      int
	FinishedAt     *time.Time // oyunun bitişi (sonuç kartındaki tarih)
	HardestOrdinal int        // en zor sorunun etaptaki sırası
	HardestCorrect int        // onu bilen grup sayısı
}

// summaryCache biten oyunların özetini oturumun rev'iyle tutar: host görünümü her değiştirdiğinde
// bütün istemciler durumu yeniden çeker, hesap bir kez yapılır.
type summaryCache struct {
	mu      sync.Mutex
	entries map[uuid.UUID]cachedSummary
}

type cachedSummary struct {
	rev int64
	sum *GameSummary
}

// finalSummary bitmiş oturumun oyun özetidir; son etap değilse nil.
func (g *Game) finalSummary(r *repository.Repo, s *models.GameSession) (*GameSummary, error) {
	g.summaries.mu.Lock()
	defer g.summaries.mu.Unlock()
	if c, ok := g.summaries.entries[s.ID]; ok && c.rev == s.Rev {
		return c.sum, nil
	}
	sum, err := gameSummary(r, s.GameID)
	if err != nil {
		return nil, err
	}
	if g.summaries.entries == nil || len(g.summaries.entries) >= maxCachedSummaries {
		g.summaries.entries = map[uuid.UUID]cachedSummary{}
	}
	g.summaries.entries[s.ID] = cachedSummary{rev: s.Rev, sum: sum}
	return sum, nil
}

// runSetFinalView oyun bitince display'i büyük final adımlarında ilerletir, sonra podyum ile özet
// bulguları arasında değiştirir; oyunun durumu değişmez. Sırası gelmeyen adım ve oyunda olmayan bulgu reddedilir.
func runSetFinalView(t *txn) error {
	sum, err := gameSummary(t.r, t.s.GameID)
	if err != nil {
		return err
	}
	if sum == nil {
		return ErrInvalidTransition // ara etap: oyun bitmedi
	}
	view := t.req.View
	if inCeremony(t.s.FinalView) { // yalnız ileri: sıradaki adım ya da podyum
		stage, err := t.r.FindStage(t.s.StageID)
		if err != nil {
			return err
		}
		res, err := computeResults(t.r, t.s, stage)
		if err != nil {
			return err
		}
		next, err := nextFinalView(t.r, t.s, res.Ranking)
		if err != nil {
			return err
		}
		if view != next && view != models.FinalPodium {
			return ErrValidation
		}
	} else if view != models.FinalPodium && !contains(sum.Views(), view) {
		return ErrValidation
	}
	t.s.FinalView = view
	return t.record(ActionSetFinalView, t.s.Status, map[string]any{"view": view}, true)
}

// publicFinding display için seçili bulguyu doldurur; podyumda nil.
func publicFinding(r *repository.Repo, sum *GameSummary, view, locale, def string) (*PublicFinding, error) {
	var ids []uuid.UUID
	out := &PublicFinding{}
	switch view {
	case models.FinalHardest:
		q := sum.Hardest
		opts, err := r.ListGameOptions(q.QuestionID)
		if err != nil {
			return nil, err
		}
		fq := &PublicFindingQuestion{Text: resolve(q.Text, locale, def), Options: []PublicPick{}, CorrectValue: q.CorrectValue,
			Correct: q.Correct, Teams: q.Teams, TopWrong: q.TopWrong}
		for _, o := range opts {
			p := PublicPick{Position: o.Position, Text: resolve(o.Text, locale, def), Correct: o.IsCorrect}
			if int(o.Position) < len(q.Picks) {
				p.Count = q.Picks[o.Position]
			}
			fq.Options = append(fq.Options, p)
		}
		out.Question = fq
		return out, nil
	case models.FinalFastest:
		ids, out.AvgMS = []uuid.UUID{sum.Fastest.TeamID}, &sum.Fastest.AvgMS
	case models.FinalStreak:
		ids, out.Length = sum.Streak.TeamIDs, sum.Streak.Length
	default:
		return nil, nil
	}
	// Grup önceki etapta elenmiş olabilir; kimliği etap listesinden değil buradan gelir.
	teams, err := r.ListTeamsByIDs(ids)
	if err != nil {
		return nil, fmt.Errorf("finding teams: %w", err)
	}
	byID := make(map[uuid.UUID]models.GameTeam, len(teams))
	for _, t := range teams {
		byID[t.ID] = t
	}
	for _, id := range ids {
		if t, ok := byID[id]; ok {
			out.Teams = append(out.Teams, TeamInfo{ID: t.ID, Name: t.Name, Color: t.Color, Shape: t.Shape, Fill: t.Fill})
		}
	}
	return out, nil
}

// fillFinal bitmiş oyunda (son etap) özetin istemciye düşen payını görünüme yazar.
func (g *Game) fillFinal(r *repository.Repo, s *models.GameSession, ranking []RankRow, v *PublicView, req PublicViewRequest, gm *models.Game) (err error) {
	if inCeremony(s.FinalView) && req.Audience == AudienceDisplay {
		v.FinalView = s.FinalView
		if s.FinalView == models.FinalRace {
			v.Race, err = publicRace(r, s, ranking)
		}
		return err
	}
	if v.ScoresClosed {
		return nil // birinci açılana dek telefona hiçbir bulgu gitmez
	}
	sum, err := g.finalSummary(r, s)
	if err != nil || sum == nil {
		return err
	}
	if req.Audience == AudienceDisplay {
		v.FinalView = models.FinalPodium
		// Puan düzeltmesi bulguyu kaldırmış olabilir: o zaman podyum.
		if contains(sum.Views(), s.FinalView) {
			v.FinalView = s.FinalView
			if v.Finding, err = publicFinding(r, sum, s.FinalView, v.Locale, gm.DefaultLocale); err != nil {
				return err
			}
		}
		v.Champion, err = r.VoteOnlyChampion(s.GameID)
		return err
	}
	for _, t := range sum.Teams {
		if t.TeamID == req.TeamID {
			v.Won = gm.GrandFinal && t.Rank != nil && *t.Rank == 1 && t.Questions > 0
			v.OwnSummary = &OwnSummary{TeamFinding: t, TeamCount: sum.TeamCount, FinishedAt: s.EndedAt}
			// Herkesin bildiği soru "en zor" diye övülmez.
			v.OwnSummary.KnewHardest = t.KnewHardest && contains(sum.Views(), models.FinalHardest)
			if sum.Hardest != nil {
				v.OwnSummary.HardestOrdinal, v.OwnSummary.HardestCorrect = sum.Hardest.Ordinal, sum.Hardest.Correct
			}
		}
	}
	return nil
}
