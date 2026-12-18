package controllers_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// versusWorld ilk sorusu n girişli oylama olan zengin dünyadır; her girişin iki dilde metni ve görseli vardır.
func versusWorld(t *testing.T, n int, cfg worldCfg) (rw *rich, entries []models.GameEntry, secrets []string) {
	t.Helper()
	rw = buildRich(t, cfg)
	q := rw.qs[0]
	require.NoError(t, testDB.Where("game_question_id = ?", q.ID).Delete(&models.GameOption{}).Error)
	require.NoError(t, testDB.Model(&models.GameQuestion{}).Where("id = ?", q.ID).Updates(map[string]any{"type": "versus",
		"explanation": nil, "passage": nil, "image_asset_id": nil, "audio_asset_id": nil}).Error)
	for i := range n {
		tag := randHex(8)
		img, url := rw.newMedia("image", "giris.png")
		e := models.GameEntry{GameQuestionID: q.ID, EntryContent: models.EntryContent{Position: int16(i), ImageAssetID: &img,
			Text: models.LocalizedText{"tr": fmt.Sprintf("GIRIS-%d-%s", i, tag), "en": fmt.Sprintf("ENTRY-%d-%s", i, tag)}}}
		rw.create(&e)
		entries = append(entries, e)
		secrets = append(secrets, e.Text["tr"], e.Text["en"], url)
	}
	return rw, entries, secrets
}

func (w *world) currentMatch(g *gameCtx) models.VersusMatch {
	w.t.Helper()
	var m models.VersusMatch
	require.NoError(w.t, testDB.Joins("JOIN game_sessions s ON s.current_match_id = versus_matches.id").Where("s.id = ?", g.sid).Take(&m).Error)
	return m
}

func (w *world) vote(tok string, match, entry uuid.UUID) *httptest.ResponseRecorder {
	return w.call(http.MethodPost, "/play/vote", tok, obj{"match_id": match, "entry_id": entry, "request_id": uuid.NewString()})
}

func TestVersusHTTP(t *testing.T) {
	rw, entries, _ := versusWorld(t, 4, worldCfg{mode: models.ModeBoth})
	cl := rw.clients()
	g := rw.startGame(cl.host)
	g.act("show_question", nil)
	m := rw.currentMatch(g)
	errCode(t, rw.vote(cl.players[0], m.ID, *m.EntryAID), http.StatusConflict, "answer_window_closed")
	g.act("start_timer", nil)

	// Yetki: oyuncu ucu yalnız grup token'ı, host ucu yalnız host token'ı kabul eder.
	assert.Equal(t, http.StatusUnauthorized, rw.vote("", m.ID, *m.EntryAID).Code)
	for _, tok := range []string{cl.host, cl.display, rw.adminToken()} {
		assert.Equal(t, http.StatusForbidden, rw.vote(tok, m.ID, *m.EntryAID).Code)
	}
	hostVote := func(tok string, team int, entry uuid.UUID) *httptest.ResponseRecorder {
		return rw.call(http.MethodPost, "/host/game/"+g.sid+"/votes", tok,
			obj{"match_id": m.ID, "team_id": rw.teams[team].ID, "entry_id": entry, "request_id": uuid.NewString()})
	}
	assert.Equal(t, http.StatusUnauthorized, hostVote("", 0, *m.EntryAID).Code)
	for _, tok := range []string{cl.players[0], rw.adminToken()} {
		assert.Equal(t, http.StatusForbidden, hostVote(tok, 0, *m.EntryAID).Code)
	}
	assert.Equal(t, http.StatusNotFound, hostVote(rw.otherGameHost(), 0, *m.EntryAID).Code)

	errCode(t, rw.vote(cl.players[0], uuid.New(), *m.EntryAID), http.StatusConflict, "match_not_current")
	errCode(t, rw.vote(cl.players[0], m.ID, entries[3].ID), http.StatusBadRequest, "entry_not_in_match")
	errCode(t, rw.vote(cl.players[0], uuid.Nil, *m.EntryAID), http.StatusBadRequest, "validation_failed")
	// Grup kimlikten gelir; gövdede team_id reddedilir.
	errCode(t, rw.call(http.MethodPost, "/play/vote", cl.players[0], obj{"match_id": m.ID, "entry_id": m.EntryAID,
		"team_id": rw.teams[1].ID, "request_id": uuid.NewString()}), http.StatusBadRequest, "validation_failed")

	rid := uuid.NewString()
	body := obj{"match_id": m.ID, "entry_id": m.EntryAID, "request_id": rid}
	d := data(t, rw.call(http.MethodPost, "/play/vote", cl.players[0], body), http.StatusCreated)
	assert.ElementsMatch(t, []string{"entry_id", "accepted_at"}, keysOf(d))
	data(t, rw.call(http.MethodPost, "/play/vote", cl.players[0], body), http.StatusOK)
	rec := rw.vote(cl.players[0], m.ID, *m.EntryBID)
	errCode(t, rec, http.StatusConflict, "already_voted")
	assert.Equal(t, m.EntryAID.String(), decode(t, rec)["entry_id"])
	data(t, hostVote(cl.host, 1, *m.EntryBID), http.StatusCreated)

	g.act("reveal", nil)
	errCode(t, g.actWith("next_match", g.hostState()["session"].(obj)["version"].(float64), uuid.NewString(), nil), http.StatusConflict, "match_tied")
	g.act("resolve_tie", obj{"mode": "host", "entry_id": m.EntryBID})
	g.act("next_match", nil)
	assert.NotEqual(t, m.ID, rw.currentMatch(g).ID)
}
