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
	res, err := se.studio.StartDemo(se.ctx, testOwner, DemoInput{}, Client{})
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
	require.NoError(t, tx.Exec(`ALTER TABLE games DROP COLUMN is_demo`).Error)
	assert.Equal(t, hidden, playing(), "0028 şeması: quiz işaretli")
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
	_, err = se.studio.StartDemo(se.ctx, other, DemoInput{}, Client{})
	require.NoError(t, err)
	se.studio.SweepDemos(se.ctx)
	assert.Len(t, se.demos(testOwner), 1)
	se.clock.Advance(2 * time.Minute)
	se.studio.SweepDemos(se.ctx)
	assert.Empty(t, se.demos(testOwner))
	assert.Len(t, se.demos(other), 1)
	require.NoError(t, se.studio.EndDemo(se.ctx, other))
}

func (se *studioEnv) demoOf(in DemoInput) *OpenGameResult {
	se.t.Helper()
	res, err := se.studio.StartDemo(se.ctx, testOwner, in, Client{})
	require.NoError(se.t, err)
	return res
}

func (se *studioEnv) gameGone(id uuid.UUID) {
	se.t.Helper()
	_, err := testStore.Repo(se.ctx).FindGame(id)
	assert.ErrorIs(se.t, err, repository.ErrNotFound)
}

// Kendi quiz'inin demosu gerçek oyunla yan yana durur; quiz, geçmişi ve listeler değişmez.
func TestDemoOfOwnQuiz(t *testing.T) {
	se := newStudioEnv(t, 2, 0)
	accounts := NewAccounts(testStore, se.clock)
	r := testStore.Repo(se.ctx)
	seen := func() []any {
		t.Helper()
		row, err := r.FindQuizRow(se.quiz)
		require.NoError(t, err)
		history, err := se.studio.ListGames(se.ctx, se.quiz)
		require.NoError(t, err)
		open, done, err := se.studio.AccountGames(se.ctx, testOwner)
		require.NoError(t, err)
		latest, err := r.LatestOpenQuizGame(testOwner)
		require.NoError(t, err)
		live, err := accounts.LiveGames(se.ctx)
		require.NoError(t, err)
		return []any{*row, history, open, done, latest, len(live)}
	}
	before := seen()
	demo := se.demoOf(DemoInput{QuizID: &se.quiz})
	assert.Empty(t, demo.Bots)
	assert.NotEmpty(t, *demo.Game.PIN)
	assert.Equal(t, before, seen())

	se.clock.Advance(time.Second)
	real := se.quick()
	before = seen()
	again := se.demoOf(DemoInput{QuizID: &se.quiz})
	se.gameGone(demo.Game.ID)
	assert.Equal(t, before, seen())
	require.NoError(t, se.studio.EndDemo(se.ctx, testOwner))
	se.gameGone(again.Game.ID)
	assert.Equal(t, before, seen())
	g, err := r.FindGame(real.Game.ID)
	require.NoError(t, err)
	assert.Equal(t, models.GameOpen, g.Status)
}

// Yarışma demosunda her grubun belirteci vardır ve gerçek oyuna geçmez; kart önce gerçek oyunu bulur.
func TestDemoOfCompetition(t *testing.T) {
	se := newStudioEnv(t, 2, 3)
	real := se.open(OpenGameInput{})
	demo := se.demoOf(DemoInput{CompetitionID: &se.competition})
	require.Len(t, demo.Bots, 3)
	row, err := testStore.Repo(se.ctx).FindCompetition(se.competition)
	require.NoError(t, err)
	assert.Equal(t, real.Game.ID, *row.OpenGameID)

	host := se.hostPrincipal(*demo.HostToken)
	se.act(host, ActionShowQuestion)
	se.act(host, ActionStartTimer)
	sess, err := se.game.OpenSession(se.ctx, demo.Game.ID)
	require.NoError(t, err)
	sq, err := testStore.Repo(se.ctx).FindSQ(*sess.CurrentSQID)
	require.NoError(t, err)
	for _, b := range demo.Bots {
		p := se.player(b.Token)
		assert.Equal(t, []uuid.UUID{demo.Game.ID, b.TeamID}, []uuid.UUID{p.GameID, p.TeamID})
		_, err = se.game.SubmitPlayerAnswer(se.ctx, PlayerAnswerRequest{SessionID: sess.ID, TeamID: p.TeamID, DeviceID: p.DeviceID,
			SQID: sq.ID, OptionID: *sq.CorrectOptionID, RequestID: uuid.New()})
		require.NoError(t, err)
	}

	card, err := se.access.Join(se.ctx, se.teams[0].JoinCode, "")
	require.NoError(t, err)
	assert.Equal(t, real.Game.ID, card.GameID)
	require.NoError(t, se.studio.EndGame(se.ctx, real.Game.ID, AdminActor(testOwner), false))
	card, err = se.access.Join(se.ctx, se.teams[0].JoinCode, "")
	require.NoError(t, err)
	assert.Equal(t, demo.Game.ID, card.GameID, "gerçek oyun yokken kart demoya girer")

	_, err = se.access.RotateCode(se.ctx, se.teams[0].ID)
	require.NoError(t, err)
	_, err = se.access.AuthenticatePlayer(se.ctx, card.Token)
	assert.ErrorIs(t, err, ErrUnauthorized)
	require.NoError(t, se.studio.EndDemo(se.ctx, testOwner))
	se.gameGone(demo.Game.ID)
}

