package controllers_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// PC §8.9 GET /host/competition: host'un yarışma özeti; doğru cevap, PIN, grup kodu taşımaz.
func TestHostCompetitionOverview(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	errCode(t, rw.call(http.MethodGet, "/host/competition", "", nil), http.StatusUnauthorized, "unauthorized")
	host := rw.hostLogin()
	rec := rw.call(http.MethodGet, "/host/competition", host, nil)
	d := data(t, rec, http.StatusOK)
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))

	comp := d["competition"].(obj)
	assert.Equal(t, rw.comp.ID.String(), comp["id"])
	for _, k := range []string{"title", "default_locale", "content_locales", "answer_mode", "status"} {
		assert.Contains(t, comp, k)
	}
	assert.Len(t, comp, 6)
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
	for _, tm := range rw.teams {
		assert.NotContains(t, body, tm.JoinCode)
	}
	for _, q := range rw.qs {
		assert.Empty(t, containsAny(body, rw.secret[q.ID]))
		assert.NotContains(t, body, q.ID.String())
	}
	for _, k := range []string{"pin", "hash", "join_code", "is_correct", "correct_option_id"} {
		assert.NotContains(t, body, k)
	}

	g := rw.startGame(host)
	d = data(t, rw.call(http.MethodGet, "/host/competition", host, nil), http.StatusOK)
	_, err := uuid.Parse(d["open_session_id"].(string))
	require.NoError(t, err)
	_ = g
}

// PC §6.6: finalize {tie_resolution: {advancing_team_ids: [...]}}; geçersiz seçim reddedilir.
func TestFinalizeTieResolutionObject(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	require.NoError(t, testDB.Exec("UPDATE stages SET advance_count = 1 WHERE id = ?", rw.stage.ID).Error)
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

// GEÇİCİ uç GET /host/team-cards: host rolü, no-store, kodlarla birlikte; numara ilk etabın konumu.
func TestHostTeamCards(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	errCode(t, rw.call(http.MethodGet, "/host/team-cards", "", nil), http.StatusUnauthorized, "unauthorized")
	cl := rw.clients()
	errCode(t, rw.call(http.MethodGet, "/host/team-cards", cl.players[0], nil), http.StatusForbidden, "forbidden")
	errCode(t, rw.call(http.MethodGet, "/host/team-cards", cl.display, nil), http.StatusForbidden, "forbidden")

	rec := rw.call(http.MethodGet, "/host/team-cards", cl.host, nil)
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
	var env struct {
		Data []obj `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &env))
	require.Len(t, env.Data, len(rw.teams))
	for i, c := range env.Data {
		assert.Len(t, c, 7)
		for _, k := range []string{"id", "number", "name", "color", "shape", "fill", "join_code"} {
			assert.Contains(t, c, k)
		}
		assert.Equal(t, rw.teams[i].ID.String(), c["id"])
		assert.EqualValues(t, i+1, c["number"])
		assert.Equal(t, rw.teams[i].JoinCode, c["join_code"])
	}
	// Kodlar yalnızca bu uçta: play/display/host durum yanıtlarında yok.
	g := rw.startGame(cl.host)
	for _, path := range []string{"/play/state", "/display/state"} {
		tok := cl.players[0]
		if path == "/display/state" {
			tok = cl.display
		}
		body := rw.call(http.MethodGet, path, tok, nil).Body.String()
		for _, tm := range rw.teams {
			assert.NotContains(t, body, tm.JoinCode, path)
		}
	}
	body := rw.call(http.MethodGet, "/host/game/state", cl.host, nil).Body.String()
	for _, tm := range rw.teams {
		assert.NotContains(t, body, tm.JoinCode)
	}
	_ = g
}

// HostState oturumu yarışmanın içerik dillerini ve varsayılan dilini taşır (PC §8.9).
func TestHostStateSessionLocales(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	host := rw.hostLogin()
	g := rw.startGame(host)
	d := data(t, rw.call(http.MethodGet, "/host/game/state", host, nil), http.StatusOK)
	s := d["session"].(obj)
	assert.Equal(t, rw.comp.DefaultLocale, s["default_locale"])
	require.IsType(t, []any{}, s["content_locales"])
	assert.NotEmpty(t, s["content_locales"])
	_ = g
}
