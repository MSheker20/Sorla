package services

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func (e *env) liveGame(now time.Time) *LiveGame {
	e.t.Helper()
	rows, err := NewAccounts(testStore, NewFakeClock(now)).LiveGames(e.ctx)
	require.NoError(e.t, err)
	for i := range rows {
		if rows[i].ID == e.game.ID {
			return &rows[i]
		}
	}
	return nil
}

// Aşama her adımda doğrudur: başlamamış etap, lobi, soru, eşitlik turu, etap arası; biten oyun listeden çıkar.
func TestLiveGamesStage(t *testing.T) {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two, questions: 4, pool: 2})
	check := func(status string, stage, question, total int, tie bool) {
		t.Helper()
		g := e.liveGame(e.clock.Now())
		require.NotNil(t, g)
		assert.Equal(t, []any{status, stage, question, total, tie, 2}, []any{g.Status, g.Stage, g.Question, g.QuestionCount, g.Tiebreak, g.StageCount})
	}
	check("", 0, 0, 0, false)
	e.open(0)
	check(models.StatusLobby, 1, 0, 4, false)
	assert.Equal(t, 4, e.liveGame(e.clock.Now()).TeamCount)
	playQ(t, e, map[int]int{0: 0, 1: 0, 2: 1, 3: 1})
	playQ(t, e, map[int]int{0: 0, 1: 1, 2: 0, 3: 1})
	check(models.StatusRevealed, 1, 2, 4, false)
	e.must(ActionEndStage)
	e.must(ActionStartTiebreak)
	check(models.StatusQuestionShown, 1, 3, 4, true)
	require.NoError(t, e.db.Model(&models.StageTeam{}).Where("team_id = ?", e.teams[3].ID).Update("status", models.StageTeamWithdrawn).Error)
	assert.Equal(t, 3, e.liveGame(e.clock.Now()).TeamCount, "çekilen grup sayılmaz")
	require.NoError(t, e.db.Model(&models.Game{}).Where("id = ?", e.game.ID).
		Updates(map[string]any{"status": models.GameFinished, "finished_at": time.Now()}).Error)
	assert.Nil(t, e.liveGame(e.clock.Now()))
}

// "Şu an oynanıyor" sınırı 30 dakikadır ve en yeni işleme bakar: oyun, oturum ya da katılan grup.
func TestLiveGamesPlayingWindow(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	base := time.Now().UTC().Truncate(time.Second)
	set := func(table, col, where string, at time.Time) {
		t.Helper()
		require.NoError(t, e.db.Exec("UPDATE "+table+" SET "+col+" = ? WHERE "+where+" = ?", at, e.game.ID).Error)
	}
	for _, newest := range []string{"games", "game_sessions", "game_teams"} {
		old := base.Add(-5 * time.Hour)
		at := func(table string) time.Time {
			if table == newest {
				return base
			}
			return old
		}
		set("games", "updated_at", "id", at("games"))
		set("game_sessions", "updated_at", "game_id", at("game_sessions"))
		set("game_teams", "created_at", "game_id", at("game_teams"))
		g := e.liveGame(base.Add(30 * time.Minute))
		require.NotNil(t, g)
		assert.True(t, g.LastActivityAt.Equal(base), newest)
		assert.True(t, g.Playing, newest)
		assert.False(t, e.liveGame(base.Add(30*time.Minute+time.Second)).Playing, newest)
	}
}

func TestSiteStatus(t *testing.T) {
	dir := t.TempDir()
	s := Site{Version: "abc", BuiltAt: "2026-12-25", DiskPath: dir, StatusDir: dir}
	now := time.Date(2026, 12, 25, 10, 0, 0, 0, time.UTC)
	write := func(name, body string) {
		t.Helper()
		require.NoError(t, os.WriteFile(filepath.Join(dir, name), []byte(body), 0o600))
	}

	st := s.Status(now)
	assert.Equal(t, "abc", st.Version)
	require.NotNil(t, st.Disk)
	assert.Positive(t, st.Disk.TotalBytes)
	assert.LessOrEqual(t, st.Disk.FreeBytes, st.Disk.TotalBytes)
	assert.Equal(t, st.Disk.FreeBytes < 2<<30, st.UploadsBlocked) // makinenin diskinden bağımsız
	assert.Nil(t, st.LastBackup)
	assert.True(t, st.BackupStale, "hiç kayıt yoksa uyarır")

	// Son gece başarısız, önceki başarı 26 saat sınırında (biçim ops/backup.sh'ınki).
	write("backup-last-run.json", `{"finished_at":"2026-12-25T00:16:00Z","verified":true,"offsite":false}`+"\n")
	write("backup-last-success.json", `{"finished_at":"2026-12-24T08:00:00Z","verified":true,"offsite":true}`+"\n")
	st = s.Status(now)
	require.NotNil(t, st.LastBackup)
	assert.True(t, st.LastBackup.Verified)
	assert.False(t, st.LastBackup.Offsite)
	require.NotNil(t, st.LastBackupSuccess)
	assert.False(t, st.BackupStale)
	assert.True(t, s.Status(now.Add(time.Second)).BackupStale)

	write("backup-last-success.json", "bozuk")
	assert.True(t, s.Status(now).BackupStale)
	st = Site{DiskPath: filepath.Join(dir, "yok")}.Status(now)
	assert.Nil(t, st.Disk)
	assert.False(t, st.UploadsBlocked, "ölçülemezse yükleme engellenmez")
}
