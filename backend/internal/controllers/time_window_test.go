package controllers_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// HTTP düzeyinde cevap penceresi testleri (PC §4.5, §4.7, E1, E7, E35). Sahte saat Game ve Access'e
// enjekte edilir; gerçek bekleme yoktur. services.FakeClock zamanlayıcıyı Advance içinde çalıştırır;
// noTimerClock ise zamanlayıcı kurmaz (yalnızca tembel kapanış).

const grace = testGraceMS * time.Millisecond

func parseTime(t *testing.T, v any) time.Time {
	t.Helper()
	s, ok := v.(string)
	require.True(t, ok, "zaman alanı dizge değil: %v", v)
	tm, err := time.Parse(time.RFC3339Nano, s)
	require.NoError(t, err)
	return tm
}

func sessionOf(st obj) obj { return st["session"].(obj) }

func (w *world) playState(tok string) obj {
	w.t.Helper()
	return data(w.t, w.call(http.MethodGet, "/play/state", tok, nil), http.StatusOK)
}

func (w *world) countTransitions(sid, action string) int64 {
	w.t.Helper()
	var n int64
	require.NoError(w.t, testDB.Model(&models.SessionTransition{}).Where("session_id = ? AND action = ?", sid, action).Count(&n).Error)
	return n
}

// E1 / PC §4.5: received_at ≤ deadline + grace kabul; +1 ms ret; karar sunucu saatiyle.
func TestTimeWindowBoundaryHTTP(t *testing.T) {
	fc := services.NewFakeClock(startTime())
	rw := buildRich(t, worldCfg{clock: fc})
	cl := rw.clients()
	g := rw.startGame(cl.host)
	g.act("show_question", nil)
	opened := fc.Now()
	st := g.act("start_timer", nil)
	sq := g.sqID(st)
	deadline := opened.Add(20 * time.Second)
	assert.True(t, deadline.Equal(parseTime(t, sessionOf(st)["deadline_at"])), "deadline sunucu saatinden")

	// Sunucu saati ve kalan süre (görsel) sunucuya göre.
	fc.Advance(7500 * time.Millisecond)
	ps := rw.playState(cl.players[0])
	assert.True(t, fc.Now().Equal(parseTime(t, ps["server_now"])))
	assert.EqualValues(t, 12500, sessionOf(ps)["remaining_ms"])

	// Tam deadline anı: kabul; accepted_at sunucu saatidir.
	fc.Advance(12500 * time.Millisecond)
	d := data(t, rw.answer(cl.players[0], sq, rw.correctID(0), uuid.NewString()), http.StatusCreated)
	assert.True(t, deadline.Equal(parseTime(t, d["accepted_at"])))
	// deadline + ANSWER_GRACE_MS sınırı: hâlâ kabul (zamanlayıcı +1 ms'de kurulu, henüz tetiklenmedi).
	fc.Advance(grace)
	ps = rw.playState(cl.players[1])
	assert.Equal(t, "answering", sessionOf(ps)["status"])
	assert.EqualValues(t, 0, sessionOf(ps)["remaining_ms"], "grace geri sayımda gösterilmez")
	assert.Equal(t, true, ps["question"].(obj)["can_answer"])
	data(t, rw.answer(cl.players[1], sq, rw.wrongID(0), uuid.NewString()), http.StatusCreated)
	// +1 ms: zamanlayıcı tetiklenir, pencere kapanır.
	fc.Advance(time.Millisecond)
	errCode(t, rw.answer(cl.players[2], sq, rw.correctID(0), uuid.NewString()), http.StatusConflict, "answer_window_closed")
	ps = rw.playState(cl.players[2])
	assert.Equal(t, "locked", sessionOf(ps)["status"])
	assert.Equal(t, false, ps["question"].(obj)["can_answer"])
	assert.EqualValues(t, 1, rw.countTransitions(g.sid, "system_deadline"))
	var tr models.SessionTransition
	require.NoError(t, testDB.Where("session_id = ? AND action = ?", g.sid, "system_deadline").Take(&tr).Error)
	require.NotNil(t, tr.ActorType)
	assert.Equal(t, models.ActorSystem, *tr.ActorType)
	// Süre dolduktan sonra gelen her geç cevap (aynı grup dahil, yeni request_id) reddedilir.
	fc.Advance(time.Hour)
	errCode(t, rw.answer(cl.players[2], sq, rw.wrongID(0), uuid.NewString()), http.StatusConflict, "answer_window_closed")
	var n int64
	require.NoError(t, testDB.Model(&models.Answer{}).Where("sq_id = ? AND voided_at IS NULL", sq).Count(&n).Error)
	assert.EqualValues(t, 2, n)
}

