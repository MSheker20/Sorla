package services

import (
	"os"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Yayın korumasının sorgusu (ops/active-games.sql, DEPLOY §11): açık oyunda 30, biten oyunda 10 dakika.
// Bozulursa deploy.sh yalnız uyarıp yayına devam eder; o yüzden gerçek şemaya karşı burada denenir.
func TestDeployGuardQuery(t *testing.T) {
	sql, err := os.ReadFile("../../../ops/active-games.sql")
	require.NoError(t, err)
	e := newEnv(t, envOpts{})
	e.open(0)
	tx := e.db.Begin()
	defer tx.Rollback()
	// Veritabanı öbür testlerle paylaşılır: onların oyunları bu transaction'da eskitilir.
	require.NoError(t, tx.Exec(`UPDATE game_sessions SET updated_at = now() - interval '1 day'`).Error)

	for _, c := range []struct {
		name, status, age   string
		open, done, minutes int
	}{
		{"açık ve etkin", models.GameOpen, "3 minutes 30 seconds", 1, 0, 3},
		{"açık, sınırda", models.GameOpen, "30 minutes", 1, 0, 30},
		{"açık ama eski", models.GameOpen, "30 minutes 1 second", 0, 0, 0},
		{"yeni biten", models.GameFinished, "10 minutes", 0, 1, 10},
		{"eski biten", models.GameFinished, "10 minutes 1 second", 0, 0, 0},
	} {
		require.NoError(t, tx.Exec(`UPDATE games SET status = ?, pin = NULL, finished_at = CASE WHEN ? = 'finished' THEN now() END WHERE id = ?`,
			c.status, c.status, e.game.ID).Error, c.name)
		require.NoError(t, tx.Exec(`UPDATE game_sessions SET updated_at = now() - ?::interval WHERE game_id = ?`, c.age, e.game.ID).Error, c.name)
		var open, done, minutes int
		require.NoError(t, tx.Raw(string(sql)).Row().Scan(&open, &done, &minutes), c.name)
		assert.Equal(t, []int{c.open, c.done, c.minutes}, []int{open, done, minutes}, c.name)
	}
}
