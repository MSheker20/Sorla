package controllers_test

import (
	"log/slog"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// PC §5.3 L7 + PC §5.2 "Loglar": slog çıktısı (istek logu dahil, Debug seviyesinde) belleğe
// yönlendirilir; tam oyun akışı, players_disabled akışı, hata yolları, PIN denemeleri ve kod
// döndürme boyunca loglarda doğru şık kimliği/metni (her dilde), açıklama, `is_correct` /
// `correct_option_id` anahtarları, host PIN'i, belirteçler ve grup kodları geçmemelidir.
func TestLeakLogs(t *testing.T) {
	buf := &syncBuffer{}
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(prev) })

	rw := buildRich(t, worldCfg{requestLog: true})
	const wrongPIN = "739154"
	var banned []string
	codes := []string{}
	for _, tm := range rw.teams {
		codes = append(codes, tm.JoinCode)
	}

	// PIN denemeleri: yanlış ve doğru PIN loglanmaz.
	errCode(t, rw.call(http.MethodPost, "/host/sessions", "", obj{"competition_id": rw.comp.ID, "pin": wrongPIN}), http.StatusUnauthorized, "invalid_pin")
	cl := rw.clients()
	// Başarısız kod girişleri (biçimsiz/bilinmeyen) loglanır ama kod loglanmaz.
	errCode(t, rw.call(http.MethodPost, "/play/join", "", obj{"code": "ZZZZ-YYYY"}), http.StatusNotFound, "invalid_code")
	runMainLeakFlow(t, rw, cl, nil)

	// Hata yolları (409/400) ve kod döndürme.
	rw2 := buildRich(t, worldCfg{requestLog: true})
	for _, tm := range rw2.teams {
		codes = append(codes, tm.JoinCode)
	}
	cl2 := rw2.clients()
	g := rw2.startGame(cl2.host)
	g.act("show_question", nil)
	st := g.act("start_timer", nil)
	sq := g.sqID(st)
	data(t, rw2.answer(cl2.players[0], sq, rw2.wrongID(0), uuid.NewString()), http.StatusCreated)
	errCode(t, rw2.answer(cl2.players[0], sq, rw2.correctID(0), uuid.NewString()), http.StatusConflict, "already_answered")
	errCode(t, rw2.answer(cl2.players[1], sq, rw2.correctID(1), uuid.NewString()), http.StatusConflict, "option_not_in_question")
	errCode(t, rw2.call(http.MethodPost, "/play/answers", cl2.players[1], `{"sq_id":"`+sq+`","option_id":"`+rw2.correctID(0)+`","request_id":"`+uuid.NewString()+`","is_correct":true}`),
		http.StatusBadRequest, "validation_failed")
	g.act("close", nil)
	errCode(t, rw2.answer(cl2.players[1], sq, rw2.correctID(0), uuid.NewString()), http.StatusConflict, "answer_window_closed")
	g.act("reveal", nil)
	rot := data(t, rw2.call(http.MethodPost, "/host/teams/"+rw2.teams[2].ID.String()+"/rotate-code", cl2.host, nil), http.StatusOK)
	newCode, _ := rot["join_code"].(string)
	require.Len(t, newCode, 8)
	codes = append(codes, newCode)
	// Yazdırma ucu kodları yanıtta taşır; istek loguna girmemeli (aşağıdaki tarama kapsar).
	cardsRec := rw2.call(http.MethodGet, "/host/team-cards", cl2.host, nil)
	require.Equal(t, http.StatusOK, cardsRec.Code)
	require.Contains(t, cardsRec.Body.String(), rw2.teams[0].JoinCode, "pozitif kontrol: uç kodları döner")
	g.act("abort", obj{"confirm": "ABORT"})

	logs := buf.String()
	// Pozitif kontrol: istek logu gerçekten yakalandı.
	require.Greater(t, strings.Count(logs, `"msg":"request"`), 30, "istek logu yakalanmadı")
	assert.Contains(t, logs, "/api/v1/play/answers")

	banned = append(banned, `is_correct`, `correct_option_id`, testPIN, wrongPIN, rw.origName, rw2.origName)
	banned = append(banned, cl.host, cl.display, cl2.host, cl2.display)
	banned = append(banned, cl.players...)
	banned = append(banned, cl2.players...)
	banned = append(banned, codes...)
	for _, w := range []*rich{rw, rw2} {
		for j, q := range w.qs {
			banned = append(banned, w.secret[q.ID]...) // doğru şık metinleri (tr/en) + açıklamalar (tr/en)
			banned = append(banned, w.correctID(j))
		}
	}
	for _, hit := range containsAny(logs, banned) {
		t.Errorf("log çıktısında yasak değer: %q", hit)
	}
	// Belirteç önekleri de geçmemeli (başka bir belirteç türü sızsa bile yakalanır).
	for _, prefix := range []string{"shk_", "spk_", "sdk_"} {
		assert.NotContains(t, logs, prefix, "log çıktısında belirteç öneki")
	}
}
