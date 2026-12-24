package services

import (
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func (e *env) studio(clock Clock) *Studio {
	return NewStudio(StudioOptions{Store: testStore, Clock: clock, Game: e.g, Revoker: &revRecorder{}})
}

func (e *env) reloadGame() models.Game {
	e.t.Helper()
	g, err := testStore.Repo(e.ctx).FindGame(e.game.ID)
	require.NoError(e.t, err)
	return *g
}

// Oyun her durumdan iki seçenekle de biter; sonuç için en az bir açılmış soru gerekir.
func TestEndGameFromEveryStatus(t *testing.T) {
	for _, status := range nonTerminal {
		for _, results := range []bool{true, false} {
			t.Run(status, func(t *testing.T) {
				e := newEnv(t, envOpts{slides: true})
				e.driveTo(status)
				scored := contains([]string{models.StatusRevealed, models.StatusScoreboard, models.StatusStageResults, models.StatusSlideShown}, status)
				err := e.studio(e.clock).EndGame(e.ctx, e.game.ID, HostActor(e.host), results)
				if results && !scored {
					require.ErrorIs(t, err, ErrNoScoredQuestions)
					assert.Equal(t, models.GameOpen, e.reloadGame().Status)
					return
				}
				require.NoError(t, err)
				assert.Equal(t, models.GameFinished, e.reloadGame().Status)
				want := models.StatusAborted
				if results {
					want = models.StatusFinished
				}
				assert.Equal(t, want, e.session().Status)
				assert.Equal(t, results, e.summary() != nil)
			})
		}
	}
}

// İlk etabın ortasında bitirilen oyunda ekrandaki soru iptal olur, oynanmamış etap düşer, sıralama sonuç olur.
func TestEndGameMidStage(t *testing.T) {
	e := summaryEnv(t, envOpts{stages: 2, advance: ptr(int16(1))})
	e.driveTo(models.StatusAnswering)
	_, err := e.answer(1, 0)
	require.NoError(t, err)
	e.must(ActionReveal)
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	_, err = e.answer(0, 0)
	require.NoError(t, err)
	open := e.currentSQ()
	require.NoError(t, e.studio(e.clock).EndGameKeepingResults(e.ctx, e.game.ID, AdminActor(testOwner)))

	sq, err := testStore.Repo(e.ctx).FindSQ(open.ID)
	require.NoError(t, err)
	assert.Equal(t, models.SQVoided, sq.Status)
	stages, err := testStore.Repo(e.ctx).ListStages(e.game.ID)
	require.NoError(t, err)
	require.Len(t, stages, 1)
	assert.Equal(t, 10, e.finding(e.summary(), 1).Total)
	assert.Zero(t, e.finding(e.summary(), 0).Total, "açılmamış sorunun cevabı puan getirmez")
}

// 12 saat işlem görmeyen oyun kapanır; yeni işlem görmüş oyun kalır.
func TestSweepIdleGames(t *testing.T) {
	// Paylaşılan test veritabanındaki öbür oyunlara dokunmamak için saat onlardan çok geridedir.
	past := time.Date(2001, 1, 1, 0, 0, 0, 0, time.UTC)
	age := func(e *env, at time.Time) {
		for _, q := range []string{`UPDATE games SET updated_at = ? WHERE id = ?`, `UPDATE game_sessions SET updated_at = ? WHERE game_id = ?`,
			`UPDATE game_teams SET created_at = ? WHERE game_id = ?`} {
			require.NoError(t, e.db.Exec(q, at, e.game.ID).Error)
		}
	}
	idle, fresh := newEnv(t, envOpts{}), newEnv(t, envOpts{})
	idle.driveTo(models.StatusScoreboard)
	fresh.driveTo(models.StatusScoreboard)
	age(idle, past.Add(-idleGameAfter-time.Second))
	age(fresh, past.Add(-idleGameAfter-time.Second))
	require.NoError(t, fresh.db.Exec(`UPDATE game_sessions SET updated_at = ? WHERE game_id = ?`, past.Add(-idleGameAfter+time.Second), fresh.game.ID).Error)

	idle.studio(NewFakeClock(past)).SweepIdleGames(idle.ctx)
	assert.Equal(t, models.GameFinished, idle.reloadGame().Status)
	assert.Equal(t, models.StatusFinished, idle.session().Status, "açılmış soru varsa sonuçlar saklanır")
	assert.Equal(t, models.GameOpen, fresh.reloadGame().Status)
}

// "Puansız iptal et" ile bırakılan soru, "Sonra tekrar sor"un tersine yeniden önerilmez.
func TestSkipDiscard(t *testing.T) {
	e := newEnv(t, envOpts{questions: 2})
	e.driveTo(models.StatusAnswering)
	_, err := e.answer(0, 0)
	require.NoError(t, err)
	e.must(ActionSkip, func(r *ActionRequest) { r.Discard = true })
	assert.Equal(t, models.StatusScoreboard, e.session().Status)
	assert.Equal(t, models.SQVoided, e.currentSQ().Status)
	e.must(ActionShowQuestion)
	e.must(ActionSkip)
	view, err := e.g.HostState(e.ctx, e.sid)
	require.NoError(t, err)
	require.NotNil(t, view.NextQuestion)
	assert.Equal(t, e.qs[0][1].ID, view.NextQuestion.GameQuestionID, "yalnız ertelenen soru önerilir")
	_, err = e.act(ActionShowQuestion, func(r *ActionRequest) { r.QuestionID = &e.qs[0][0].ID })
	require.ErrorIs(t, err, ErrQuestionAlreadyPlayed)
}
