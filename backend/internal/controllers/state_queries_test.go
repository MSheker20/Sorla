package controllers_test

import (
	"net/http"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"

	"github.com/MSheker20/Sorla/backend/internal/models"
)

// countQueries f süresince testDB'de çalışan SQL ifadelerini sayar.
func countQueries(t *testing.T, f func()) int64 {
	t.Helper()
	var n atomic.Int64
	name := "count_" + uuid.NewString()
	inc := func(*gorm.DB) { n.Add(1) }
	cb := testDB.Callback()
	require.NoError(t, cb.Query().After("gorm:query").Register(name, inc))
	require.NoError(t, cb.Row().After("gorm:row").Register(name, inc))
	require.NoError(t, cb.Raw().After("gorm:raw").Register(name, inc))
	defer func() {
		_ = cb.Query().Remove(name)
		_ = cb.Row().Remove(name)
		_ = cb.Raw().Remove(name)
	}()
	f()
	return n.Load()
}

// Canlı durum uçlarının sorgu bütçesi: her SSE dalgasında tüm istemciler bu uçları çağırır.
// Sayı artarsa tekrarlanan bir okuma eklenmiş olabilir. 23: sıralamanın eşitlik turu puanı sorgusu (PC §6.6).
func TestStateQueryBudget(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	cl := rw.clients()
	g := rw.startGame(cl.host)
	g.act("show_question", nil)
	g.act("start_timer", nil)
	n := countQueries(t, func() { data(t, rw.call(http.MethodGet, "/play/state", cl.players[0], nil), http.StatusOK) })
	assert.LessOrEqual(t, n, int64(23), "play answering")
	n = countQueries(t, func() { data(t, rw.call(http.MethodGet, "/display/state", cl.display, nil), http.StatusOK) })
	assert.LessOrEqual(t, n, int64(23), "display answering")

	// Büyük final hiçbir ana sorgu eklemez. Cevabı açılmış soru büyük finalden önce de 24 sorguydu.
	rw = grandFinalWorld(t, worldCfg{})
	cl = rw.clients()
	g = rw.startGame(cl.host)
	budget := func(label string, limit int64) {
		t.Helper()
		for aud, tok := range map[string]string{"play": cl.players[0], "display": cl.display} {
			n := countQueries(t, func() { data(t, rw.call(http.MethodGet, "/"+aud+"/state", tok, nil), http.StatusOK) })
			assert.LessOrEqual(t, n, limit, aud+" "+label)
		}
	}
	for i := range 3 {
		sq := g.sqID(g.act("show_question", nil))
		g.act("start_timer", nil)
		data(t, rw.answer(cl.players[0], sq, rw.correctID(i), uuid.NewString()), http.StatusCreated)
		if i == 2 {
			require.Equal(t, true, g.hostState()["session"].(obj)["scores_closed"])
			budget("kapalı answering", 23)
		}
		g.act("reveal", nil)
	}
	budget("kapalı revealed", 24)
	g.act("end_stage", nil)
	budget("stage_results", 23)
	g.act("finalize", nil)
	g.act("set_final_view", obj{"view": "race"})
	budget("yarış", 23)
}

// can_answer grubun etapta aktif olmasını da ister (PC §8.10); çekilmiş grup cevap veremez.
func TestPlayCanAnswerRequiresActiveTeam(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	cl := rw.clients()
	g := rw.startGame(cl.host)
	g.act("show_question", nil)
	g.act("start_timer", nil)
	require.NoError(t, testDB.Model(&models.StageTeam{}).Where("team_id = ?", rw.teams[2].ID).
		Update("status", models.StageTeamWithdrawn).Error)
	assert.Equal(t, true, rw.playState(cl.players[0])["question"].(obj)["can_answer"])
	assert.Equal(t, false, rw.playState(cl.players[2])["question"].(obj)["can_answer"])
}
