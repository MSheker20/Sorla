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

// L10 (PC §5.3): oylamanın her anında anahtar kümesi izin listesine birebir eşittir; telefona giriş metni
// ve görseli hiç gitmez, taraf sayıları live_tally kapalıyken sonuçtan önce yalnız host'tadır.
func TestLeakVersus(t *testing.T) {
	allow := loadAllowlist(t).Versus
	seen := map[string]bool{}
	for _, live := range []bool{false, true} {
		rw, _, secrets := versusWorld(t, 3, worldCfg{})
		// Yalnız oylamadan oluşan oyun: öteki soruları kaldır, finalde şampiyon görünsün.
		require.NoError(t, testDB.Where("game_id = ? AND id <> ?", rw.gm.ID, rw.qs[0].ID).Delete(&models.GameQuestion{}).Error)
		require.NoError(t, testDB.Model(&models.GameQuestion{}).Where("id = ?", rw.qs[0].ID).Update("live_tally", live).Error)
		cl := rw.clients()
		g := rw.startGame(cl.host)
		check := func(moment string, counts bool) (play, disp obj) {
			t.Helper()
			key := moment
			if live {
				key += "_live"
			}
			for aud, tok := range map[string]string{"play": cl.players[0], "display": cl.display} {
				rec := rw.call(http.MethodGet, "/"+aud+"/state", tok, nil)
				d := data(t, rec, http.StatusOK)
				want := allow[aud][moment]
				if v, ok := allow[aud][key]; ok {
					want, seen[aud+"."+key] = v, true
				}
				seen[aud+"."+moment] = true
				extra, missing := diff(dataPaths(t, rec), want)
				assert.Empty(t, extra, "%s %s: izin listesinde olmayan anahtar", aud, key)
				assert.Empty(t, missing, "%s %s: eksik anahtar", aud, key)
				if aud == "play" {
					play = d
					assert.Empty(t, containsAny(rec.Body.String(), append(secrets, rw.texts[rw.qs[0].ID][:2]...)), "%s play: giriş içeriği sızdı", key)
					assert.NotContains(t, rec.Body.String(), "option_counts")
				} else {
					disp = d
					assert.Equal(t, counts, d["option_counts"] != nil, "%s display: taraf sayıları", key)
				}
			}
			return play, disp
		}
		winner := func(st obj) any { return st["question"].(obj)["versus"].(obj)["winner_entry_id"] }

		g.act("show_question", nil)
		check("question_shown", false)
		g.act("start_timer", nil)
		m := rw.currentMatch(g)
		errBody := rw.vote(cl.players[2], uuid.New(), *m.EntryAID)
		errCode(t, errBody, http.StatusConflict, "match_not_current")
		assert.NotContains(t, errBody.Body.String(), m.ID.String())
		data(t, rw.vote(cl.players[0], m.ID, *m.EntryAID), http.StatusCreated)
		data(t, rw.vote(cl.players[1], m.ID, *m.EntryBID), http.StatusCreated)
		play, disp := check("answering", live)
		assert.Equal(t, m.EntryAID.String(), play["my_answer"].(obj)["option_id"], "telefon yalnız kendi oyunu görür")
		for _, tm := range disp["teams"].([]any) {
			assert.Nil(t, tm.(obj)["option_id"], "kimin neye oy verdiği sonuçtan önce görünmez")
		}
		assert.Equal(t, map[string]any{m.EntryAID.String(): 1.0, m.EntryBID.String(): 1.0}, g.hostState()["option_counts"], "host canlı sayımı görür")
		g.act("pause", nil)
		check("paused", live)
		g.act("resume", nil)
		g.act("close", nil)
		check("locked", live)

		g.act("reveal", nil)
		play, disp = check("tied", true)
		assert.Nil(t, winner(play))
		assert.Nil(t, winner(disp))
		g.act("resolve_tie", obj{"mode": "host", "entry_id": m.EntryBID})
		play, _ = check("revealed", true)
		assert.Equal(t, m.EntryBID.String(), winner(play))

		g.act("next_match", nil)
		play, _ = check("question_shown", false)
		assert.Nil(t, play["my_answer"], "önceki eşleşmenin oyu taşınmaz")
		g.act("start_timer", nil)
		m = rw.currentMatch(g)
		data(t, rw.vote(cl.players[0], m.ID, *m.EntryAID), http.StatusCreated)
		g.act("reveal", nil)
		g.act("end_stage", nil)
		_, disp = check("stage_results", false)
		assert.NotEmpty(t, disp["champion"].(obj)["text"].(obj)["text"], "0 puanlı tablo yerine şampiyon")
		g.act("finalize", nil)
		_, disp = check("finished", false)
		assert.NotEmpty(t, disp["champion"].(obj)["text"].(obj)["text"])
		assert.NotNil(t, g.hostState()["champion"])
	}
	for aud, moments := range allow {
		for k := range moments {
			assert.True(t, seen[aud+"."+k], "izin listesinde kullanılmayan versus.%s.%s", aud, k)
		}
	}
}
