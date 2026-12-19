package services

import (
	"context"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya oyun sonu özetidir (PC §8.12): soru ve grup bulguları her istekte cevaplardan ve puan
// olaylarından hesaplanır, saklanmaz. Soru istatistiği Excel'deki soru analiziyle ortaktır.

// answerStats bir cevap kümesinin sayımıdır.
type answerStats struct {
	Answered, Correct int
	Timed, totalMS    int // süresi bilinen (telefondan gelen) cevaplar
	Picks, wrongPicks [importMaxOptions]int
}

func (s *answerStats) add(a repository.AnswerExportRow) {
	s.Answered++
	if a.Correct {
		s.Correct++
	}
	if a.ResponseMS != nil {
		s.Timed++
		s.totalMS += *a.ResponseMS
	}
	if a.OptionPos != nil && *a.OptionPos >= 0 && *a.OptionPos < len(s.Picks) {
		s.Picks[*a.OptionPos]++
		if !a.Correct {
			s.wrongPicks[*a.OptionPos]++
		}
	}
}

// AvgMS ortalama cevap süresidir; süresi bilinen cevap yoksa nil.
func (s *answerStats) AvgMS() *int {
	if s.Timed == 0 {
		return nil
	}
	avg := s.totalMS / s.Timed
	return &avg
}

// topWrong en çok seçilen yanlış şıktır (eşitlikte harfi önce gelen); yoksa nil.
func (s *answerStats) topWrong() *WrongPick {
	var out *WrongPick
	for i, n := range s.wrongPicks {
		if n > 0 && (out == nil || n > out.Count) {
			out = &WrongPick{Option: optionLabel(&i), Count: n}
		}
	}
	return out
}

// WrongPick yanlış bir şık ve onu seçen grup sayısıdır.
type WrongPick struct {
	Option string
	Count  int
}

// QuestionFinding bir sorunun özet bulgusudur. Teams soruda cevap hakkı olan grup sayısıdır.
type QuestionFinding struct {
	QuestionID     uuid.UUID
	StageID        uuid.UUID
	StagePosition  int16
	Ordinal        int
	Text           models.LocalizedText
	CorrectLetters string
	CorrectValue   *float64
	Correct, Teams int
	AvgMS          *int
	TopWrong       *WrongPick
	Picks          [importMaxOptions]int // şık konumu → seçen grup
}

// harderThan PC §8.12 zorluk sırasıdır: doğru oranı düşük, sonra ort. süresi uzun, sonra geç sorulan
// (q, o'dan sonra sorulmuş olmalıdır).
func (q *QuestionFinding) harderThan(o *QuestionFinding) bool {
	if a, b := q.Correct*o.Teams, o.Correct*q.Teams; a != b {
		return a < b
	}
	ms := func(f *QuestionFinding) int {
		if f.AvgMS == nil {
			return 0
		}
		return *f.AvgMS
	}
	return ms(q) >= ms(o)
}

// TeamFinding bir grubun bütün etaplardaki bulgularıdır. Total, oynadığı son etabın puanıdır
// (taşınan puan dahil); Rank oyunun genel sırasıdır, çekilmiş grupta nil'dir.
type TeamFinding struct {
	TeamID        uuid.UUID
	Name          models.LocalizedText
	Mark          TeamMark
	Rank          *int
	Total         int
	Correct       int
	Questions     int // cevap hakkı olan açılmış soru
	AvgMS         *int
	LongestStreak int
	KnewHardest   bool
	Status        string
}

// FastestTeam doğru cevaplarının ortalama süresi en kısa gruptur.
type FastestTeam struct {
	TeamID uuid.UUID
	AvgMS  int
}

// LongestStreak en uzun doğru serisi ve ona ulaşan gruplardır.
type LongestStreak struct {
	TeamIDs []uuid.UUID
	Length  int
}

// VersusWinner tamamlanmış bir "O mu bu mu" oylamasının kazananıdır.
type VersusWinner struct {
	StageID       uuid.UUID
	StagePosition int16
	Ordinal       int
	Text, Winner  models.LocalizedText
}

// GameSummary bitmiş oyunun özetidir.
type GameSummary struct {
	TeamCount         int // sıralamadaki (çekilmemiş) grup
	Correct, Possible int // açılmış sorularda doğru cevap / cevap hakkı
	Hardest, Easiest  *QuestionFinding
	Fastest           *FastestTeam
	Streak            *LongestStreak
	Teams             []TeamFinding
	VersusWinners     []VersusWinner
}

// GameSummary oyunun özetini hesaplar; son etap bitmediyse nil döner.
func (s *Studio) GameSummary(ctx context.Context, gameID uuid.UUID) (*GameSummary, error) {
	return gameSummary(s.store.Repo(ctx), gameID)
}

func gameSummary(r *repository.Repo, gameID uuid.UUID) (*GameSummary, error) {
	res, err := gameResults(r, gameID)
	if err != nil {
		return nil, err
	}
	if n := len(res.Stages); n == 0 || res.Stages[n-1].Status != models.StageCompleted {
		return nil, nil
	}
	stages, err := loadStageExports(r, res, res.Game.DefaultLocale)
	if err != nil {
		return nil, err
	}
	return summarize(stages), nil
}

// hadTurn grubun soruda cevap hakkı olup olmadığıdır: soru kapanırken etapta olan grup. Kapanıştan
// sonra katılan grup yalnız host onun adına cevap girdiyse sayılır.
func (row ResultRow) hadTurn(closed time.Time, answered bool) bool {
	if row.WithdrawnAt != nil && !row.WithdrawnAt.After(closed) {
		return false
	}
	return answered || !row.JoinedAt.After(closed)
}

type teamTally struct {
	TeamFinding
	all, right answerStats // bütün cevaplar / yalnız doğrular
	streak     int
	knew       map[*QuestionFinding]bool
}

// summarize saf hesaptır. Yalnız açılmış normal sorular sayılır: iptal edilmiş, atlanmış ve eşitlik
// turu soruları girmez (iptal edilmiş cevap ve oturumlar sorguda elenir).
func summarize(stages []stageExport) *GameSummary {
	out := &GameSummary{}
	tallies := map[uuid.UUID]*teamTally{}
	var all answerStats
	for _, st := range stages {
		for _, row := range st.Ranking {
			if tallies[row.TeamID] == nil {
				tallies[row.TeamID] = &teamTally{knew: map[*QuestionFinding]bool{}}
			}
		}
		for _, m := range st.versus {
			if m.Champion {
				out.VersusWinners = append(out.VersusWinners, VersusWinner{StageID: st.StageID, StagePosition: st.Position, Ordinal: m.Ordinal, Text: m.Question, Winner: m.Winner})
			}
		}
		for _, q := range st.questions {
			if q.Status != models.SQRevealed || q.Tiebreak {
				continue
			}
			f := &QuestionFinding{QuestionID: q.QuestionID, StageID: st.StageID, StagePosition: st.Position, Ordinal: q.Ordinal, Text: q.Text,
				CorrectLetters: q.CorrectLetters, CorrectValue: q.CorrectValue}
			var qs answerStats
			for _, row := range st.Ranking {
				a, answered := st.answers[row.TeamID][q.Ordinal]
				if !row.hadTurn(q.ClosedAt, answered) {
					continue
				}
				t := tallies[row.TeamID]
				f.Teams++
				t.Questions++
				if answered {
					qs.add(a)
					all.add(a)
					t.all.add(a)
				}
				if !answered || !a.Correct {
					t.streak = 0
					continue
				}
				t.right.add(a)
				t.knew[f] = true
				t.streak++
				t.LongestStreak = max(t.LongestStreak, t.streak)
			}
			if f.Teams == 0 {
				continue
			}
			f.Correct, f.AvgMS, f.TopWrong, f.Picks = qs.Correct, qs.AvgMS(), qs.topWrong(), qs.Picks
			out.Possible += f.Teams
			if out.Hardest == nil || f.harderThan(out.Hardest) {
				out.Hardest = f
			}
			if out.Easiest == nil || !f.harderThan(out.Easiest) {
				out.Easiest = f
			}
		}
	}
	out.Correct = all.Correct

	// Genel sıra: daha ileri etaba kalan grup öndedir; aynı etapta kalanlar o etabın sırasıyla dizilir.
	seen := map[uuid.UUID]bool{}
	for i := len(stages) - 1; i >= 0; i-- {
		offset, place, prev := out.TeamCount, 0, 0
		for _, row := range stages[i].Ranking {
			if seen[row.TeamID] {
				continue
			}
			seen[row.TeamID] = true
			t := tallies[row.TeamID]
			t.TeamID, t.Name, t.Mark, t.Total, t.Status = row.TeamID, row.Name, row.Mark, row.Total, row.Status
			t.Correct, t.AvgMS, t.KnewHardest = t.all.Correct, t.all.AvgMS(), t.knew[out.Hardest]
			if row.Rank != nil {
				out.TeamCount++
				if *row.Rank != prev {
					place, prev = out.TeamCount-offset, *row.Rank
				}
				rank := offset + place
				t.Rank = &rank
				out.award(t)
			}
			out.Teams = append(out.Teams, t.TeamFinding)
		}
	}
	// Cevapların yarısından azı telefondan geldiyse süre karşılaştırması yanıltır.
	if all.Timed*2 < all.Answered {
		out.Fastest = nil
	}
	return out
}

// award sıralamadaki grubu en hızlı grup ve en uzun seri için değerlendirir.
func (g *GameSummary) award(t *teamTally) {
	if ms := t.right.AvgMS(); ms != nil && (g.Fastest == nil || *ms < g.Fastest.AvgMS) {
		g.Fastest = &FastestTeam{TeamID: t.TeamID, AvgMS: *ms}
	}
	switch {
	case t.LongestStreak == 0:
	case g.Streak == nil || t.LongestStreak > g.Streak.Length:
		g.Streak = &LongestStreak{TeamIDs: []uuid.UUID{t.TeamID}, Length: t.LongestStreak}
	case t.LongestStreak == g.Streak.Length:
		g.Streak.TeamIDs = append(g.Streak.TeamIDs, t.TeamID)
	}
}
