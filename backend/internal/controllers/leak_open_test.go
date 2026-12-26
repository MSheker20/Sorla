package controllers_test

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// PC §5.3 L1–L4 ve L7 açık giriş modunda (izin listesi moda özgüdür: open_mode). Ayrıca Faz 4.5
// kabulü: açık giriş oyunu tek etapta biter, bitince PIN boşalır ve geçersizdir.
func TestLeakOpenMode(t *testing.T) {
	buf := &syncBuffer{}
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(prev) })

	allow := loadAllowlist(t)
	newChecker := func(rw *rich, cl leakClients) *leakChecker {
		return &leakChecker{t: t, rw: rw, cl: cl, allow: allow, seenPlay: map[string]bool{}, seenDisp: map[string]bool{}, seenOff: map[string]bool{}}
	}

	rw := buildRich(t, worldCfg{joinMode: models.JoinOpen, requestLog: true})
	pin := *rw.gm.PIN
	cl := rw.clients()
	lc := newChecker(rw, cl)
	runMainLeakFlow(t, rw, cl, lc.check)

	// Tek etap: son etabın finalize'ı oyunu bitirir ve PIN'i boşaltır.
	var gm models.Game
	require.NoError(t, testDB.First(&gm, "id = ?", rw.gm.ID).Error)
	assert.Equal(t, models.GameFinished, gm.Status)
	assert.Nil(t, gm.PIN)
	errCode(t, rw.call(http.MethodPost, "/play/pin", "", obj{"pin": pin}), http.StatusNotFound, "invalid_pin")
	errCode(t, rw.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": "Geç"}), http.StatusNotFound, "invalid_pin")

	rw2 := buildRich(t, worldCfg{joinMode: models.JoinOpen, requestLog: true})
	pin2 := *rw2.gm.PIN
	cl2 := rw2.clients()
	lc2 := newChecker(rw2, cl2)
	runPlayersOffFlow(t, rw2, cl2, lc2.check)

	// Aynı akış Keşfet'ten açılan demoda da aynı izin listesine uyar.
	rw3 := buildRich(t, worldCfg{joinMode: models.JoinOpen, requestLog: true, exploreDemo: true})
	pin3 := *rw3.gm.PIN
	cl3 := rw3.clients()
	runMainLeakFlow(t, rw3, cl3, newChecker(rw3, cl3).check)

	for _, s := range leakStates {
		assert.True(t, lc.seenPlay[s] || lc2.seenOff[s], "open play %s durumu L1'de üretilmedi", s)
		assert.True(t, lc.seenDisp[s] || lc2.seenDisp[s], "open display %s durumu L1'de üretilmedi", s)
	}

	// L7: açık giriş akışında da PIN, belirteçler ve doğru cevap loglara düşmez.
	logs := buf.String()
	require.Contains(t, logs, "/api/v1/play/join", "istek logu yakalanmadı")
	banned := []string{`is_correct`, `correct_option_id`, pin, pin2, pin3, "shk_", "spk_", "sdk_", "stk_"}
	for _, w := range []*rich{rw, rw2, rw3} {
		for j, q := range w.qs {
			banned = append(banned, w.secret[q.ID]...)
			banned = append(banned, w.correctID(j))
		}
	}
	for _, hit := range containsAny(logs, banned) {
		t.Errorf("log çıktısında yasak değer: %q", hit)
	}
}

// PC §5.3 L8 kapsamındaki GET dışı play/display uçları (PIN, katılım, cevap, ayrılma, display
// bileti/oturumu): soru gösterilirken ve cevap penceresi açıkken yanıt gövdeleri doğruluk anahtarı
// (L2) ve play için hiçbir soru içeriği (L2b) taşımaz.
func TestLeakEntryBodies(t *testing.T) {
	rw := buildRich(t, worldCfg{joinMode: models.JoinOpen})
	cl := rw.clients()
	g := rw.session(cl.host)
	g.act("show_question", nil)
	st := g.act("start_timer", nil)

	var content []string
	for _, q := range rw.qs {
		content = append(append(content, rw.texts[q.ID]...), rw.secret[q.ID]...)
		for _, u := range rw.urls[q.ID] {
			content = append(content, path.Base(u))
		}
	}
	scan := func(label string, rec *httptest.ResponseRecorder, wantCode int) {
		t.Helper()
		require.Equal(t, wantCode, rec.Code, "%s: %s", label, rec.Body.String())
		body := rec.Body.String()
		for _, b := range []string{`"is_correct"`, `"correct_option_id"`, `"explanation"`, `"correct"`} {
			assert.NotContains(t, body, b, label)
		}
		assert.Empty(t, containsAny(body, content), "%s: soru içeriği sızdı", label)
	}
	pin := *rw.gm.PIN
	scan("play/pin", rw.call(http.MethodPost, "/play/pin", "", obj{"pin": pin}), http.StatusOK)
	late := rw.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": "Geç Kalanlar"})
	scan("play/join", late, http.StatusCreated)
	scan("play/answers", rw.answer(cl.players[0], g.sqID(st), rw.correctID(0), uuid.NewString()), http.StatusCreated)
	lateToken := decode(t, late)["data"].(obj)["player_token"].(string)
	scan("play/ping", rw.call(http.MethodPost, "/play/ping", lateToken, nil), http.StatusOK)

	// Başka telefondan dönüş: istek → host onayı → yeni belirteç; eskisi düşer.
	req := rw.call(http.MethodPost, "/play/rejoin", "", obj{"pin": pin, "team_name": "GEÇ kalanlar"})
	scan("play/rejoin", req, http.StatusCreated)
	rt := obj{"rejoin_token": decode(t, req)["data"].(obj)["rejoin_token"]}
	scan("play/rejoin/claim bekliyor", rw.call(http.MethodPost, "/play/rejoin/claim", "", rt), http.StatusOK)
	pending := data(t, rw.call(http.MethodGet, "/host/game/state", cl.host, nil), http.StatusOK)["rejoins"].([]any)
	require.Len(t, pending, 1)
	data(t, rw.call(http.MethodPost, "/host/game/rejoins/"+pending[0].(obj)["id"].(string), cl.host, obj{"approve": true}), http.StatusOK)
	back := rw.call(http.MethodPost, "/play/rejoin/claim", "", rt)
	scan("play/rejoin/claim", back, http.StatusCreated)
	errCode(t, rw.call(http.MethodGet, "/play/state", lateToken, nil), http.StatusUnauthorized, "unauthorized")
	scan("play/session", rw.call(http.MethodDelete, "/play/session", decode(t, back)["data"].(obj)["player_token"].(string), nil), http.StatusOK)

	tk := data(t, rw.call(http.MethodPost, "/host/display-tickets", cl.host, nil), http.StatusCreated)["ticket"].(string)
	claim := rw.call(http.MethodPost, "/display/claim", "", obj{"ticket": tk})
	scan("display/claim", claim, http.StatusCreated)
	scan("display/session", rw.call(http.MethodDelete, "/display/session", decode(t, claim)["data"].(obj)["display_token"].(string), nil), http.StatusOK)
}
