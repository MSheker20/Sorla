package services

import (
	"os"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func (se *studioEnv) demo() *OpenGameResult {
	se.t.Helper()
	res, err := se.studio.StartDemo(se.ctx, testOwner, "", Client{})
	require.NoError(se.t, err)
	require.NotNil(se.t, res.HostToken)
	return res
}

func (se *studioEnv) demos(owner uuid.UUID) []models.Quiz {
	se.t.Helper()
	qs, err := testStore.Repo(se.ctx).ListDemoQuizzes(&owner, nil)
	require.NoError(se.t, err)
	return qs
}

// Demo gerçek bir oyundur ama stüdyoda, panelde ve yayın korumasında görünmez.
func TestDemoHidden(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	accounts := NewAccounts(testStore, se.clock)
	account := func() repository.AccountRow {
		t.Helper()
		rows, err := testStore.Repo(se.ctx).ListAccounts()
		require.NoError(t, err)
		for _, a := range rows {
			if a.ID == testOwner {
				return a
			}
		}
		t.Fatal("hesap yok")
		return repository.AccountRow{}
	}
	before := account()
	res := se.demo()
	defer func() { require.NoError(t, se.studio.EndDemo(se.ctx, testOwner)) }()
	assert.True(t, res.Game.GrandFinal)
	quizID := *res.Game.QuizID

	ready, err := se.studio.Readiness(se.ctx, quizID)
	require.NoError(t, err)
	assert.Empty(t, ready.Warnings, "demo iki dilde de eksiksizdir")
	page, err := se.studio.ListQuizzes(se.ctx, testOwner, "Canlı demo", 50, "")
	require.NoError(t, err)
	assert.Empty(t, page.Items)
	open, _, err := se.studio.AccountGames(se.ctx, testOwner)
	require.NoError(t, err)
	for _, g := range open {
		assert.NotEqual(t, res.Game.ID, g.ID)
	}
	live, err := accounts.LiveGames(se.ctx)
	require.NoError(t, err)
	for _, g := range live {
		assert.NotEqual(t, res.Game.ID, g.ID)
	}
	after := account()
	assert.Equal(t, []int{before.Quizzes, before.OpenGames}, []int{after.Quizzes, after.OpenGames})

	sql, err := os.ReadFile("../../../ops/active-games.sql")
	require.NoError(t, err)
	tx := testStore.DB().Begin()
	defer tx.Rollback()
	playing := func() int {
		t.Helper()
		var open, done, minutes int
		require.NoError(t, tx.Raw(string(sql)).Row().Scan(&open, &done, &minutes))
		return open
	}
	require.NoError(t, tx.Exec(`UPDATE games SET updated_at = now() WHERE id = ?`, res.Game.ID).Error)
	hidden := playing()
	// Yayından önceki şemada sütun yoktur: sorgu yine çalışır ve oyun sayılır.
	require.NoError(t, tx.Exec(`ALTER TABLE quizzes DROP COLUMN is_demo`).Error)
	assert.Equal(t, hidden+1, playing())
}

// Soru ortasında, cevap verilmişken ya da yeniden başlatınca silinen demodan hiçbir kayıt kalmaz.
func TestDemoLeavesNoTrace(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	normal := se.quick()
	first := se.demo()
	team, err := se.access.JoinOpen(se.ctx, *first.Game.PIN, "Grup", "")
	require.NoError(t, err)
	host := se.hostPrincipal(*first.HostToken)
	for _, action := range []string{ActionShowQuestion, ActionStartTimer} {
		se.act(host, action)
	}
	s, err := se.game.OpenSession(se.ctx, first.Game.ID)
	require.NoError(t, err)
	sq, err := testStore.Repo(se.ctx).FindSQ(*s.CurrentSQID)
	require.NoError(t, err)
	_, err = se.game.SubmitPlayerAnswer(se.ctx, PlayerAnswerRequest{SessionID: s.ID, TeamID: team.Team.ID, DeviceID: team.DeviceID,
		SQID: sq.ID, OptionID: *sq.CorrectOptionID, RequestID: uuid.New()})
	require.NoError(t, err)
	se.act(host, ActionReveal)
	se.act(host, ActionShowQuestion)
	se.act(host, ActionStartTimer) // süre işlerken silinir

	second := se.demo()
	assert.NotEqual(t, first.Game.ID, second.Game.ID)
	require.Len(t, se.demos(testOwner), 1)
	assert.Contains(t, se.rev.snapshot(&se.rev.teams), team.Team.ID, "telefonlar koparılır")
	assert.NotEmpty(t, se.rev.snapshot(&se.rev.hosts), "host koparılır")
	for table, col := range map[string]string{"games": "id", "game_sessions": "game_id", "game_teams": "game_id", "game_questions": "game_id", "host_sessions": "game_id"} {
		var n int64
		require.NoError(t, testStore.DB().Table(table).Where(col+" = ?", first.Game.ID).Count(&n).Error)
		assert.Zero(t, n, table)
	}

	require.NoError(t, se.studio.EndDemo(se.ctx, testOwner))
	require.NoError(t, se.studio.EndDemo(se.ctx, testOwner), "demo yokken de başarılıdır")
	assert.Empty(t, se.demos(testOwner))
	g, err := testStore.Repo(se.ctx).FindGame(normal.Game.ID)
	require.NoError(t, err)
	assert.Equal(t, models.GameOpen, g.Status, "gerçek oyuna dokunulmaz")
}

// Yalnız eski demolar süpürülür; bitmiş oyunu olan demo da silinir, başka hesabınki etkilenmez.
func TestSweepDemos(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	other, err := repository.CreateTestOwner(testStore.DB())
	require.NoError(t, err)
	old := se.demo()
	require.NoError(t, se.studio.EndGame(se.ctx, old.Game.ID, AdminActor(testOwner), false))
	se.clock.Advance(demoMaxAge - time.Minute)
	_, err = se.studio.StartDemo(se.ctx, other, "", Client{})
	require.NoError(t, err)
	se.studio.SweepDemos(se.ctx)
	assert.Len(t, se.demos(testOwner), 1)
	se.clock.Advance(2 * time.Minute)
	se.studio.SweepDemos(se.ctx)
	assert.Empty(t, se.demos(testOwner))
	assert.Len(t, se.demos(other), 1)
	require.NoError(t, se.studio.EndDemo(se.ctx, other))
}