// PC §4.5 tembel kontrol: zamanlayıcı hiç tetiklenmese bile cevap isteği ve her okuma süresi geçen
// pencereyi kapatır (system_deadline).
func TestTimeLazyCloseWithoutTimer(t *testing.T) {
	clk := noTimerClock{services.NewFakeClock(startTime())}
	rw := buildRich(t, worldCfg{clock: clk})
	cl := rw.clients()
	g := rw.startGame(cl.host)
	g.act("show_question", nil)
	st := g.act("start_timer", nil)
	sq := g.sqID(st)

	clk.Advance(20*time.Second + grace)
	data(t, rw.answer(cl.players[0], sq, rw.correctID(0), uuid.NewString()), http.StatusCreated)
	clk.Advance(time.Millisecond)
	// Zamanlayıcı yok: kapanışı cevap isteğinin kendisi yapar.
	errCode(t, rw.answer(cl.players[1], sq, rw.correctID(0), uuid.NewString()), http.StatusConflict, "answer_window_closed")
	assert.EqualValues(t, 1, rw.countTransitions(g.sid, "system_deadline"))
	assert.Equal(t, "locked", sessionOf(g.hostState())["status"])

	// İkinci soru: kapanışı GET /play/state yapar; display ve host aynı kilitli durumu görür.
	g.absorb(g.hostState())
	g.act("reveal", nil)
	g.act("show_scoreboard", nil)
	g.act("show_question", nil)
	st = g.act("start_timer", nil)
	clk.Advance(20*time.Second + grace + time.Millisecond)
	ps := rw.playState(cl.players[0])
	assert.Equal(t, "locked", sessionOf(ps)["status"])
	assert.Equal(t, false, ps["question"].(obj)["can_answer"])
	assert.Nil(t, sessionOf(ps)["remaining_ms"])
	ds := data(t, rw.call(http.MethodGet, "/display/state", cl.display, nil), http.StatusOK)
	assert.Equal(t, "locked", sessionOf(ds)["status"])
	assert.EqualValues(t, 2, rw.countTransitions(g.sid, "system_deadline"), "okuma tek kez kapatır")

	// Üçüncü soru: host eylemi de önce tembel kontrolden geçer → add_time 409 invalid_transition (E7).
	g.absorb(g.hostState())
	g.act("reveal", nil)
	g.act("show_scoreboard", nil)
	g.act("show_question", nil)
	g.act("start_timer", nil)
	clk.Advance(20*time.Second + grace + time.Millisecond)
	// Host'un elindeki sürüm system_deadline ile eskidi: önce version_conflict, güncel sürümle invalid_transition.
	errCode(t, g.actWith("add_time", g.version, uuid.NewString(), obj{"seconds": 10}), http.StatusConflict, "version_conflict")
	assert.EqualValues(t, 3, rw.countTransitions(g.sid, "system_deadline"))
	g.absorb(g.hostState())
	errCode(t, g.actWith("add_time", g.version, uuid.NewString(), obj{"seconds": 10}), http.StatusConflict, "invalid_transition")
}

