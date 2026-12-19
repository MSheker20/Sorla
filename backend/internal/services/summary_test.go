package services

import (
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// Oyun özeti (PC §8.12).

// summaryEnv gruplarını sahte saatin başından önce katılmış sayar.
func summaryEnv(t *testing.T, o envOpts) *env {
	e := newEnv(t, o)
	require.NoError(t, e.db.Exec(`UPDATE stage_teams SET created_at = ? WHERE stage_id = ?`, t0.Add(-time.Hour), e.stages[0].ID).Error)
	return e
}

func (e *env) summary() *GameSummary {
	e.t.Helper()
	sum, err := NewStudio(StudioOptions{Store: testStore, Clock: e.clock}).GameSummary(e.ctx, e.game.ID)
	require.NoError(e.t, err)
	return sum
}

func (e *env) finish() *GameSummary {
	e.t.Helper()
	e.must(ActionEndStage)
	require.Nil(e.t, e.summary(), "son etap bitmeden özet yok")
	e.must(ActionFinalize)
	sum := e.summary()
	require.NotNil(e.t, sum)
	return sum
}

func (e *env) finding(sum *GameSummary, team int) TeamFinding {
	e.t.Helper()
	for _, f := range sum.Teams {
		if f.TeamID == e.teams[team].ID {
			return f
		}
	}
	e.t.Fatalf("grup %d özette yok", team)
	return TeamFinding{}
}

// playTimed soruyu açar ve grupların cevaplarını sırayla, birer saniye arayla verir.
func playTimed(t *testing.T, e *env, choices ...[2]int) {
	t.Helper()
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	for _, c := range choices {
		e.clock.Advance(time.Second)
		_, err := e.answer(c[0], c[1])
		require.NoError(t, err)
	}
	e.must(ActionReveal)
	e.clock.Advance(time.Second)
}

func TestSummaryFindings(t *testing.T) {
	e := summaryEnv(t, envOpts{questions: 4})
	e.open(0)
	playTimed(t, e, [2]int{0, 0}, [2]int{1, 0}, [2]int{2, 0}) // herkes bildi
	playTimed(t, e, [2]int{1, 0}, [2]int{0, 2}, [2]int{2, 2}) // 1/3, C yanılttı
	playTimed(t, e, [2]int{0, 0}, [2]int{1, 1})               // 1/3, grup 2 cevapsız; ort. süre kısa
	playTimed(t, e, [2]int{0, 0}, [2]int{1, 0}, [2]int{2, 1})
	sum := e.finish()

	require.Equal(t, 3, sum.TeamCount)
	require.Equal(t, 7, sum.Correct)
	require.Equal(t, 12, sum.Possible)
	require.Equal(t, 2, sum.Hardest.Ordinal, "oran eşit: ort. süresi uzun olan")
	require.Equal(t, 1, sum.Hardest.Correct)
	require.Equal(t, 3, sum.Hardest.Teams)
	require.Equal(t, 2000, *sum.Hardest.AvgMS)
	require.Equal(t, &WrongPick{Option: "C", Count: 2}, sum.Hardest.TopWrong)
	require.Equal(t, 1, sum.Easiest.Ordinal)
	require.Nil(t, sum.Easiest.TopWrong)
	// Doğru cevap ort.: grup0 (1+1+1)/3, grup1 (2+1+2)/3, grup2 3 sn.
	require.Equal(t, &FastestTeam{TeamID: e.teams[0].ID, AvgMS: 1000}, sum.Fastest)
	require.Equal(t, 2, sum.Streak.Length)
	require.ElementsMatch(t, []uuid.UUID{e.teams[0].ID, e.teams[1].ID}, sum.Streak.TeamIDs)

	g1 := e.finding(sum, 1)
	require.True(t, g1.KnewHardest)
	require.False(t, e.finding(sum, 0).KnewHardest)
	require.Equal(t, 3, g1.Correct)
	require.Equal(t, 4, g1.Questions)
	require.Equal(t, 1, *g1.Rank)
	require.Equal(t, 1, *e.finding(sum, 0).Rank, "eşit gruplar aynı sırada")
	require.Equal(t, 3, *e.finding(sum, 2).Rank)
}

func TestSummaryTieLaterQuestionIsHarder(t *testing.T) {
	e := summaryEnv(t, envOpts{})
	e.open(0)
	for range 3 {
		playTimed(t, e, [2]int{0, 0}, [2]int{1, 1})
	}
	sum := e.finish()
	require.Equal(t, 3, sum.Hardest.Ordinal)
	require.Equal(t, 1, sum.Easiest.Ordinal)
}

func TestSummaryExcludesVoidedAnswersQuestionsAndAbortedSession(t *testing.T) {
	e := summaryEnv(t, envOpts{})
	e.open(0)
	playTimed(t, e, [2]int{0, 1}, [2]int{1, 1}, [2]int{2, 1})
	e.must(ActionAbort)
	e.clock.Advance(time.Minute)

	e.open(0)
	playTimed(t, e, [2]int{0, 1}, [2]int{1, 1}, [2]int{2, 1})
	void := e.currentSQ().ID
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	_, err := e.answer(0, 1)
	require.NoError(t, err)
	// Yanlış cevap geçersiz kılınıp doğrusuyla değiştirilir.
	_, err = e.g.OverrideAnswer(e.ctx, OverrideAnswerRequest{SessionID: e.sid, TeamID: e.teams[0].ID, SQID: e.currentSQ().ID,
		OptionID: e.opts[e.currentSQ().GameQuestionID][0].ID, Reason: "düzeltme", RequestID: uuid.New(), HostSessionID: e.host})
	require.NoError(t, err)
	e.must(ActionReveal)
	e.must(ActionVoidQuestion, func(r *ActionRequest) { r.SQID = &void })
	sum := e.finish()

	require.Equal(t, 1, sum.Correct)
	require.Equal(t, 3, sum.Possible)
	require.Equal(t, 2, sum.Hardest.Ordinal)
	require.Equal(t, 2, sum.Easiest.Ordinal)
	require.Nil(t, sum.Hardest.TopWrong)
	require.Nil(t, sum.Fastest, "geçerli tek cevap host'un; süre yok")
	require.Nil(t, e.finding(sum, 0).AvgMS)
	require.Equal(t, 1, e.finding(sum, 0).LongestStreak)
}

func TestSummaryFastestNeedsHalfFromPhones(t *testing.T) {
	for _, tc := range []struct {
		phones int
		shown  bool
	}{{1, false}, {2, true}} {
		e := summaryEnv(t, envOpts{teams: 4})
		e.open(0)
		e.must(ActionShowQuestion)
		e.must(ActionStartTimer)
		e.clock.Advance(time.Second)
		sq := e.currentSQ()
		for i := range e.teams {
			var err error
			if i < tc.phones {
				_, err = e.answer(i, 0)
			} else {
				_, err = e.g.SubmitHostAnswer(e.ctx, HostAnswerRequest{SessionID: e.sid, TeamID: e.teams[i].ID, SQID: sq.ID,
					OptionID: e.opts[sq.GameQuestionID][0].ID, RequestID: uuid.New(), HostSessionID: e.host})
			}
			require.NoError(t, err)
		}
		e.must(ActionReveal)
		require.Equal(t, tc.shown, e.finish().Fastest != nil, "%d/4 telefondan", tc.phones)
	}
}

func TestSummaryWithdrawnAndLateTeams(t *testing.T) {
	e := summaryEnv(t, envOpts{})
	e.open(0)
	playTimed(t, e, [2]int{0, 0}, [2]int{1, 1})
	_, err := NewStudio(StudioOptions{Store: testStore, Clock: e.clock}).WithdrawTeam(e.ctx, e.game.ID, e.stages[0].ID, e.teams[0].ID, "çekildi")
	require.NoError(t, err)
	// Grup 2 ilk sorudan sonra katılmış.
	require.NoError(t, e.db.Exec(`UPDATE stage_teams SET created_at = ? WHERE team_id = ?`, e.clock.Now(), e.teams[2].ID).Error)
	e.clock.Advance(time.Second)
	playTimed(t, e, [2]int{1, 1}, [2]int{2, 1})
	sum := e.finish()

	require.Equal(t, 2, sum.TeamCount)
	require.Equal(t, 4, sum.Possible, "1. soru: grup 0, 1; 2. soru: grup 1, 2")
	out := e.finding(sum, 0)
	require.Nil(t, out.Rank)
	require.Equal(t, 1, out.Questions)
	require.Equal(t, 1, out.Correct)
	require.Equal(t, 1, e.finding(sum, 2).Questions)
	require.Nil(t, sum.Fastest, "çekilen grup seçilmez, başka doğru yok")
	require.Nil(t, sum.Streak)
}

func TestSummaryNumeric(t *testing.T) {
	e := summaryEnv(t, envOpts{})
	e.open(0)
	q := e.qs[0][0]
	require.NoError(t, e.db.Exec(`DELETE FROM game_options WHERE game_question_id = ?`, q.ID).Error)
	require.NoError(t, e.db.Exec(`UPDATE game_questions SET type = 'numeric', correct_value = 42.5 WHERE id = ?`, q.ID).Error)
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	for i, v := range []float64{40, 45, 100} {
		_, err := e.g.SubmitPlayerAnswer(e.ctx, PlayerAnswerRequest{SessionID: e.sid, TeamID: e.teams[i].ID, DeviceID: uuid.New(),
			SQID: e.currentSQ().ID, Value: &v, RequestID: uuid.New()})
		require.NoError(t, err)
	}
	e.must(ActionReveal)
	sum := e.finish()
	require.Equal(t, 2, sum.Hardest.Correct, "puan alan en yakın tahminler doğrudur")
	require.Equal(t, 42.5, *sum.Hardest.CorrectValue)
	require.Nil(t, sum.Hardest.TopWrong)
}

// Yarışma: eşitlik turu sayılmaz; özet iki etabı kapsar, elenen grup finalistlerin ardında sıralanır.
func TestSummaryCompetitionCoversAllStages(t *testing.T) {
	e := tieEnv(t, 1)
	require.NoError(t, e.db.Exec(`UPDATE stage_teams SET created_at = ? WHERE stage_id = ?`, t0.Add(-time.Hour), e.stages[0].ID).Error)
	e.must(ActionStartTiebreak)
	e.must(ActionStartTimer)
	_, err := e.answer(1, 0)
	require.NoError(t, err)
	e.must(ActionReveal)
	e.must(ActionEndStage)
	e.must(ActionFinalize)
	require.Nil(t, e.summary(), "ilk etap bitti, oyun sürüyor")

	e.clock.Advance(time.Minute)
	e.open(1)
	playTimed(t, e, [2]int{0, 1}, [2]int{1, 0})
	sum := e.finish()

	require.Equal(t, 4, sum.TeamCount)
	require.Equal(t, 10, sum.Possible, "4 grup × 2 soru + 2 finalist × 1 soru")
	require.Equal(t, 5, sum.Correct, "eşitlik turundaki doğru sayılmaz")
	for team, rank := range []int{2, 1, 3, 4} {
		require.Equal(t, rank, *e.finding(sum, team).Rank, "grup %d", team)
	}
	require.Equal(t, 3, e.finding(sum, 0).Questions)
	require.Equal(t, 2, e.finding(sum, 2).Questions)
	require.Equal(t, models.StageTeamActive, e.finding(sum, 1).Status)
}