// Kaynak denetimi önceki demoyu silmeden yapılır; oynanamayan kaynak gerçek oyunla aynı hatayı verir.
func TestDemoSourceErrors(t *testing.T) {
	se := newStudioEnv(t, 0, 1)
	other, err := repository.CreateTestOwner(testStore.DB())
	require.NoError(t, err)
	running := se.demo()
	missing := uuid.New()
	for _, c := range []struct {
		name  string
		owner uuid.UUID
		in    DemoInput
		want  error
	}{
		{"başkasının quiz'i", other, DemoInput{QuizID: &se.quiz}, ErrNotFound},
		{"başkasının yarışması", other, DemoInput{CompetitionID: &se.competition}, ErrNotFound},
		{"olmayan quiz", testOwner, DemoInput{QuizID: &missing}, ErrNotFound},
		{"iki kaynak", testOwner, DemoInput{QuizID: &se.quiz, CompetitionID: &se.competition}, ErrValidation},
	} {
		_, err := se.studio.StartDemo(se.ctx, c.owner, c.in, Client{})
		assert.ErrorIs(t, err, c.want, c.name)
	}
	_, err = testStore.Repo(se.ctx).FindGame(running.Game.ID)
	require.NoError(t, err)
	_, err = se.studio.StartDemo(se.ctx, testOwner, DemoInput{QuizID: &se.quiz}, Client{})
	assert.ErrorIs(t, err, ErrQuizNotReady)
	_, err = se.studio.StartDemo(se.ctx, testOwner, DemoInput{CompetitionID: &se.competition}, Client{})
	assert.ErrorIs(t, err, ErrCompetitionNotReady)
}

// Süre işlerken kaynağı silinen demo da kapanır; onayı tutmayan silme demoya dokunmaz.
func TestDeleteSourceEndsDemo(t *testing.T) {
	se := newStudioEnv(t, 1, 2)
	quizTitle := se.title(se.quiz)
	_, err := se.studio.ReplaceCompetitionStages(se.ctx, se.competition, []CompetitionStageInput{{QuizID: se.quiz}})
	require.NoError(t, err)
	demo := se.demoOf(DemoInput{CompetitionID: &se.competition})
	assert.ErrorIs(t, se.studio.DeleteCompetition(se.ctx, se.competition, "yanlış"), ErrConfirmationMismatch)
	host := se.hostPrincipal(*demo.HostToken)
	se.act(host, ActionShowQuestion)
	se.act(host, ActionStartTimer)
	require.NoError(t, se.studio.DeleteCompetition(se.ctx, se.competition, quizTitle))
	se.gameGone(demo.Game.ID)
	assert.Contains(t, se.rev.snapshot(&se.rev.hosts), host.SessionID)

	demo = se.demoOf(DemoInput{QuizID: &se.quiz})
	require.NoError(t, se.studio.DeleteQuiz(se.ctx, se.quiz, quizTitle))
	se.gameGone(demo.Game.ID)
}

// Süpürme kendi quiz'inin eski demosunu siler, quiz'i bırakır.
func TestSweepOwnQuizDemo(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	demo := se.demoOf(DemoInput{QuizID: &se.quiz})
	se.clock.Advance(demoMaxAge + time.Minute)
	se.studio.SweepDemos(se.ctx)
	se.gameGone(demo.Game.ID)
	assert.NotEmpty(t, se.title(se.quiz))
}

func (se *studioEnv) title(id uuid.UUID) string {
	se.t.Helper()
	q, err := testStore.Repo(se.ctx).FindQuiz(id)
	require.NoError(se.t, err)
	return q.Title[q.DefaultLocale]
}