// E35 / CLAUDE.md "istemci saati hiçbir karara girmez": istemcinin Date ve benzeri başlıkları yok
// sayılır; gövdede zaman alanı gönderilirse 400 validation_failed.
func TestTimeClientClockIgnored(t *testing.T) {
	fc := services.NewFakeClock(startTime())
	rw := buildRich(t, worldCfg{clock: fc, mode: models.ModeBoth})
	cl := rw.clients()
	g := rw.startGame(cl.host)
	g.act("show_question", nil)
	opened := fc.Now()
	st := g.act("start_timer", nil)
	sq := g.sqID(st)

	lying := func(at time.Time) map[string]string {
		return map[string]string{"Date": at.UTC().Format(http.TimeFormat), "X-Client-Time": at.Format(time.RFC3339Nano),
			"X-Request-Start": "t=1", "If-Modified-Since": at.UTC().Format(http.TimeFormat)}
	}
	answerBody := func(opt string) obj { return obj{"sq_id": sq, "option_id": opt, "request_id": uuid.NewString()} }

	// Pencere içi; istemci saati "çok geç" dese de kabul, accepted_at sunucunun saati.
	fc.Advance(10 * time.Second)
	rec := rw.callH(http.MethodPost, "/play/answers", cl.players[0], answerBody(rw.correctID(0)), lying(opened.Add(24*time.Hour)))
	d := data(t, rec, http.StatusCreated)
	assert.True(t, fc.Now().Equal(parseTime(t, d["accepted_at"])))

	// Gövdede zaman alanı: bilinmeyen alan → 400 (yok sayılmaz, reddedilir).
	for _, field := range []string{"client_time", "sent_at", "received_at", "accepted_at", "deadline_at", "server_now", "timestamp"} {
		b := answerBody(rw.correctID(0))
		b[field] = opened.Format(time.RFC3339Nano)
		errCode(t, rw.call(http.MethodPost, "/play/answers", cl.players[1], b), http.StatusBadRequest, "validation_failed")
		hb := obj{"sq_id": sq, "team_id": rw.teams[1].ID, "option_id": rw.correctID(0), "request_id": uuid.NewString(), field: opened}
		errCode(t, rw.call(http.MethodPost, "/host/game/"+g.sid+"/answers", cl.host, hb), http.StatusBadRequest, "validation_failed")
		errCode(t, g.actWith("add_time", g.version, uuid.NewString(), obj{"seconds": 10, field: opened}), http.StatusBadRequest, "validation_failed")
	}

	// Pencere dışı; istemci saati "erken" dese de ret.
	fc.Advance(10*time.Second + grace + time.Millisecond)
	errCode(t, rw.callH(http.MethodPost, "/play/answers", cl.players[1], answerBody(rw.correctID(0)), lying(opened)),
		http.StatusConflict, "answer_window_closed")
	// Durum yanıtı istemci başlıklarından etkilenmez.
	ps := data(t, rw.callH(http.MethodGet, "/play/state", cl.players[1], nil, lying(opened)), http.StatusOK)
	assert.True(t, fc.Now().Equal(parseTime(t, ps["server_now"])))
	assert.Equal(t, "locked", sessionOf(ps)["status"])
}

