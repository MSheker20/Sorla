package services

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func (e *exploreEnv) startDemo(by, quiz uuid.UUID) *OpenGameResult {
	e.t.Helper()
	res, err := e.studio.StartDemo(e.ctx, by, DemoInput{QuizID: &quiz}, Client{})
	require.NoError(e.t, err)
	return res
}

func (e *exploreEnv) gameExists(id uuid.UUID) bool {
	e.t.Helper()
	return e.countRows(`SELECT count(*) FROM games WHERE id = ?`, id) == 1
}

// Demo açan hesabındır: sınırlarına takılmaz, quiz sahibinin özel temasını taşımaz, kopya sayılmaz.
func TestExploreDemoBelongsToOpener(t *testing.T) {
	e := newExploreEnv(t)
	quiz, system, private, _ := e.rich()
	opener := e.account("Demo açan")
	require.NoError(t, testStore.DB().Exec(`UPDATE quizzes SET theme_id = ? WHERE id = ?`, private.ID, quiz).Error)

	res := e.startDemo(opener, quiz)
	g := res.Game
	assert.Equal(t, &opener, g.DemoOwnerID)
	assert.True(t, g.IsDemo)
	assert.Equal(t, int16(100), g.MaxTeams)
	assert.Nil(t, g.ThemeID)
	for _, table := range []string{"game_questions", "game_slides"} {
		assert.Zero(t, e.countRows(`SELECT count(*) FROM `+table+` WHERE game_id = ? AND theme_id = ?`, g.ID, private.ID), table)
		assert.Equal(t, 1, e.countRows(`SELECT count(*) FROM `+table+` WHERE game_id = ? AND theme_id = ?`, g.ID, system.ID), table)
	}
	assert.Equal(t, private.ID, *e.quizRow(quiz).ThemeID, "kaynak değişmez")
	assert.Zero(t, e.countRows(`SELECT count(*) FROM quiz_copies WHERE source_quiz_id = ?`, quiz))

	r := testStore.Repo(e.ctx)
	s, err := e.studio.game.OpenSession(e.ctx, g.ID)
	require.NoError(t, err)
	for kind, id := range map[string]uuid.UUID{repository.OwnedGame: g.ID, repository.OwnedSession: s.ID} {
		of, found, err := r.OwnerOf(kind, id)
		require.NoError(t, err)
		assert.True(t, found)
		assert.Equal(t, &opener, of, kind)
	}

	// Sahibin kendi demosu ve hesap oturumlarının iptali ötekinin demosuna dokunmaz.
	own := e.startDemo(e.owner, quiz)
	assert.Nil(t, own.Game.DemoOwnerID)
	assert.Equal(t, &private.ID, own.Game.ThemeID, "kendi demosunda kendi teması kalır")
	require.NoError(t, e.studio.EndDemo(e.ctx, e.owner))
	assert.False(t, e.gameExists(own.Game.ID))
	assert.True(t, e.gameExists(g.ID))
	active := func() int {
		return e.countRows(`SELECT count(*) FROM host_sessions WHERE game_id = ? AND revoked_at IS NULL`, g.ID)
	}
	require.Equal(t, 1, active())
	require.NoError(t, testStore.InTx(e.ctx, func(r *repository.Repo) error { _, _, err := r.RevokeOwnerSessions(e.owner, t0); return err }))
	assert.Equal(t, 1, active())
	require.NoError(t, testStore.InTx(e.ctx, func(r *repository.Repo) error { _, _, err := r.RevokeOwnerSessions(opener, t0); return err }))
	assert.Zero(t, active())

	// Sonradan özele alınan quizin demosu sürer; açan hesap kapatır, yenisini açamaz.
	require.NoError(t, testStore.DB().Exec(`UPDATE quizzes SET visibility = 'private' WHERE id = ?`, quiz).Error)
	assert.True(t, e.gameExists(g.ID))
	_, err = e.studio.StartDemo(e.ctx, opener, DemoInput{QuizID: &quiz}, Client{})
	assert.ErrorIs(t, err, ErrNotFound)
	assert.True(t, e.gameExists(g.ID), "reddedilen istek açık demoyu kapatmaz")
	require.NoError(t, e.studio.EndDemo(e.ctx, opener))
	assert.False(t, e.gameExists(g.ID))
}

// Yetkisiz hesap, görünmeyen quiz ve başkasının yarışması aynı yanıtı alır.
func TestExploreDemoRefusals(t *testing.T) {
	e := newExploreEnv(t)
	quiz, opener := e.shared(), e.account("Demo açan")
	competition := models.Competition{OwnerID: e.owner, Title: tx("Y", "C"), ContentLocales: models.StringArray{"tr"}, DefaultLocale: "tr"}
	require.NoError(t, testStore.DB().Create(&competition).Error)
	_, err := e.studio.StartDemo(e.ctx, opener, DemoInput{CompetitionID: &competition.ID}, Client{})
	assert.ErrorIs(t, err, ErrNotFound)

	for name, change := range map[string][2]string{
		"özel":       {`UPDATE quizzes SET visibility = 'private' WHERE id = @quiz`, `UPDATE quizzes SET visibility = 'public' WHERE id = @quiz`},
		"paylaşamaz": {`INSERT INTO account_overrides (user_id, capability, value, created_by) VALUES (@owner, 'share', 0, @owner)`, `DELETE FROM account_overrides WHERE user_id = @owner`},
		"yetkisiz":   {`INSERT INTO account_overrides (user_id, capability, value, created_by) VALUES (@opener, 'explore', 0, @owner)`, `DELETE FROM account_overrides WHERE user_id = @opener`},
	} {
		args := map[string]any{"quiz": quiz, "owner": e.owner, "opener": opener}
		require.NoError(t, testStore.DB().Exec(change[0], args).Error, name)
		_, err := e.studio.StartDemo(e.ctx, opener, DemoInput{QuizID: &quiz}, Client{})
		assert.ErrorIs(t, err, ErrNotFound, name)
		require.NoError(t, testStore.DB().Exec(change[1], args).Error, name)
	}
	e.startDemo(opener, quiz)
	require.NoError(t, e.studio.EndDemo(e.ctx, opener))
}

