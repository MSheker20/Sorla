package controllers_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// PC §8.9 GET /host/game: host'un oyun özeti; doğru cevap ve grup kodu taşımaz.
func TestHostGameOverview(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	errCode(t, rw.call(http.MethodGet, "/host/game", "", nil), http.StatusUnauthorized, "unauthorized")
	host := rw.hostLogin()
	rec := rw.call(http.MethodGet, "/host/game", host, nil)
	d := data(t, rec, http.StatusOK)
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))

	gm := d["game"].(obj)
	assert.Equal(t, rw.gm.ID.String(), gm["id"])
	for _, k := range []string{"title", "join_mode", "default_locale", "content_locales", "answer_mode", "status"} {
		assert.Contains(t, gm, k)
	}
	assert.Len(t, gm, 7, "hazır grup modunda pin/join_url yok")
	stages := d["stages"].([]any)
	require.Len(t, stages, 1)
	st := stages[0].(obj)
	assert.Equal(t, rw.stage.ID.String(), st["id"])
	assert.EqualValues(t, 3, st["question_count"])
	for _, k := range []string{"title", "status", "advance_count", "carry_points"} {
		assert.Contains(t, st, k)
	}
	teams := d["teams"].([]any)
	require.Len(t, teams, 3)
	for _, tm := range teams {
		for k := range tm.(obj) {
			assert.Contains(t, []string{"id", "number", "name", "color", "shape", "fill", "logo_url"}, k)
		}
	}
	for i, tm := range teams {
		assert.EqualValues(t, i+1, tm.(obj)["number"])
	}
	assert.Nil(t, d["open_session_id"])

	body := rec.Body.String()
	for _, code := range rw.codes {
		assert.NotContains(t, body, code)
	}
	for _, q := range rw.qs {
		assert.Empty(t, containsAny(body, rw.secret[q.ID]))
		assert.NotContains(t, body, q.ID.String())
	}
	for _, k := range []string{"pin", "hash", "join_code", "is_correct", "correct_option_id"} {
		assert.NotContains(t, body, k)
	}

	g := rw.startGame(host)
	d = data(t, rw.call(http.MethodGet, "/host/game", host, nil), http.StatusOK)
	_, err := uuid.Parse(d["open_session_id"].(string))
	require.NoError(t, err)
	_ = g
}

// PC §6.6: finalize {tie_resolution: {advancing_team_ids: [...]}}; geçersiz seçim reddedilir.
func TestFinalizeTieResolutionObject(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	require.NoError(t, testDB.Exec("UPDATE game_stages SET advance_count = 1 WHERE id = ?", rw.stage.ID).Error)
	cl := rw.clients()
	g := rw.startGame(cl.host)
	g.act("show_question", nil)
	st := g.act("start_timer", nil)
	sq := g.sqID(st)
	data(t, rw.answer(cl.players[0], sq, rw.correctID(0), uuid.NewString()), http.StatusCreated)
	data(t, rw.answer(cl.players[1], sq, rw.correctID(0), uuid.NewString()), http.StatusCreated)
	data(t, rw.answer(cl.players[2], sq, rw.wrongID(0), uuid.NewString()), http.StatusCreated)
	g.act("close", nil)
	g.act("reveal", nil)
	g.act("show_scoreboard", nil)
	g.act("end_stage", nil)

	try := func(tr any) *httptest.ResponseRecorder {
		return g.actWith("finalize", g.version, uuid.NewString(), obj{"tie_resolution": tr})
	}
	assert.Equal(t, http.StatusBadRequest, try(obj{"advancing_team_ids": []string{}}).Code)
	assert.Equal(t, http.StatusBadRequest, try(obj{"advancing_team_ids": []string{rw.teams[2].ID.String()}}).Code, "eşit gruptan değil")
	assert.Equal(t, http.StatusBadRequest, try(obj{"advancing_team_ids": []string{rw.teams[0].ID.String(), rw.teams[1].ID.String()}}).Code, "yanlış sayı")
	assert.Equal(t, http.StatusBadRequest, try([]string{rw.teams[0].ID.String()}).Code, "eski düz dizi biçimi kabul edilmez")
	rec := try(obj{"advancing_team_ids": []string{rw.teams[0].ID.String()}})
	d := data(t, rec, http.StatusOK)
	assert.Equal(t, "finished", d["state"].(obj)["session"].(obj)["status"])
}

// Grup kodları hiçbir play/display/host durum yanıtında yer almaz (kodlar yalnız stüdyoda).
func TestJoinCodesNeverInLiveStates(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	cl := rw.clients()
	rw.startGame(cl.host)
	for path, tok := range map[string]string{"/play/state": cl.players[0], "/display/state": cl.display, "/host/game/state": cl.host, "/host/game": cl.host} {
		body := rw.call(http.MethodGet, path, tok, nil).Body.String()
		for _, code := range rw.codes {
			assert.NotContains(t, body, code, path)
		}
	}
}

// HostState oturumu yarışmanın içerik dillerini ve varsayılan dilini taşır (PC §8.9).
func TestHostStateSessionLocales(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	host := rw.hostLogin()
	g := rw.startGame(host)
	d := data(t, rw.call(http.MethodGet, "/host/game/state", host, nil), http.StatusOK)
	s := d["session"].(obj)
	assert.Equal(t, rw.gm.DefaultLocale, s["default_locale"])
	require.IsType(t, []any{}, s["content_locales"])
	assert.NotEmpty(t, s["content_locales"])
	_ = g
}