// pause / resume / add_time sonrası pencere sınırları (PC §4.3, §4.5).
func TestTimePauseResumeAddTimeWindow(t *testing.T) {
	fc := services.NewFakeClock(startTime())
	rw := buildRich(t, worldCfg{clock: fc})
	cl := rw.clients()
	g := rw.startGame(cl.host)

	// Soru 1: pause → bekleme → add_time (paused) → resume.
	g.act("show_question", nil)
	st := g.act("start_timer", nil)
	sq := g.sqID(st)
	fc.Advance(5 * time.Second)
	st = g.act("pause", nil)
	assert.EqualValues(t, 15000, sessionOf(st)["remaining_ms"])
	assert.Nil(t, sessionOf(st)["deadline_at"])
	fc.Advance(time.Hour) // paused iken süre işlemez, tembel kapanış yok
	errCode(t, rw.answer(cl.players[0], sq, rw.correctID(0), uuid.NewString()), http.StatusConflict, "game_paused")
	ps := rw.playState(cl.players[0])
	assert.Equal(t, "paused", sessionOf(ps)["status"])
	assert.EqualValues(t, 15000, sessionOf(ps)["remaining_ms"])
	st = g.act("add_time", obj{"seconds": 10})
	assert.EqualValues(t, 25000, sessionOf(st)["remaining_ms"])
	resumed := fc.Now()
	st = g.act("resume", nil)
	deadline := resumed.Add(25 * time.Second)
	assert.True(t, deadline.Equal(parseTime(t, sessionOf(st)["deadline_at"])))
	fc.Advance(25*time.Second + grace)
	data(t, rw.answer(cl.players[0], sq, rw.correctID(0), uuid.NewString()), http.StatusCreated)
	fc.Advance(time.Millisecond)
	errCode(t, rw.answer(cl.players[1], sq, rw.correctID(0), uuid.NewString()), http.StatusConflict, "answer_window_closed")
	assert.Equal(t, "locked", sessionOf(g.hostState())["status"])

	// Soru 2: answering iken add_time eski sınırı geçersiz kılar.
	g.absorb(g.hostState())
	g.act("reveal", nil)
	g.act("show_scoreboard", nil)
	g.act("show_question", nil)
	opened := fc.Now()
	st = g.act("start_timer", nil)
	sq = g.sqID(st)
	fc.Advance(19 * time.Second)
	st = g.act("add_time", obj{"seconds": 10})
	assert.True(t, opened.Add(30*time.Second).Equal(parseTime(t, sessionOf(st)["deadline_at"])))
	fc.Advance(time.Second + grace + time.Millisecond) // eski deadline+grace+1ms: artık pencere içinde
	data(t, rw.answer(cl.players[0], sq, rw.correctID(1), uuid.NewString()), http.StatusCreated)
	fc.Advance(opened.Add(30*time.Second + grace).Sub(fc.Now())) // yeni deadline+grace
	data(t, rw.answer(cl.players[1], sq, rw.correctID(1), uuid.NewString()), http.StatusCreated)
	fc.Advance(time.Millisecond)
	errCode(t, rw.answer(cl.players[2], sq, rw.correctID(1), uuid.NewString()), http.StatusConflict, "answer_window_closed")

	// Soru 3: kalan < 500 ms iken pause reddedilir.
	g.absorb(g.hostState())
	g.act("reveal", nil)
	g.act("show_scoreboard", nil)
	g.act("show_question", nil)
	g.act("start_timer", nil)
	fc.Advance(19600 * time.Millisecond)
	errCode(t, g.actWith("pause", g.version, uuid.NewString(), nil), http.StatusConflict, "too_late_to_pause")
}

// E7 + reopen + erken close: zamanlayıcı add_time'dan önce kapattıysa add_time 409; reopen yeni
// pencere açar; host close deadline'dan önce pencereyi kapatır.
func TestTimeReopenEarlyCloseAndE7(t *testing.T) {
	fc := services.NewFakeClock(startTime())
	rw := buildRich(t, worldCfg{clock: fc})
	cl := rw.clients()
	g := rw.startGame(cl.host)
	g.act("show_question", nil)
	st := g.act("start_timer", nil)
	sq := g.sqID(st)
	fc.Advance(20*time.Second + grace + time.Millisecond)
	errCode(t, g.actWith("add_time", g.version, uuid.NewString(), obj{"seconds": 10}), http.StatusConflict, "version_conflict")
	g.absorb(g.hostState())
	errCode(t, g.actWith("add_time", g.version, uuid.NewString(), obj{"seconds": 10}), http.StatusConflict, "invalid_transition")
	reopened := fc.Now()
	st = g.act("reopen", obj{"seconds": 10})
	assert.Equal(t, "answering", sessionOf(st)["status"])
	assert.True(t, reopened.Add(10*time.Second).Equal(parseTime(t, sessionOf(st)["deadline_at"])))
	data(t, rw.answer(cl.players[0], sq, rw.correctID(0), uuid.NewString()), http.StatusCreated)
	fc.Advance(10*time.Second + grace + time.Millisecond)
	errCode(t, rw.answer(cl.players[1], sq, rw.correctID(0), uuid.NewString()), http.StatusConflict, "answer_window_closed")
	assert.EqualValues(t, 2, rw.countTransitions(g.sid, "system_deadline"))

	// Erken close: deadline gelmeden pencere kapanır; deadline_at kapanış anına çekilir.
	g.absorb(g.hostState())
	g.act("reveal", nil)
	g.act("show_scoreboard", nil)
	g.act("show_question", nil)
	st = g.act("start_timer", nil)
	sq = g.sqID(st)
	fc.Advance(5 * time.Second)
	closedAt := fc.Now()
	st = g.act("close", nil)
	assert.True(t, closedAt.Equal(parseTime(t, sessionOf(st)["deadline_at"])))
	errCode(t, rw.answer(cl.players[0], sq, rw.correctID(1), uuid.NewString()), http.StatusConflict, "answer_window_closed")
	// Kapanmış pencerenin eski zamanlayıcısı ikinci bir system_deadline yazmaz.
	fc.Advance(time.Minute)
	assert.EqualValues(t, 2, rw.countTransitions(g.sid, "system_deadline"))
}