// Quiz silinince (sahibi ya da site sahibi) başka hesabın demo ekranları habersiz kalmaz.
func TestExploreDemoClosesWithQuiz(t *testing.T) {
	e := newExploreEnv(t)
	quiz, opener := e.shared(), e.account("Demo açan")
	rev := &revRecorder{}
	e.studio.revoker = rev
	g := e.startDemo(opener, quiz).Game
	var hosts []uuid.UUID
	require.NoError(t, testStore.DB().Raw(`SELECT id FROM host_sessions WHERE game_id = ?`, g.ID).Scan(&hosts).Error)
	require.Len(t, hosts, 1)
	require.NoError(t, e.studio.DeleteQuiz(e.ctx, quiz, e.quizRow(quiz).Title["tr"]))
	assert.False(t, e.gameExists(g.ID))
	assert.Contains(t, rev.snapshot(&rev.hosts), hosts[0])
}

// Medyanın sahibi göremediği bir demo yüzünden dosyasını silemez kalmaz; kendi kullanımı ise silmeyi yine engeller.
func TestExploreDemoDoesNotHoldMedia(t *testing.T) {
	e := newExploreEnv(t)
	quiz, _, _, media := e.rich()
	a, b := e.account("Demo A"), e.account("Demo B")
	first, second := e.startDemo(a, quiz).Game, e.startDemo(b, quiz).Game
	var used *MediaInUseError
	for _, m := range media {
		require.ErrorAs(t, e.studio.DeleteMedia(e.ctx, e.x.media, m.ID), &used)
		assert.Equal(t, 1, used.UsageCount, "başka hesapların demosu sayılmaz")
	}
	assert.True(t, e.gameExists(first.ID))

	for _, q := range []string{`UPDATE quizzes SET cover_asset_id = NULL WHERE id = @q`, `UPDATE questions SET image_asset_id = NULL, audio_asset_id = NULL, audio_start_sec = NULL, audio_end_sec = NULL, audio_manual = false WHERE quiz_id = @q`,
		`UPDATE options SET audio_asset_id = NULL, audio_start_sec = NULL, audio_end_sec = NULL WHERE question_id IN (SELECT id FROM questions WHERE quiz_id = @q)`,
		`UPDATE question_entries SET image_asset_id = NULL WHERE question_id IN (SELECT id FROM questions WHERE quiz_id = @q)`,
		`DELETE FROM quiz_slides WHERE quiz_id = @q AND image_asset_id IS NOT NULL`} {
		require.NoError(t, testStore.DB().Exec(q, map[string]any{"q": quiz}).Error)
	}
	for i, m := range media {
		require.NoError(t, e.studio.DeleteMedia(e.ctx, e.x.media, m.ID), i)
		_, err := os.Stat(filepath.Join(e.x.media.storage.Root(), m.StorageKey[:2], m.StorageKey))
		assert.ErrorIs(t, err, os.ErrNotExist)
	}
	assert.False(t, e.gameExists(first.ID))
	assert.False(t, e.gameExists(second.ID))
}

// Demo açma, silme ve kaldırma aynı anda gelirse kilitlenme olmaz; silinen quizden demo kalmaz, kaldırılandan yenisi açılmaz.
func TestExploreDemoRaces(t *testing.T) {
	e := newExploreEnv(t)
	a, b := e.account("Demo A"), e.account("Demo B")
	start := func(by, quiz uuid.UUID) func() error {
		return func() error {
			_, err := e.studio.StartDemo(e.ctx, by, DemoInput{QuizID: &quiz}, Client{})
			return err
		}
	}
	for range 8 {
		quiz := e.shared()
		title := e.quizRow(quiz).Title["tr"]
		errs := concurrently(start(a, quiz), start(b, quiz), func() error { return e.studio.DeleteQuiz(e.ctx, quiz, title) })
		for _, err := range errs[:2] {
			assert.True(t, err == nil || errors.Is(err, ErrNotFound), "%v", err)
		}
		require.NoError(t, errs[2])
		assert.Zero(t, e.countRows(`SELECT count(*) FROM games WHERE quiz_id = ?`, quiz))
	}
	require.NoError(t, e.studio.EndDemo(e.ctx, a))
	require.NoError(t, e.studio.EndDemo(e.ctx, b))
}

// Süpürme, Keşfet demosunu da en uzun süresinde kapatır.
func TestExploreDemoSwept(t *testing.T) {
	e := newExploreEnv(t)
	g := e.startDemo(e.account("Demo açan"), e.shared()).Game
	require.NoError(t, testStore.DB().Exec(`UPDATE games SET started_at = started_at - ?::interval WHERE id = ?`, (demoMaxAge+time.Hour).String(), g.ID).Error)
	e.studio.SweepDemos(e.ctx)
	assert.False(t, e.gameExists(g.ID))
}
