package controllers_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sort"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// PC §5.3 L6: hata yanıtları (409/404/403/401/400) doğru cevabı, açıklamayı ya da şık
// içeriğini taşımaz; gövde yalnızca {success:false, error:<kod>} (already_answered'da ek olarak
// grubun kendi option_id'si) içerir ve önbelleğe alınmaz.

func assertCleanError(t *testing.T, rw *rich, rec *httptest.ResponseRecorder, wantStatus int, wantCode, label string) {
	t.Helper()
	errCode(t, rec, wantStatus, wantCode)
	var m map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &m))
	keys := []string{}
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	if wantCode == "already_answered" {
		assert.Equal(t, []string{"error", "option_id", "success"}, keys, label)
	} else {
		assert.Equal(t, []string{"error", "success"}, keys, label)
	}
	body := rec.Body.String()
	for _, banned := range []string{"is_correct", "correct_option_id", "explanation", rw.origName} {
		assert.NotContains(t, body, banned, label)
	}
	for _, q := range rw.qs {
		assert.Empty(t, containsAny(body, rw.secret[q.ID]), "%s: doğru şık metni/açıklama", label)
		assert.Empty(t, containsAny(body, rw.texts[q.ID]), "%s: soru/şık metni", label)
		assert.Empty(t, containsAny(body, rw.urls[q.ID]), "%s: medya URL'si", label)
	}
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"), label)
}

func TestLeakErrorBodies(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	cl := rw.clients()
	g := rw.startGame(cl.host)
	g.act("show_question", nil)
	st := g.hostState()
	sq := g.sqID(st)
	correct, wrong := rw.correctID(0), rw.wrongID(0)

	// question_shown: pencere henüz açılmadı.
	assertCleanError(t, rw, rw.answer(cl.players[0], sq, correct, uuid.NewString()), http.StatusConflict, "answer_window_closed", "question_shown")

	g.act("start_timer", nil)
	rid := uuid.NewString()
	data(t, rw.answer(cl.players[1], sq, wrong, rid), http.StatusCreated)
	// already_answered: yalnızca kendi seçimi (yanlış şık); doğru şık kimliği yok.
	rec := rw.answer(cl.players[1], sq, correct, uuid.NewString())
	assertCleanError(t, rw, rec, http.StatusConflict, "already_answered", "already_answered")
	assert.NotContains(t, rec.Body.String(), correct)
	// Başka grubun request_id'si: request_id_reused, o grubun seçimini döndürmez.
	rec = rw.answer(cl.players[2], sq, correct, rid)
	assertCleanError(t, rw, rec, http.StatusConflict, "request_id_reused", "request_id_reused")
	assert.NotContains(t, rec.Body.String(), wrong)
	// question_not_current: rastgele ve gelecek sorunun kimliği.
	assertCleanError(t, rw, rw.answer(cl.players[0], uuid.NewString(), correct, uuid.NewString()), http.StatusConflict, "question_not_current", "question_not_current")
	// Başka (gelecek) sorunun doğru şıkkı: kimlik yankılanmaz.
	futureOpt := rw.correctID(1)
	rec = rw.answer(cl.players[0], sq, futureOpt, uuid.NewString())
	assertCleanError(t, rw, rec, http.StatusConflict, "option_not_in_question", "option_not_in_question")
	assert.NotContains(t, rec.Body.String(), futureOpt)
	// Etaptan çekilmiş grup: 403 team_not_in_stage.
	require.NoError(t, testDB.Model(&models.StageTeam{}).Where("stage_id = ? AND team_id = ?", rw.stage.ID, rw.teams[2].ID).
		Update("status", models.StageTeamWithdrawn).Error)
	assertCleanError(t, rw, rw.answer(cl.players[2], sq, correct, uuid.NewString()), http.StatusForbidden, "team_not_in_stage", "team_not_in_stage")
	require.NoError(t, testDB.Model(&models.StageTeam{}).Where("stage_id = ? AND team_id = ?", rw.stage.ID, rw.teams[2].ID).
		Update("status", models.StageTeamActive).Error)
	// Gövde biçimi / bilinmeyen alan / biçimsiz request_id.
	assertCleanError(t, rw, rw.call(http.MethodPost, "/play/answers", cl.players[0], obj{"sq_id": sq, "option_id": correct, "request_id": uuid.NewString(), "is_correct": true}),
		http.StatusBadRequest, "validation_failed", "unknown field")
	assertCleanError(t, rw, rw.answer(cl.players[0], sq, correct, "x"), http.StatusBadRequest, "invalid_request_id", "invalid_request_id")
	assertCleanError(t, rw, rw.call(http.MethodGet, "/play/state?lang=de", cl.players[0], nil), http.StatusBadRequest, "unsupported_locale", "unsupported_locale")

	g.act("pause", nil)
	assertCleanError(t, rw, rw.answer(cl.players[0], sq, correct, uuid.NewString()), http.StatusConflict, "game_paused", "game_paused")
	g.act("resume", nil)
	g.act("close", nil)
	assertCleanError(t, rw, rw.answer(cl.players[0], sq, correct, uuid.NewString()), http.StatusConflict, "answer_window_closed", "locked")

	// Kimlik/rol hataları: 401, 403; başka yarışmanın oturumu 404.
	assertCleanError(t, rw, rw.call(http.MethodGet, "/play/state", "", nil), http.StatusUnauthorized, "unauthorized", "play 401")
	assertCleanError(t, rw, rw.call(http.MethodGet, "/display/state", "sdk_yok", nil), http.StatusUnauthorized, "unauthorized", "display 401")
	assertCleanError(t, rw, rw.call(http.MethodGet, "/display/state", cl.players[0], nil), http.StatusForbidden, "forbidden", "display 403")
	assertCleanError(t, rw, rw.call(http.MethodGet, "/play/state", cl.display, nil), http.StatusForbidden, "forbidden", "play 403")
	assertCleanError(t, rw, rw.call(http.MethodGet, "/host/game/state", cl.players[0], nil), http.StatusForbidden, "forbidden", "host 403")
	assertCleanError(t, rw, rw.call(http.MethodGet, "/host/game/"+uuid.NewString()+"/score-events", cl.host, nil), http.StatusNotFound, "not_found", "host 404")
	// Host eylem hataları (409): gövde durum taşımaz.
	assertCleanError(t, rw, g.actWith("reveal", g.version-1, uuid.NewString(), nil), http.StatusConflict, "version_conflict", "version_conflict")
	assertCleanError(t, rw, g.actWith("start_timer", g.version, uuid.NewString(), nil), http.StatusConflict, "invalid_transition", "invalid_transition")

	// reveal sonrası geç cevap: answer_window_closed (doğru cevap yanıtla birlikte gelmez).
	g.act("reveal", nil)
	assertCleanError(t, rw, rw.answer(cl.players[0], sq, correct, uuid.NewString()), http.StatusConflict, "answer_window_closed", "revealed")
}