// Host cevap girişinin pencere dışı davranışı (PC §4.6): host/both modunda answering, paused ve
// locked'ta (süre dolmuş olsa da) izinli; question_shown'da ve revealed sonrası ret; players modunda ret.
func TestTimeHostAnswerOutsideWindow(t *testing.T) {
	fc := services.NewFakeClock(startTime())
	rw := buildRich(t, worldCfg{clock: fc, mode: models.ModeBoth})
	cl := rw.clients()
	g := rw.startGame(cl.host)
	g.act("show_question", nil)
	st := g.hostState()
	sq := g.sqID(st)
	errCode(t, g.hostAnswer(0, sq, rw.correctID(0)), http.StatusConflict, "answer_window_closed")
	g.act("start_timer", nil)
	data(t, g.hostAnswer(0, sq, rw.correctID(0)), http.StatusCreated)
	g.act("pause", nil)
	data(t, g.hostAnswer(1, sq, rw.wrongID(0)), http.StatusCreated)
	g.act("resume", nil)
	fc.Advance(time.Hour) // zamanlayıcı kapatır
	errCode(t, rw.answer(cl.players[2], sq, rw.correctID(0), uuid.NewString()), http.StatusConflict, "answer_window_closed")
	a := data(t, g.hostAnswer(2, sq, rw.correctID(0)), http.StatusCreated)
	assert.Equal(t, "host", a["source"])
	g.absorb(g.hostState())
	assert.Equal(t, "locked", sessionOf(g.hostState())["status"])
	g.act("reveal", nil)
	errCode(t, g.hostAnswer(2, sq, rw.wrongID(0)), http.StatusConflict, "already_revealed")

	// Zamanlayıcısız: süre dolmuş answering'de host girişi tembel kapanıştan sonra locked'ta kabul edilir.
	clk := noTimerClock{services.NewFakeClock(startTime())}
	rw2 := buildRich(t, worldCfg{clock: clk, mode: models.ModeHost})
	cl2 := rw2.clients()
	g2 := rw2.startGame(cl2.host)
	g2.act("show_question", nil)
	st = g2.act("start_timer", nil)
	sq = g2.sqID(st)
	errCode(t, rw2.answer(cl2.players[0], sq, rw2.correctID(0), uuid.NewString()), http.StatusConflict, "answer_mode_forbids_players")
	clk.Advance(time.Hour)
	data(t, g2.hostAnswer(0, sq, rw2.correctID(0)), http.StatusCreated)
	assert.Equal(t, "locked", sessionOf(g2.hostState())["status"])
	assert.EqualValues(t, 1, rw2.countTransitions(g2.sid, "system_deadline"))

	// players modu: pencere açık olsa da host girişi 409 answer_mode_forbids_host.
	rw3 := buildRich(t, worldCfg{clock: services.NewFakeClock(startTime())})
	g3 := rw3.startGame(rw3.hostLogin())
	g3.act("show_question", nil)
	st = g3.act("start_timer", nil)
	errCode(t, g3.hostAnswer(0, g3.sqID(st), rw3.correctID(0)), http.StatusConflict, "answer_mode_forbids_host")
}
