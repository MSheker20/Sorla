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

// Yayın korumasının sorgusu (ops/active-games.sql, DEPLOY §11): açık oyunda 30, biten oyunda 10 dakika.
// Bozulursa deploy.sh yalnız uyarıp yayına devam eder; o yüzden gerçek şemaya karşı burada denenir.
// Her durumda panelin "şu an oynanıyor" dediği oyunlarla karşılaştırılır: iki tanım ayrışmamalı.
func TestDeployGuardQuery(t *testing.T) {
	sql, err := os.ReadFile("../../../ops/active-games.sql")
	require.NoError(t, err)
	played, unopened := newEnv(t, envOpts{}), newEnv(t, envOpts{})
	played.open(0)
	tx := played.db.Begin()
	defer tx.Rollback()
	exec := func(q string, args ...any) {
		t.Helper()
		require.NoError(t, tx.Exec(q, args...).Error)
	}
	var now time.Time
	require.NoError(t, tx.Raw(`SELECT now()`).Row().Scan(&now))
	panel := NewAccounts(repository.New(tx), NewFakeClock(now))

	const old = "1 day"
	for _, c := range []struct {
		name                string
		e                   *env
		status              string
		game, session, team string // son işlemden bu yana geçen süre
		open, done, minutes int
	}{
		{"her şey eski", played, models.GameOpen, old, old, old, 0, 0, 0},
		{"açık ve etkin", played, models.GameOpen, old, "3 minutes 30 seconds", old, 1, 0, 3},
		{"açık, sınırda", played, models.GameOpen, old, "30 minutes", old, 1, 0, 30},
		{"açık ama sessiz", played, models.GameOpen, "30 minutes 1 second", "30 minutes 1 second", "30 minutes 1 second", 0, 0, 0},
		{"eski lobi, yeni katılan grup", played, models.GameOpen, old, old, "2 minutes", 1, 0, 2},
		{"oyunun ayarı yeni değişti", played, models.GameOpen, "4 minutes", old, old, 1, 0, 4},
		{"yeni açıldı, hiç başlatılmadı", unopened, models.GameOpen, "1 minute", old, old, 1, 0, 1},
		{"hiç başlatılmadı, eski", unopened, models.GameOpen, old, old, old, 0, 0, 0},
		{"yeni biten", played, models.GameFinished, old, "10 minutes", old, 0, 1, 10},
		{"eski biten", played, models.GameFinished, "1 minute", "10 minutes 1 second", "1 minute", 0, 0, 0},
	} {
		// Veritabanı öbür testlerle paylaşılır: bütün oyunlar bu transaction'da eskitilir.
		exec(`UPDATE games SET updated_at = now() - interval '1 day'`)
		exec(`UPDATE game_sessions SET updated_at = now() - interval '1 day'`)
		exec(`UPDATE game_teams SET created_at = now() - interval '1 day'`)
		id := c.e.game.ID
		exec(`UPDATE games SET status = ?, pin = NULL, finished_at = CASE WHEN ? = 'finished' THEN now() END, updated_at = now() - ?::interval WHERE id = ?`,
			c.status, c.status, c.game, id)
		exec(`UPDATE game_sessions SET updated_at = now() - ?::interval WHERE game_id = ?`, c.session, id)
		exec(`UPDATE game_teams SET created_at = now() - ?::interval WHERE game_id = ?`, c.team, id)

		var open, done, minutes int
		require.NoError(t, tx.Raw(string(sql)).Row().Scan(&open, &done, &minutes), c.name)
		assert.Equal(t, []int{c.open, c.done, c.minutes}, []int{open, done, minutes}, c.name)

		rows, err := panel.LiveGames(t.Context())
		require.NoError(t, err)
		var playing []uuid.UUID
		for _, g := range rows {
			if g.Playing {
				playing = append(playing, g.ID)
			}
		}
		assert.Len(t, playing, open, "%s: panel ve koruma ayrıştı", c.name)
		if c.open == 1 {
			assert.Equal(t, []uuid.UUID{id}, playing, c.name)
		}
		exec(`UPDATE games SET is_demo = true WHERE id = ?`, id)
		require.NoError(t, tx.Raw(string(sql)).Row().Scan(&open, &done, &minutes), c.name)
		assert.Equal(t, []int{0, 0, 0}, []int{open, done, minutes}, "%s: canlı demo yayını durdurmaz", c.name)
		exec(`UPDATE games SET is_demo = false WHERE id = ?`, id)
	}
}
