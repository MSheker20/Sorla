package controllers_test

import (
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Stüdyo uçları (PC §8.3–§8.5): quiz, hazır grup, soru, oynanabilirlik ve oyun açma; açık giriş
// (PIN + grup adı) ve bilet akışları. Gerçek test veritabanı + HTTP üzerinden.

type studioEnv struct {
	*world
	tok string
}

func newStudioEnv(t *testing.T) *studioEnv {
	t.Helper()
	w := newWorld(t)
	return &studioEnv{world: w, tok: w.adminToken()}
}

func (s *studioEnv) do(method, path string, body any) *httptest.ResponseRecorder {
	s.t.Helper()
	return s.call(method, path, s.tok, body)
}

func (s *studioEnv) ok(method, path string, body any, status int) obj {
	s.t.Helper()
	return data(s.t, s.do(method, path, body), status)
}

func (s *studioEnv) fail(method, path string, body any, status int, code string) {
	s.t.Helper()
	errCode(s.t, s.do(method, path, body), status, code)
}

func quizBody(extra obj) obj {
	b := obj{"title": obj{"tr": "Bilgi Yarışması", "en": "Quiz"}, "content_locales": []string{"tr", "en"}, "default_locale": "tr"}
	for k, v := range extra {
		b[k] = v
	}
	return b
}

func (s *studioEnv) newQuiz(extra obj) string {
	s.t.Helper()
	return s.ok(http.MethodPost, "/quizzes", quizBody(extra), http.StatusCreated)["id"].(string)
}

func (s *studioEnv) newTeam(competitionID, name string, extra obj) obj {
	s.t.Helper()
	b := obj{"name": obj{"tr": name}}
	for k, v := range extra {
		b[k] = v
	}
	return s.ok(http.MethodPost, "/competitions/"+competitionID+"/teams", b, http.StatusCreated)
}

func qBody(text string, correct int, n int) obj {
	opts := make([]obj, n)
	for i := range opts {
		opts[i] = obj{"text": obj{"tr": fmt.Sprintf("Şık %d", i)}, "is_correct": i == correct}
	}
	return obj{"text": obj{"tr": text}, "options": opts}
}

func (s *studioEnv) newQuestion(quizID, text string) obj {
	s.t.Helper()
	return s.ok(http.MethodPost, "/quizzes/"+quizID+"/questions", qBody(text, 0, 3), http.StatusCreated)
}

// openGame quiz'den oyun açar ve {game, host_token} döner.
func (s *studioEnv) openGame(quizID string, body obj) obj {
	s.t.Helper()
	if body["request_id"] == nil {
		body["request_id"] = uuid.NewString()
	}
	return s.ok(http.MethodPost, "/quizzes/"+quizID+"/games", body, http.StatusCreated)
}

func ids(items any, key string) []string {
	var out []string
	for _, it := range items.([]any) {
		out = append(out, it.(obj)[key].(string))
	}
	return out
}

func listData(t *testing.T, rec *httptest.ResponseRecorder) []any {
	t.Helper()
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	m := decode(t, rec)
	require.Equal(t, true, m["success"])
	l, _ := m["data"].([]any)
	return l
}

func TestStudioRoutesRegisteredAsAdmin(t *testing.T) {
	s := newStudioEnv(t)
	want := []string{
		"GET /api/v1/competitions", "POST /api/v1/competitions", "GET /api/v1/competitions/:id",
		"PATCH /api/v1/competitions/:id", "DELETE /api/v1/competitions/:id", "GET /api/v1/competitions/:id/stages", "PUT /api/v1/competitions/:id/stages",
		"GET /api/v1/quizzes", "POST /api/v1/quizzes", "GET /api/v1/quizzes/:id", "PATCH /api/v1/quizzes/:id", "DELETE /api/v1/quizzes/:id",
		"GET /api/v1/quizzes/:id/readiness", "GET /api/v1/quizzes/:id/games", "POST /api/v1/quizzes/:id/games",
		"POST /api/v1/demo", "DELETE /api/v1/demo", "GET /api/v1/games", "GET /api/v1/games/:id", "POST /api/v1/games/:id/host-sessions", "GET /api/v1/games/:id/host-sessions",
		"DELETE /api/v1/games/:id/host-sessions/:hsId", "POST /api/v1/games/:id/finish", "POST /api/v1/games/:id/sessions/current/abort",
		"DELETE /api/v1/games/:id", "GET /api/v1/games/:id/sessions", "GET /api/v1/scoring-rules",
		"GET /api/v1/competitions/:id/readiness", "GET /api/v1/competitions/:id/games", "POST /api/v1/competitions/:id/games",
		"GET /api/v1/competitions/:id/teams", "POST /api/v1/competitions/:id/teams/import", "GET /api/v1/competitions/:id/teams/import-template.xlsx", "POST /api/v1/competitions/:id/teams", "PUT /api/v1/competitions/:id/teams/order",
		"PATCH /api/v1/competition-teams/:id", "DELETE /api/v1/competition-teams/:id", "POST /api/v1/competition-teams/:id/rotate-code",
		"GET /api/v1/quizzes/:id/questions", "POST /api/v1/quizzes/:id/questions", "PUT /api/v1/quizzes/:id/questions/order", "PATCH /api/v1/quizzes/:id/questions", "POST /api/v1/quizzes/:id/questions/:questionId/restore",
		"GET /api/v1/questions/:id", "PUT /api/v1/questions/:id", "DELETE /api/v1/questions/:id", "POST /api/v1/questions/:id/duplicate",
		"POST /api/v1/quizzes/:id/questions/import", "GET /api/v1/quizzes/:id/import-template.xlsx", "GET /api/v1/games/:id/results", "GET /api/v1/games/:id/summary",
		"GET /api/v1/games/:id/results.xlsx", "GET /api/v1/quizzes/:id/slides", "POST /api/v1/quizzes/:id/slides",
		"PUT /api/v1/slides/:id", "DELETE /api/v1/slides/:id",
	}
	got := map[string]string{}
	for _, ri := range s.routes {
		got[ri.Method+" "+ri.Path] = ri.Auth
	}
	for _, k := range want {
		assert.Equal(t, "admin", got[k], k)
	}
	for k := range got {
		if strings.Contains(k, "/host/") {
			continue
		}
		for _, gone := range []string{"/stages/", "/clone", "/host-pin", "/host/team-cards", "/display-keys", "/host/sessions\x00"} {
			assert.NotContains(t, k, gone)
		}
	}
	assert.NotContains(t, got, "POST /api/v1/host/sessions", "PIN'li host girişi kaldırıldı")
}

// Quiz → hazır grup → soru → oynanabilirlik → oyun açma (tek transaction), tekrar ve çakışma.
func TestStudioQuizToGameHTTP(t *testing.T) {
	s := newStudioEnv(t)
	s.fastLimit = true
	s.fail(http.MethodPost, "/quizzes", obj{"title": obj{"en": "x"}, "content_locales": []string{"tr", "en"}, "default_locale": "tr"},
		http.StatusBadRequest, "missing_default_locale")
	s.fail(http.MethodPost, "/quizzes", quizBody(obj{"extra": 1}), http.StatusBadRequest, "validation_failed")
	qid := s.newQuiz(nil)
	s.fail(http.MethodPost, "/quizzes", quizBody(obj{"default_join_mode": "open"}), http.StatusBadRequest, "validation_failed")
	s.fail(http.MethodPatch, "/quizzes/"+qid, obj{"default_join_mode": "open"}, http.StatusBadRequest, "validation_failed")

	// Boş quiz oynanamaz.
	r := s.ok(http.MethodGet, "/quizzes/"+qid+"/readiness", nil, http.StatusOK)
	assert.Equal(t, false, r["ready"])
	assert.NotEmpty(t, r["problems"])
	s.fail(http.MethodPost, "/quizzes/"+qid+"/games", obj{"request_id": uuid.NewString()},
		http.StatusUnprocessableEntity, "quiz_not_ready")

	cid := s.ok("POST", "/competitions", quizBody(nil), 201)["id"].(string)
	var teamIDs []string
	for i := 0; i < 3; i++ {
		tm := s.newTeam(cid, fmt.Sprintf("Grup %d", i+1), nil)
		require.Len(t, tm["join_code"], 8, "stüdyo grup kodunu görür")
		teamIDs = append(teamIDs, tm["id"].(string))
	}
	for i := 0; i < 4; i++ {
		s.newQuestion(qid, fmt.Sprintf("Soru %d", i+1))
	}
	r = s.ok(http.MethodGet, "/quizzes/"+qid+"/readiness", nil, http.StatusOK)
	assert.Equal(t, true, r["ready"], "%v", r)
	assert.Len(t, listData(t, s.do(http.MethodGet, "/quizzes/"+qid+"/questions", nil)), 4)

	rid := uuid.NewString()
	ordered := []string{teamIDs[2], teamIDs[0], teamIDs[1]}
	teamPath := "/competitions/" + cid + "/teams"
	assert.Equal(t, ordered, ids(listData(t, s.do("PUT", teamPath+"/order", obj{"team_ids": ordered})), "id"))
	assert.Equal(t, ordered, ids(listData(t, s.do("GET", teamPath, nil)), "id"))
	body := obj{"team_ids": teamIDs[:2], "request_id": rid}
	listData(t, s.do("PUT", "/competitions/"+cid+"/stages", obj{"stages": []obj{
		{"quiz_id": qid, "title": obj{"tr": "Ön eleme"}, "question_count": 2, "advance_count": 2},
		{"quiz_id": qid, "title": obj{"tr": "Final"}, "question_count": 2},
	}}))
	res := s.ok(http.MethodPost, "/competitions/"+cid+"/games", body, http.StatusCreated)
	game := res["game"].(obj)
	gid := game["id"].(string)
	assert.Equal(t, "teams", game["join_mode"])
	assert.Nil(t, game["pin"])
	hostTok, _ := res["host_token"].(string)
	require.True(t, strings.HasPrefix(hostTok, "shk_"))
	added := data(t, s.call("POST", "/host/game/teams", hostTok, obj{"competition_team_id": teamIDs[2]}), 201)
	assert.Equal(t, teamIDs[2], added["competition_team_id"])

	// Aynı request_id: aynı oyun, 200, token yok.
	again := s.ok(http.MethodPost, "/competitions/"+cid+"/games", body, http.StatusOK)
	assert.Equal(t, gid, again["game"].(obj)["id"])
	assert.Nil(t, again["host_token"])
	// Açık oyun varken ikinci oyun: 409 game_open (+ game_id).
	rec := s.do(http.MethodPost, "/competitions/"+cid+"/games", obj{"request_id": uuid.NewString()})
	errCode(t, rec, http.StatusConflict, "game_open")
	assert.Equal(t, gid, decode(t, rec)["game_id"])

	// Oyun anlık kopyadır: quiz'e yeni soru eklemek oyunu değiştirmez.
	s.newQuestion(qid, "Sonradan eklenen")
	detail := s.ok(http.MethodGet, "/games/"+gid, nil, http.StatusOK)
	stages := detail["stages"].([]any)
	require.Len(t, stages, 2)
	assert.EqualValues(t, 2, stages[0].(obj)["question_count"])
	assert.EqualValues(t, 3, detail["team_count"])
	assert.NotNil(t, detail["open_session_id"], "ilk etabın oturumu lobby açılır")

	// Host token'ı bu oyunu yönetir; admin JWT host uçlarına giremez.
	hg := data(t, s.call(http.MethodGet, "/host/game", hostTok, nil), http.StatusOK)
	assert.Equal(t, gid, hg["game"].(obj)["id"])
	errCode(t, s.call(http.MethodGet, "/host/game", s.tok, nil), http.StatusForbidden, "forbidden")
	// Stüdyodan ek host oturumu ("Host paneline git").
	hs := s.ok(http.MethodPost, "/games/"+gid+"/host-sessions", obj{"label": "pc"}, http.StatusCreated)
	require.True(t, strings.HasPrefix(hs["host_token"].(string), "shk_"))
	assert.Len(t, listData(t, s.do(http.MethodGet, "/games/"+gid+"/host-sessions", nil)), 2)

	// Quiz düzenlenebilir kalır; açık oturum varken oyun bitirilemez.
	s.ok(http.MethodPatch, "/quizzes/"+qid, obj{"title": obj{"tr": "Yeni ad"}}, http.StatusOK)
	s.fail(http.MethodPost, "/games/"+gid+"/finish", nil, http.StatusConflict, "session_open")
	// abort_session: açık oturum kapanır ve oyun aynı istekte biter.
	fin := s.ok(http.MethodPost, "/games/"+gid+"/finish", obj{"abort_session": true}, http.StatusOK)
	assert.Equal(t, "finished", fin["status"])
	// Host token'ı bitişten sonra 24 saat okunabilir kalır (PC §4.9); telefon bileti ve yeni oturum açılamaz, projeksiyon açılabilir.
	assert.Equal(t, "finished", data(t, s.call(http.MethodGet, "/host/game", hostTok, nil), http.StatusOK)["game"].(obj)["status"])
	errCode(t, s.call(http.MethodPost, "/host/pairing-tickets", hostTok, nil), http.StatusConflict, "game_finished")
	ticket := data(t, s.call(http.MethodPost, "/host/display-tickets", hostTok, nil), http.StatusCreated)["ticket"]
	data(t, s.call(http.MethodPost, "/display/claim", "", obj{"ticket": ticket}), http.StatusCreated)
	s.fail(http.MethodPost, "/games/"+gid+"/host-sessions", nil, http.StatusConflict, "game_finished")
	games := listData(t, s.do(http.MethodGet, "/competitions/"+cid+"/games", nil))
	require.Len(t, games, 1)
	// Anasayfa: hesabın açık ve biten oyunları (hesap yalıtımı: tenant_test).
	home := s.ok(http.MethodGet, "/games", nil, http.StatusOK)
	assert.Contains(t, ids(home["finished"], "id"), gid)
	assert.NotContains(t, ids(home["open"], "id"), gid)
	// Bitince yeni oyun açılabilir.
	s.ok("POST", "/competitions/"+cid+"/games", obj{"request_id": uuid.NewString()}, 201)
}

// Açık giriş: oyun PIN'i + grup adı; ad Türkçe kurallı benzersiz, bitince PIN geçersiz.
func TestOpenJoinByPINHTTP(t *testing.T) {
	s := newStudioEnv(t)
	qid := s.newQuiz(nil)
	for i := 0; i < 2; i++ {
		s.newQuestion(qid, fmt.Sprintf("GIZLI-SORU-%d", i))
	}
	res := s.openGame(qid, obj{})
	game := res["game"].(obj)
	pin, _ := game["pin"].(string)
	require.Regexp(t, `^[1-9][0-9]{5}$`, pin)
	host := res["host_token"].(string)
	hg := data(t, s.call(http.MethodGet, "/host/game", host, nil), http.StatusOK)["game"].(obj)
	assert.Equal(t, pin, hg["pin"])
	assert.Equal(t, "https://sorla.test/play#p="+pin, hg["join_url"])

	p := data(t, s.call(http.MethodPost, "/play/pin", "", obj{"pin": pin[:3] + " " + pin[3:]}), http.StatusOK)
	assert.Equal(t, game["id"], p["game_id"])
	errCode(t, s.call(http.MethodPost, "/play/pin", "", obj{"pin": "912345"}), http.StatusNotFound, "invalid_pin")

	j := data(t, s.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": "  İzmir   Kartalları "}), http.StatusCreated)
	tok := j["player_token"].(string)
	require.True(t, strings.HasPrefix(tok, "spk_"))
	assert.Equal(t, obj{"text": "İzmir Kartalları", "locale": "tr"}, j["team"].(obj)["name"])
	errCode(t, s.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": "izmir kartalları"}), http.StatusConflict, "team_name_taken")
	errCode(t, s.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": "a\nb"}), http.StatusBadRequest, "validation_failed")
	errCode(t, s.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": "x", "code": "ABCDEFGH"}), http.StatusBadRequest, "validation_failed")
	data(t, s.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": "Ankara"}), http.StatusCreated)

	// L2b: play soru metnini hiçbir durumda almaz.
	g := (&gameCtx{w: s.world, host: host})
	g.absorb(data(t, s.call(http.MethodGet, "/host/game/state", host, nil), http.StatusOK))
	g.act("show_question", nil)
	st := s.call(http.MethodGet, "/play/state", tok, nil)
	require.Equal(t, http.StatusOK, st.Code)
	assert.NotContains(t, st.Body.String(), "GIZLI-SORU")
	assert.NotContains(t, st.Body.String(), "Şık ")
	// Oyun açıkken de katılım sürer (soru gösterilirken).
	data(t, s.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": "Bursa"}), http.StatusCreated)

	// Oturum açıkken stüdyo oyunu onaysız bitiremez; host sonuçsuz kapatabilir, açılmış soru yokken sonuç gösteremez.
	s.fail(http.MethodPost, "/games/"+game["id"].(string)+"/finish", nil, http.StatusConflict, "session_open")
	errCode(t, s.call(http.MethodPost, "/host/game/finish", host, obj{}), http.StatusBadRequest, "validation_failed")
	errCode(t, s.call(http.MethodPost, "/host/game/finish", host, obj{"results": true}), http.StatusConflict, "no_scored_questions")
	assert.Contains(t, ids(s.ok(http.MethodGet, "/games", nil, http.StatusOK)["open"], "id"), game["id"])
	s.ok(http.MethodPost, "/games/"+game["id"].(string)+"/sessions/current/abort", obj{"confirm": "ABORT"}, http.StatusOK)
	data(t, s.call(http.MethodPost, "/host/game/finish", host, obj{"results": false}), http.StatusOK)
	errCode(t, s.call(http.MethodPost, "/host/game/finish", host, obj{"results": false}), http.StatusConflict, "invalid_status")
	errCode(t, s.call(http.MethodPost, "/play/pin", "", obj{"pin": pin}), http.StatusNotFound, "invalid_pin")
	// Player token'ı bitişten sonra 24 saat sonuç görmek için geçerlidir (PC §4.10).
	assert.Equal(t, "aborted", data(t, s.call(http.MethodGet, "/play/state", tok, nil), http.StatusOK)["session"].(obj)["status"])
	errCode(t, s.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": "Geç"}), http.StatusNotFound, "invalid_pin")
}

// PIN kaba kuvvet sınırı: IP başına 10 dakikada 50 başarısız deneme sonrası 429 (doğru PIN de).
func TestPINRateLimit(t *testing.T) {
	s := newStudioEnv(t)
	qid := s.newQuiz(nil)
	s.newQuestion(qid, "S")
	pin := s.openGame(qid, obj{})["game"].(obj)["pin"].(string)
	wrong := "100000"
	if pin == wrong {
		wrong = "100001"
	}
	errCode(t, s.call(http.MethodPost, "/play/pin", "", obj{"pin": "12"}), http.StatusNotFound, "invalid_pin") // biçimsiz: sayılmaz
	// Eşzamanlı denemeler de tam 50 tahmin hakkı kullanır.
	var guesses, blocked atomic.Int32
	var wg sync.WaitGroup
	for i := range 80 {
		wg.Go(func() {
			path, body := "/play/pin", obj{"pin": wrong}
			if i%2 == 0 {
				path, body = "/play/join", obj{"pin": wrong, "team_name": "X"}
			}
			switch s.call(http.MethodPost, path, "", body).Code {
			case http.StatusNotFound:
				guesses.Add(1)
			case http.StatusTooManyRequests:
				blocked.Add(1)
			}
		})
	}
	wg.Wait()
	assert.EqualValues(t, 50, guesses.Load())
	assert.EqualValues(t, 30, blocked.Load())
	for _, rec := range []*httptest.ResponseRecorder{
		s.call(http.MethodPost, "/play/pin", "", obj{"pin": pin}),
		s.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": "Y"}),
	} {
		errCode(t, rec, http.StatusTooManyRequests, "rate_limited")
		assert.NotEmpty(t, rec.Header().Get("Retry-After"))
	}
	// PIN ve kod sayaçları ayrıdır: kod girişi engellenmez.
	data(t, s.call(http.MethodPost, "/play/join", "", obj{"code": s.codes[0]}), http.StatusCreated)
}

// Telefon eşleştirme: host bileti tek kullanımlıktır ve aynı oyuna yeni host oturumu açar.
func TestHostPairingTicketHTTP(t *testing.T) {
	w := newWorld(t)
	host := w.hostLogin()
	d := data(t, w.call(http.MethodPost, "/host/pairing-tickets", host, nil), http.StatusCreated)
	ticket := d["ticket"].(string)
	require.True(t, strings.HasPrefix(ticket, "stk_"))
	assert.Equal(t, "https://sorla.test/host/pair#t="+ticket, d["pair_url"])
	p := data(t, w.call(http.MethodPost, "/host/pair", "", obj{"ticket": ticket, "label": "telefon"}), http.StatusCreated)
	phone := p["host_token"].(string)
	assert.Equal(t, w.gm.ID.String(), p["game_id"])
	errCode(t, w.call(http.MethodPost, "/host/pair", "", obj{"ticket": ticket}), http.StatusUnauthorized, "invalid_ticket")
	// Display bileti host eşleştirmede geçmez.
	dt := data(t, w.call(http.MethodPost, "/host/display-tickets", host, nil), http.StatusCreated)["ticket"].(string)
	errCode(t, w.call(http.MethodPost, "/host/pair", "", obj{"ticket": dt}), http.StatusUnauthorized, "invalid_ticket")

	// İki kumanda: aynı from_version ile iki eylemden biri version_conflict alır.
	st := data(t, w.call(http.MethodGet, "/host/game/state", phone, nil), http.StatusOK)
	devices := st["host_devices"].([]any)
	assert.Len(t, devices, 2)
	g := w.startGame(host)
	stale := g.version
	a := data(t, g.actWith("show_question", stale, uuid.NewString(), nil), http.StatusOK)
	assert.Equal(t, true, a["applied"])
	// Aynı eylem eski sürümle: uygulanmaz ama hata da değildir (çift basış); son geçiş kimin yaptığını söyler.
	b := data(t, g.withHost(phone).actWith("show_question", stale, uuid.NewString(), nil), http.StatusOK)
	assert.Equal(t, false, b["applied"])
	assert.Equal(t, "tablet", b["last_transition"].(obj)["host_session_label"])
	// Farklı eylem eski sürümle: 409 version_conflict.
	errCode(t, g.withHost(phone).actWith("start_timer", stale, uuid.NewString(), nil), http.StatusConflict, "version_conflict")

	// Bir cihaz diğerini çıkarır: telefon bilgisayarın oturumunu kapatır, bilgisayarın token'ı geçersizdir.
	var pcID string
	for _, d := range listData(t, w.call(http.MethodGet, "/host/sessions", phone, nil)) {
		if d.(obj)["is_self"] == false {
			pcID = d.(obj)["id"].(string)
		}
	}
	require.NotEmpty(t, pcID)
	data(t, w.call(http.MethodDelete, "/host/sessions/"+pcID, phone, nil), http.StatusOK)
	errCode(t, w.call(http.MethodGet, "/host/game/state", host, nil), http.StatusUnauthorized, "unauthorized")
	assert.Len(t, listData(t, w.call(http.MethodGet, "/host/sessions", phone, nil)), 1)
}

// newStudioEnvAt hız sınırlayıcısı verilen saatle çalışan boş bir stüdyo ortamı kurar (dünya oyunu yok).
func newStudioEnvAt(t *testing.T, now func() time.Time) *studioEnv {
	t.Helper()
	w := &world{t: t, opts: map[uuid.UUID][]models.GameOption{}, expl: map[uuid.UUID]string{}}
	w.mount(repository.New(testDB), nil, middleware.NewLimiter(now), false)
	return &studioEnv{world: w, tok: w.adminToken()}
}

func (s *studioEnv) openPINGame() string {
	s.t.Helper()
	qid := s.newQuiz(nil)
	s.newQuestion(qid, "S")
	return s.openGame(qid, obj{})["game"].(obj)["pin"].(string)
}

// PC §9.4: /play/pin ve /play/join IP başına ayrı kovadır (joinBurst istek, sonra saniyede joinRate);
// 10 dakikada 50 başarısız denemede 10 dakika kilit, süre bitince doğru PIN yeniden kabul edilir.
func TestPINRequestLimitAndLockExpiry(t *testing.T) {
	const joinBurst = 300 // play.go joinBurst
	now := time.Now()
	s := newStudioEnvAt(t, func() time.Time { return now })
	pin := s.openPINGame()

	for i := 0; i < joinBurst; i++ {
		data(t, s.call(http.MethodPost, "/play/pin", "", obj{"pin": pin}), http.StatusOK)
	}
	rec := s.call(http.MethodPost, "/play/pin", "", obj{"pin": pin})
	errCode(t, rec, http.StatusTooManyRequests, "rate_limited")
	assert.NotEmpty(t, rec.Header().Get("Retry-After"))
	// Katılım kendi kovasındadır: dolu PIN kovası okul ağındaki katılımı kesmez.
	data(t, s.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": "Z"}), http.StatusCreated)
	now = now.Add(time.Minute)
	data(t, s.call(http.MethodPost, "/play/pin", "", obj{"pin": pin}), http.StatusOK)

	for i := 0; i < 50; i++ {
		errCode(t, s.call(http.MethodPost, "/play/pin", "", obj{"pin": "912345"}), http.StatusNotFound, "invalid_pin")
	}
	errCode(t, s.call(http.MethodPost, "/play/pin", "", obj{"pin": pin}), http.StatusTooManyRequests, "rate_limited")
	now = now.Add(2*time.Minute - time.Second)
	errCode(t, s.call(http.MethodPost, "/play/pin", "", obj{"pin": pin}), http.StatusTooManyRequests, "rate_limited")
	now = now.Add(2 * time.Second)
	data(t, s.call(http.MethodPost, "/play/pin", "", obj{"pin": pin}), http.StatusOK)
	data(t, s.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": "A"}), http.StatusCreated)
}

// PC §9.4: sistem genelinde dakikada 300 başarısız PIN denemesi aşılınca warn logu (yalnız sayılar).
// Denemeler 7 IP'ye dağılır; hiçbiri IP sınırına (joinBurst istek, 50 hata) takılmaz.
func TestPINGlobalFailureWarnLog(t *testing.T) {
	buf := &syncBuffer{}
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(prev) })
	now := time.Now()
	s := newStudioEnvAt(t, func() time.Time { return now })
	pin := s.openPINGame()

	fail := func(ip int) {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/play/pin", strings.NewReader(`{"pin":"912345"}`))
		req.Header.Set("Content-Type", "application/json")
		req.RemoteAddr = fmt.Sprintf("198.51.100.%d:4321", ip)
		rec := httptest.NewRecorder()
		s.r.ServeHTTP(rec, req)
		errCode(t, rec, http.StatusNotFound, "invalid_pin")
	}
	const warn = "join failures above threshold"
	for ip := 1; ip <= 6; ip++ {
		for i := 0; i < 43; i++ {
			fail(ip)
		}
	}
	require.NotContains(t, buf.String(), warn, "258 hata eşiğin altında")
	for i := 0; i < 42; i++ {
		fail(7)
	}
	require.NotContains(t, buf.String(), warn, "tam 300 hata eşiği aşmaz")
	fail(7)
	logs := buf.String()
	assert.Contains(t, logs, warn)
	assert.Contains(t, logs, `"per_minute":301`)
	assert.NotContains(t, logs, "198.51.100", "IP loglanmaz")
	assert.NotContains(t, logs, pin)
	assert.NotContains(t, logs, "912345", "PIN denemesi loglanmaz")
}

// Hazır grup oyununda host oyun grubunu ekler/çıkarır ve etap planı iki etapla oynanır.
func TestTwoStageGameViaCompetitionEndpoints(t *testing.T) {
	s := newStudioEnv(t)
	s.fastLimit = true
	qid := s.newQuiz(nil)
	cid := s.ok("POST", "/competitions", quizBody(nil), 201)["id"].(string)
	var teamIDs, codes []string
	for i := 0; i < 3; i++ {
		tm := s.newTeam(cid, fmt.Sprintf("T%d", i+1), nil)
		teamIDs = append(teamIDs, tm["id"].(string))
		codes = append(codes, tm["join_code"].(string))
	}
	for i := 0; i < 2; i++ {
		s.newQuestion(qid, fmt.Sprintf("Q%d", i+1))
	}
	listData(t, s.do("PUT", "/competitions/"+cid+"/stages", obj{"stages": []obj{
		{"quiz_id": qid, "title": obj{"tr": "Etap 1"}, "question_count": 1, "advance_count": 2},
		{"quiz_id": qid, "title": obj{"tr": "Etap 2"}, "question_count": 1},
	}}))
	res := s.ok("POST", "/competitions/"+cid+"/games", obj{"team_ids": teamIDs, "request_id": uuid.NewString()}, 201)
	host := res["host_token"].(string)
	var players []string
	for _, c := range codes {
		players = append(players, data(t, s.call(http.MethodPost, "/play/join", "", obj{"code": c}), http.StatusCreated)["player_token"].(string))
	}
	g := &gameCtx{w: s.world, host: host}
	g.absorb(data(t, s.call(http.MethodGet, "/host/game/state", host, nil), http.StatusOK))
	g.act("show_question", nil)
	st := g.act("start_timer", nil)
	sq := g.sqID(st)
	correct := g.correctOption(st)
	wrong := g.wrongOption(st)
	data(t, s.answer(players[0], sq, correct, uuid.NewString()), http.StatusCreated)
	data(t, s.answer(players[1], sq, correct, uuid.NewString()), http.StatusCreated)
	data(t, s.answer(players[2], sq, wrong, uuid.NewString()), http.StatusCreated)
	g.act("close", nil)
	g.act("reveal", nil)
	g.act("show_scoreboard", nil)
	g.act("end_stage", nil)
	fin := g.act("finalize", nil)
	assert.Equal(t, "finished", fin["session"].(obj)["status"])

	ov := data(t, s.call(http.MethodGet, "/host/game", host, nil), http.StatusOK)
	stages := ov["stages"].([]any)
	require.Len(t, stages, 2)
	s2 := stages[1].(obj)["id"].(string)
	next := data(t, s.call(http.MethodPost, "/host/game/sessions", host, obj{"stage_id": s2, "request_id": uuid.NewString()}), http.StatusCreated)
	g.absorb(next)
	members := listData(t, s.call(http.MethodGet, "/host/game/stages/"+s2+"/teams", host, nil))
	assert.Len(t, members, 2, "ilk 2 grup ikinci etaba geçer")
	// Elenen grubun play ekranı oyunda kalır ama yeni etapta cevap veremez.
	g.act("show_question", nil)
	st = g.act("start_timer", nil)
	errCode(t, s.answer(players[2], g.sqID(st), g.correctOption(st), uuid.NewString()), http.StatusForbidden, "team_not_in_stage")
	data(t, s.answer(players[0], g.sqID(st), g.correctOption(st), uuid.NewString()), http.StatusCreated)
}
