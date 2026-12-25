package controllers_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"sort"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/controllers"
	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

var testDB *gorm.DB

// testOwner fikstür quiz'lerinin sahibidir (S42); adminToken bu hesapla girer.
var (
	testOwner      uuid.UUID
	testOwnerEmail string
)

func TestMain(m *testing.M) {
	gin.SetMode(gin.TestMode)
	db, err := repository.OpenIsolatedTestDB("test_controllers")
	if err != nil {
		fmt.Fprintln(os.Stderr, "test db:", err)
		os.Exit(1)
	}
	testDB = db
	if testOwner, err = repository.CreateTestOwner(db); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	// Dünya fikstürlerinin sahibi stüdyoya adminPass ile girebilsin (adminToken).
	h, err := bcrypt.GenerateFromPassword([]byte(adminPass), testCost)
	if err == nil {
		err = db.Model(&models.User{}).Where("id = ?", testOwner).Update("password_hash", string(h)).Error
	}
	if err == nil {
		err = db.Model(&models.User{}).Select("email").Where("id = ?", testOwner).Scan(&testOwnerEmail).Error
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	os.Exit(m.Run())
}

// world tek oyunluk test dünyasıdır: 3 gruplu, 3 soruluk, tek etaplı hazır grup oyunu (oturum açık
// değil; testler POST /host/game/sessions ile açar).
type world struct {
	t      *testing.T
	r      *gin.Engine
	routes []controllers.RouteInfo
	game   *services.Game
	access *services.Access
	auth   *services.Auth
	studio *services.Studio
	quiz   models.Quiz
	gm     models.Game
	stage  models.GameStage
	teams  []models.GameTeam
	qteams []models.CompetitionTeam
	codes  []string // grup → giriş kodu
	qs     []models.GameQuestion
	opts   map[uuid.UUID][]models.GameOption // soru → şıklar; [0] doğru
	expl   map[uuid.UUID]string              // soru → açıklama metni

	// Hız sınırlayıcının sanal saati: fastLimit açıksa her istek saati 100 ms ilerletir (uzun senaryolar).
	skew      atomic.Int64
	fastLimit bool
}

// newRouter world için tüm uçları kurar.
func (w *world) mount(store *repository.Store, clock services.Clock, limiter *middleware.Limiter, requestLog bool) {
	game := services.NewGame(services.GameOptions{Store: store, Clock: clock, AnswerGrace: testGraceMS * time.Millisecond})
	w.t.Cleanup(game.Close)
	access := services.NewAccess(store, clock)
	r := gin.New()
	r.Use(middleware.RequestID())
	if requestLog {
		r.Use(middleware.RequestLog())
	}
	r.Use(middleware.Recovery(), middleware.BodyLimit(middleware.DefaultBodyLimit))
	auth := newAuthSvc(w.t, clock)
	studio := services.NewStudio(services.StudioOptions{Store: store, Clock: clock, Access: access, Game: game})
	w.routes = controllers.Register(r.Group("/api/v1"), controllers.Deps{Game: game, Access: access, Auth: auth, Studio: studio,
		Accounts: services.NewAccounts(store, clock),
		Limiter:  limiter, PublicOrigin: "https://sorla.test"})
	w.r, w.game, w.access, w.auth, w.studio = r, game, access, auth, studio
}

// seedGame quiz'i ve oyun kopyasını (etap, grup, soru, şık) doğrudan DB'ye yazar.
func (w *world) seedGame(quiz models.Quiz, joinMode string) {
	w.t.Helper()
	w.quiz = quiz
	w.create(&w.quiz)
	w.gm = models.Game{QuizID: &w.quiz.ID, JoinMode: joinMode, Status: models.GameOpen, Title: quiz.Title,
		ContentLocales: quiz.ContentLocales, DefaultLocale: quiz.DefaultLocale, AnswerMode: quiz.AnswerMode,
		PlayersEnabled: quiz.PlayersEnabled, ThemeID: quiz.ThemeID, StartedAt: time.Now().UTC()}
	if joinMode == models.JoinOpen {
		pin, err := services.GeneratePIN()
		require.NoError(w.t, err)
		w.gm.PIN = &pin
	} else {
		c := models.Competition{OwnerID: quiz.OwnerID, Title: quiz.Title, ContentLocales: quiz.ContentLocales, DefaultLocale: quiz.DefaultLocale, AnswerMode: quiz.AnswerMode, PlayersEnabled: quiz.PlayersEnabled, ThemeID: quiz.ThemeID}
		w.create(&c)
		w.gm.QuizID, w.gm.CompetitionID = nil, &c.ID
	}
	w.create(&w.gm)
	w.stage = models.GameStage{GameID: w.gm.ID, Position: 0, Title: models.LocalizedText{"tr": "Etap 1"}}
	w.create(&w.stage)
}

// addTeam hazır grubu ve oyundaki kopyasını yazar ve etaba ekler.
func (w *world) addTeam(i int, name models.LocalizedText, logo *uuid.UUID) {
	w.t.Helper()
	shapes := []string{"circle", "square", "triangle", "diamond", "plus", "star"}
	code, err := services.GenerateJoinCode()
	require.NoError(w.t, err)
	qt := models.CompetitionTeam{CompetitionID: *w.gm.CompetitionID, Position: int16(i), Name: name, Color: fmt.Sprintf("team-%d", i+1), Shape: shapes[i%6],
		JoinCode: code, LogoAssetID: logo}
	w.create(&qt)
	tm := models.GameTeam{GameID: w.gm.ID, CompetitionTeamID: &qt.ID, Name: name, Color: qt.Color, Shape: qt.Shape, LogoAssetID: logo}
	w.create(&tm)
	w.create(&models.StageTeam{StageID: w.stage.ID, TeamID: tm.ID, Position: int16(i)})
	w.qteams = append(w.qteams, qt)
	w.teams = append(w.teams, tm)
	w.codes = append(w.codes, code)
}

func newWorld(t *testing.T) *world {
	t.Helper()
	w := &world{t: t, opts: map[uuid.UUID][]models.GameOption{}, expl: map[uuid.UUID]string{}}
	limiter := middleware.NewLimiter(func() time.Time { return time.Now().Add(time.Duration(w.skew.Load())) })
	w.mount(repository.New(testDB), nil, limiter, false)

	w.seedGame(models.Quiz{OwnerID: testOwner, Title: models.LocalizedText{"tr": "Yarışma", "en": "Contest"},
		ContentLocales: models.StringArray{"tr", "en"}, DefaultLocale: "tr", AnswerMode: models.ModePlayers, PlayersEnabled: true}, models.JoinTeams)
	for j := 0; j < 3; j++ {
		expl := "GIZLI-ACIKLAMA-" + uuid.NewString()
		q := models.GameQuestion{GameID: w.gm.ID, StageID: &w.stage.ID, Position: int16(j), TimeLimitSec: 20, Points: 10,
			Text:        models.LocalizedText{"tr": fmt.Sprintf("SORU-METNI-%d", j+1), "en": fmt.Sprintf("QUESTION-TEXT-%d", j+1)},
			Explanation: models.LocalizedText{"tr": expl}}
		w.create(&q)
		w.qs = append(w.qs, q)
		w.expl[q.ID] = expl
		for k := 0; k < 3; k++ {
			o := models.GameOption{GameQuestionID: q.ID, Position: int16(k), Text: models.LocalizedText{"tr": fmt.Sprintf("Şık %d", k)}, IsCorrect: k == 0}
			w.create(&o)
			w.opts[q.ID] = append(w.opts[q.ID], o)
		}
	}
	for i := 0; i < 3; i++ {
		w.addTeam(i, models.LocalizedText{"tr": fmt.Sprintf("Grup %d", i+1)}, nil)
	}
	return w
}

func (w *world) create(v any) {
	w.t.Helper()
	require.NoError(w.t, testDB.Create(v).Error)
}

// call isteği çalıştırır; body nil değilse JSON'a çevrilir.
func (w *world) call(method, path, token string, body any) *httptest.ResponseRecorder {
	w.t.Helper()
	if w.fastLimit {
		w.skew.Add(int64(100 * time.Millisecond))
	}
	var rd *bytes.Reader
	switch b := body.(type) {
	case nil:
		rd = bytes.NewReader(nil)
	case string:
		rd = bytes.NewReader([]byte(b))
	default:
		raw, err := json.Marshal(b)
		require.NoError(w.t, err)
		rd = bytes.NewReader(raw)
	}
	req := httptest.NewRequest(method, "/api/v1"+path, rd)
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	w.r.ServeHTTP(rec, req)
	return rec
}

type obj = map[string]any

func decode(t *testing.T, rec *httptest.ResponseRecorder) obj {
	t.Helper()
	var m obj
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &m), rec.Body.String())
	return m
}

// data başarı zarfının data nesnesini döner; success=true beklenir.
func data(t *testing.T, rec *httptest.ResponseRecorder, wantCode int) obj {
	t.Helper()
	require.Equal(t, wantCode, rec.Code, rec.Body.String())
	m := decode(t, rec)
	require.Equal(t, true, m["success"], rec.Body.String())
	d, _ := m["data"].(obj)
	return d
}

func errCode(t *testing.T, rec *httptest.ResponseRecorder, wantStatus int, wantCode string) {
	t.Helper()
	require.Equal(t, wantStatus, rec.Code, rec.Body.String())
	m := decode(t, rec)
	require.Equal(t, false, m["success"])
	require.Equal(t, wantCode, m["error"], rec.Body.String())
}

// hostLogin oyuna yeni host oturumu açar (stüdyonun "Host paneline git" eylemi).
func (w *world) hostLogin() string {
	w.t.Helper()
	res, err := w.access.CreateHostSession(w.t.Context(), w.gm.ID, "tablet", services.Client{})
	require.NoError(w.t, err)
	require.True(w.t, strings.HasPrefix(res.Token, "shk_"))
	return res.Token
}

// adminToken dünya fikstürlerinin sahibi (testOwner) olarak admin JWT'si döner.
func (w *world) adminToken() string {
	w.t.Helper()
	res, err := w.auth.Login(w.t.Context(), testOwnerEmail, adminPass)
	require.NoError(w.t, err)
	return res.Token
}

// otherGameHost başka bir quiz'in açık oyununa host oturumu açar.
func (w *world) otherGameHost() string {
	w.t.Helper()
	q := models.Quiz{OwnerID: testOwner, Title: models.LocalizedText{"tr": "Diğer"}, ContentLocales: models.StringArray{"tr"}, DefaultLocale: "tr",
		AnswerMode: models.ModePlayers, PlayersEnabled: true}
	w.create(&q)
	g := models.Game{QuizID: &q.ID, JoinMode: models.JoinOpen, Status: models.GameOpen, Title: q.Title, ContentLocales: q.ContentLocales,
		DefaultLocale: "tr", AnswerMode: q.AnswerMode, PlayersEnabled: true, StartedAt: time.Now().UTC()}
	w.create(&g)
	res, err := w.access.CreateHostSession(w.t.Context(), g.ID, "x", services.Client{})
	require.NoError(w.t, err)
	return res.Token
}

func (w *world) join(team int) string {
	w.t.Helper()
	d := data(w.t, w.call(http.MethodPost, "/play/join", "", obj{"code": w.codes[team]}), http.StatusCreated)
	tok, _ := d["player_token"].(string)
	require.True(w.t, strings.HasPrefix(tok, "spk_"))
	return tok
}

// displayKey host'tan display bileti alır ve bileti display oturumuna çevirir.
func (w *world) displayKey(host string) string {
	w.t.Helper()
	d := data(w.t, w.call(http.MethodPost, "/host/display-tickets", host, obj{"label": "projektor"}), http.StatusCreated)
	ticket, _ := d["ticket"].(string)
	require.True(w.t, strings.HasPrefix(ticket, "stk_"))
	require.True(w.t, strings.HasSuffix(d["display_url"].(string), "/display#t="+ticket))
	c := data(w.t, w.call(http.MethodPost, "/display/claim", "", obj{"ticket": ticket}), http.StatusCreated)
	key, _ := c["display_token"].(string)
	require.True(w.t, strings.HasPrefix(key, "sdk_"))
	return key
}

// game yardımcıları ------------------------------------------------------------------

type gameCtx struct {
	w       *world
	host    string
	sid     string
	version float64
}

func (w *world) startGame(host string) *gameCtx {
	w.t.Helper()
	d := data(w.t, w.call(http.MethodPost, "/host/game/sessions", host, obj{"stage_id": w.stage.ID, "request_id": uuid.NewString()}), http.StatusCreated)
	g := &gameCtx{w: w, host: host}
	g.absorb(d)
	return g
}

func (g *gameCtx) absorb(state obj) {
	s, _ := state["session"].(obj)
	require.NotNil(g.w.t, s, "state.session")
	g.sid, _ = s["id"].(string)
	g.version, _ = s["version"].(float64)
}

// act eylemi güncel sürümle çalıştırır ve yeni durumu içeri alır.
func (g *gameCtx) act(action string, extra obj) obj {
	g.w.t.Helper()
	res := g.actWith(action, g.version, uuid.NewString(), extra)
	d := data(g.w.t, res, http.StatusOK)
	require.Equal(g.w.t, true, d["applied"], action)
	st, _ := d["state"].(obj)
	g.absorb(st)
	return st
}

func (g *gameCtx) actWith(action string, version float64, requestID string, extra obj) *httptest.ResponseRecorder {
	body := obj{"from_version": version, "request_id": requestID}
	for k, v := range extra {
		body[k] = v
	}
	return g.w.call(http.MethodPost, "/host/game/"+g.sid+"/actions/"+action, g.host, body)
}

func (g *gameCtx) hostState() obj {
	g.w.t.Helper()
	return data(g.w.t, g.w.call(http.MethodGet, "/host/game/state", g.host, nil), http.StatusOK)
}

func (g *gameCtx) correctOption(state obj) string {
	q, _ := state["question"].(obj)
	require.NotNil(g.w.t, q)
	id, _ := q["correct_option_id"].(string)
	require.NotEmpty(g.w.t, id)
	return id
}

func (g *gameCtx) wrongOption(state obj) string {
	q, _ := state["question"].(obj)
	correct, _ := q["correct_option_id"].(string)
	for _, o := range q["options"].([]any) {
		if id := o.(obj)["id"].(string); id != correct {
			return id
		}
	}
	g.w.t.Fatal("no wrong option")
	return ""
}

func (g *gameCtx) sqID(state obj) string {
	q, _ := state["question"].(obj)
	return q["sq_id"].(string)
}

func (w *world) answer(playerTok, sq, option, requestID string) *httptest.ResponseRecorder {
	return w.call(http.MethodPost, "/play/answers", playerTok, obj{"sq_id": sq, "option_id": option, "request_id": requestID})
}

func teamTotals(t *testing.T, state obj) map[string]float64 {
	t.Helper()
	out := map[string]float64{}
	for _, tm := range state["teams"].([]any) {
		m := tm.(obj)
		out[m["id"].(string)] = m["total"].(float64)
	}
	return out
}

// (i) uçtan uca oyun ---------------------------------------------------------------

func TestFullGameOverHTTP(t *testing.T) {
	w := newWorld(t)
	host := w.hostLogin()
	players := []string{w.join(0), w.join(1), w.join(2)}
	g := w.startGame(host)

	var st obj
	for q := 0; q < 3; q++ {
		st = g.act("show_question", nil)
		st = g.act("start_timer", nil)
		correct, wrong, sq := g.correctOption(st), g.wrongOption(st), g.sqID(st)
		// grup 0 hep doğru, grup 1 yalnızca ilk soruda doğru, grup 2 hep yanlış.
		choices := []string{correct, wrong, wrong}
		if q == 0 {
			choices[1] = correct
		}
		for i, p := range players {
			d := data(t, w.answer(p, sq, choices[i], uuid.NewString()), http.StatusCreated)
			assert.Equal(t, choices[i], d["option_id"])
		}
		st = g.act("close", nil)
		st = g.act("reveal", nil)
		assert.Equal(t, "revealed", st["session"].(obj)["status"])
		st = g.act("show_scoreboard", nil)
	}
	st = g.act("end_stage", nil)
	assert.Equal(t, "stage_results", st["session"].(obj)["status"])
	st = g.act("finalize", nil)
	assert.Equal(t, "finished", st["session"].(obj)["status"])

	totals := teamTotals(t, st)
	assert.Equal(t, 30.0, totals[w.teams[0].ID.String()])
	assert.Equal(t, 10.0, totals[w.teams[1].ID.String()])
	assert.Equal(t, 0.0, totals[w.teams[2].ID.String()])

	// Bitmiş oyun play ve display'de de görünür; puan tablosu aynı sırayı verir.
	play := data(t, w.call(http.MethodGet, "/play/state", players[0], nil), http.StatusOK)
	assert.Equal(t, "finished", play["session"].(obj)["status"])
	board := play["scoreboard"].([]any)
	require.Len(t, board, 3)
	assert.Equal(t, w.teams[0].ID.String(), board[0].(obj)["team_id"])
	assert.Equal(t, 30.0, board[0].(obj)["total"])

	// Oyun bitti: host özeti yönetsin diye son oturum ve özet döner.
	fin := data(t, w.call(http.MethodGet, "/host/game/state", host, nil), http.StatusOK)
	assert.Equal(t, "finished", fin["session"].(obj)["status"])
	assert.Equal(t, "podium", fin["session"].(obj)["final_view"])
	assert.NotNil(t, fin["summary"])
}

// (ii) host çift tıklaması ---------------------------------------------------------

func TestHostDoubleClickIsIdempotent(t *testing.T) {
	w := newWorld(t)
	g := w.startGame(w.hostLogin())

	rid := uuid.NewString()
	first := data(t, g.actWith("show_question", g.version, rid, nil), http.StatusOK)
	require.Equal(t, true, first["applied"])
	g.absorb(first["state"].(obj))
	v1 := first["state"].(obj)["session"].(obj)["version"]
	staleVersion := g.version - 1

	second := data(t, g.actWith("show_question", staleVersion, rid, nil), http.StatusOK) // aynı request_id, aynı (artık eski) from_version
	st2 := second["state"].(obj)
	assert.Equal(t, v1, st2["session"].(obj)["version"], "ikinci tıklama durumu ilerletmemeli")
	assert.Equal(t, 1.0, st2["question"].(obj)["ordinal"], "ikinci soru açılmamalı")

	var n int64
	require.NoError(t, testDB.Model(&models.SessionQuestion{}).Where("session_id = ?", g.sid).Count(&n).Error)
	assert.EqualValues(t, 1, n)

	// İki host cihazı: farklı request_id, eski from_version, hedef durum zaten güncel → 200 applied=false.
	other := data(t, g.actWith("show_question", staleVersion, uuid.NewString(), nil), http.StatusOK)
	assert.Equal(t, false, other["applied"])

	// Hedefi güncel olmayan eski sürüm → 409 version_conflict.
	errCode(t, g.actWith("start_timer", staleVersion, uuid.NewString(), nil), http.StatusConflict, "version_conflict")
	// Biçimsiz request_id → 400 invalid_request_id; bilinmeyen eylem → 400 unknown_action.
	errCode(t, g.actWith("start_timer", g.version, "x", nil), http.StatusBadRequest, "invalid_request_id")
	errCode(t, g.actWith("explode", g.version, uuid.NewString(), nil), http.StatusBadRequest, "unknown_action")
	errCode(t, g.actWith("reopen_stage", g.version, uuid.NewString(), nil), http.StatusConflict, "invalid_transition")
}

// (iii) çift cevap ------------------------------------------------------------------

func TestDoubleAnswerIs409(t *testing.T) {
	w := newWorld(t)
	g := w.startGame(w.hostLogin())
	p := w.join(0)
	g.act("show_question", nil)
	st := g.act("start_timer", nil)
	sq, correct, wrong := g.sqID(st), g.correctOption(st), g.wrongOption(st)

	rid := uuid.NewString()
	data(t, w.answer(p, sq, wrong, rid), http.StatusCreated)
	// Aynı request_id: idempotent tekrar, 200.
	data(t, w.answer(p, sq, wrong, rid), http.StatusOK)
	// Farklı request_id ile ikinci gönderim: 409 already_answered + yalnızca grubun kendi option_id'si.
	rec := w.answer(p, sq, correct, uuid.NewString())
	errCode(t, rec, http.StatusConflict, "already_answered")
	assert.Equal(t, wrong, decode(t, rec)["option_id"])
	assert.NotContains(t, rec.Body.String(), "is_correct")

	// Aynı grubun ikinci cihazı da 409 alır.
	p2 := w.join(0)
	errCode(t, w.answer(p2, sq, correct, uuid.NewString()), http.StatusConflict, "already_answered")

	// Gövdede team_id kabul edilmez (grup kimlikten türetilir).
	errCode(t, w.call(http.MethodPost, "/play/answers", p, obj{"sq_id": sq, "option_id": correct, "request_id": uuid.NewString(),
		"team_id": w.teams[1].ID}), http.StatusBadRequest, "validation_failed")
}

// (iv) version / rev ayrımı --------------------------------------------------------

func TestAnswersDoNotInvalidateHostVersion(t *testing.T) {
	w := newWorld(t)
	g := w.startGame(w.hostLogin())
	players := []string{w.join(0), w.join(1), w.join(2)}

	// Soru 1: host version'ı alır, cevaplar akar, host aynı version ile close eder.
	g.act("show_question", nil)
	st := g.act("start_timer", nil)
	seenVersion := g.version
	seenRev := st["session"].(obj)["rev"].(float64)
	sq, correct := g.sqID(st), g.correctOption(st)
	for _, p := range players {
		data(t, w.answer(p, sq, correct, uuid.NewString()), http.StatusCreated)
	}
	cur := g.hostState()
	assert.Equal(t, seenVersion, cur["session"].(obj)["version"], "cevaplar version'ı artırmamalı")
	assert.Greater(t, cur["session"].(obj)["rev"].(float64), seenRev, "cevaplar rev'i artırmalı")
	closed := data(t, g.actWith("close", seenVersion, uuid.NewString(), nil), http.StatusOK)
	assert.Equal(t, true, closed["applied"])
	g.absorb(closed["state"].(obj))
	g.act("reveal", nil)
	g.act("show_scoreboard", nil)

	// Soru 2: reveal doğrudan answering durumundan, cevaplardan önce alınmış version ile.
	g.act("show_question", nil)
	st = g.act("start_timer", nil)
	seenVersion = g.version
	sq, correct = g.sqID(st), g.correctOption(st)
	data(t, w.answer(players[0], sq, correct, uuid.NewString()), http.StatusCreated)
	data(t, w.answer(players[1], sq, correct, uuid.NewString()), http.StatusCreated)
	revealed := data(t, g.actWith("reveal", seenVersion, uuid.NewString(), nil), http.StatusOK)
	assert.Equal(t, true, revealed["applied"])
	assert.Equal(t, "revealed", revealed["state"].(obj)["session"].(obj)["status"])
}

// (v) rol reddi ----------------------------------------------------------------------

func TestRoleEnforcement(t *testing.T) {
	w := newWorld(t)
	host := w.hostLogin()
	player := w.join(0)
	display := w.displayKey(host)
	g := w.startGame(host)

	// Belirteçsiz: 401 unauthorized.
	errCode(t, w.call(http.MethodGet, "/host/game/state", "", nil), http.StatusUnauthorized, "unauthorized")
	errCode(t, w.call(http.MethodGet, "/play/state", "", nil), http.StatusUnauthorized, "unauthorized")
	errCode(t, w.call(http.MethodGet, "/display/state", "", nil), http.StatusUnauthorized, "unauthorized")
	// Tanınmayan belirteç: 401.
	errCode(t, w.call(http.MethodGet, "/host/game/state", "garbage", nil), http.StatusUnauthorized, "unauthorized")
	errCode(t, w.call(http.MethodGet, "/host/game/state", "shk_notarealtoken", nil), http.StatusUnauthorized, "unauthorized")
	// Yanlış rol: 403 forbidden.
	errCode(t, w.call(http.MethodGet, "/host/game/state", player, nil), http.StatusForbidden, "forbidden")
	errCode(t, w.call(http.MethodPost, "/host/game/"+g.sid+"/actions/show_question", player,
		obj{"from_version": g.version, "request_id": uuid.NewString()}), http.StatusForbidden, "forbidden")
	errCode(t, w.call(http.MethodGet, "/host/game/state", display, nil), http.StatusForbidden, "forbidden")
	errCode(t, w.call(http.MethodGet, "/play/state", host, nil), http.StatusForbidden, "forbidden")
	errCode(t, w.call(http.MethodGet, "/display/state", player, nil), http.StatusForbidden, "forbidden")

	// Başka oyunun host'u bu oturuma 404 görür (varlık sızdırılmaz).
	otherHost := w.otherGameHost()
	errCode(t, w.call(http.MethodGet, "/host/game/"+g.sid+"/score-events", otherHost, nil), http.StatusNotFound, "not_found")
	errCode(t, g.withHost(otherHost).actWith("show_question", g.version, uuid.NewString(), nil), http.StatusNotFound, "not_found")
	// Aynı yarışmanın host'u görür.
	data(t, w.call(http.MethodGet, "/host/game/"+g.sid+"/score-events", host, nil), http.StatusOK)

	// Her kimlikli rota belirteçsiz 401 verir; public olmayan hiçbir rota açık kalmaz.
	require.NotEmpty(t, w.routes)
	for _, ri := range w.routes {
		if ri.Auth == controllers.AuthPublic {
			continue
		}
		path := strings.NewReplacer(":sid", uuid.NewString(), ":teamId", uuid.NewString(), ":id", uuid.NewString(),
			":deviceId", uuid.NewString(), ":eventId", uuid.NewString(), ":hsId", uuid.NewString(), ":stageId", uuid.NewString(),
			":action", "close").Replace(ri.Path)
		req := httptest.NewRequest(ri.Method, path, strings.NewReader("{}"))
		rec := httptest.NewRecorder()
		w.r.ServeHTTP(rec, req)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, ri.Method+" "+ri.Path)
	}
	// L8 benzeri: play/display altındaki her GET rotasının sızıntı testi var (bu tablo yeni uçta kırılır).
	covered := map[string]bool{"/api/v1/play/state": true, "/api/v1/display/state": true}
	for _, ri := range w.routes {
		if ri.Method == http.MethodGet && (strings.HasPrefix(ri.Path, "/api/v1/play/") || strings.HasPrefix(ri.Path, "/api/v1/display/")) {
			assert.True(t, covered[ri.Path], "GET %s için sızıntı testi yok", ri.Path)
		}
	}
}

func (g *gameCtx) withHost(tok string) *gameCtx {
	c := *g
	c.host = tok
	return &c
}

// (vi) sızıntı ---------------------------------------------------------------------------

type leaf struct {
	path string
	key  string
	val  any
}

func walk(v any, path, key string, out *[]leaf) {
	switch x := v.(type) {
	case map[string]any:
		for k, c := range x {
			walk(c, path+"."+k, k, out)
		}
	case []any:
		for _, c := range x {
			walk(c, path+"[]", key, out)
		}
	default:
		*out = append(*out, leaf{path: path, key: key, val: v})
	}
}

// assertNoLeak revealed öncesi gövdede doğruluk bilgisi olmadığını doğrular.
func assertNoLeak(t *testing.T, rec *httptest.ResponseRecorder, correctID, explanation, futureMarker, label string) {
	t.Helper()
	require.Equal(t, http.StatusOK, rec.Code, label)
	body := rec.Body.String()
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"), label)
	for _, banned := range []string{"is_correct", "correct_option_id", "explanation", explanation, "audio_url"} {
		assert.NotContains(t, body, banned, label)
	}
	if futureMarker != "" {
		assert.NotContains(t, body, futureMarker, label)
	}
	var root any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &root))
	var leaves []leaf
	walk(root, "", "", &leaves)
	for _, l := range leaves {
		assert.NotContains(t, []string{"is_correct", "correct_option_id", "correct", "explanation"}, l.key, "%s: yasak anahtar %s", label, l.path)
		// Doğru şıkkın id'si yalnızca şık listesinde (id olarak) geçebilir; başka hiçbir alanda.
		// (play'de grubun kendi cevabı da kendi seçimidir; doğruluk bilgisi taşımaz.)
		if s, ok := l.val.(string); ok && s == correctID && l.path != ".data.my_answer.option_id" {
			assert.Equal(t, ".data.question.options[].id", l.path, "%s: doğru şık id'si beklenmeyen yerde", label)
		}
	}
}

func TestNoLeakBeforeReveal(t *testing.T) {
	w := newWorld(t)
	host := w.hostLogin()
	player := w.join(0)
	display := w.displayKey(host)
	g := w.startGame(host)

	fetch := func() (*httptest.ResponseRecorder, *httptest.ResponseRecorder) {
		return w.call(http.MethodGet, "/play/state", player, nil), w.call(http.MethodGet, "/display/state", display, nil)
	}
	q1 := w.qs[0]
	correctID := w.opts[q1.ID][0].ID.String()
	expl := w.expl[q1.ID]
	future := "SORU-METNI-2"

	// lobby
	p, d := fetch()
	assertNoLeak(t, p, correctID, expl, "SORU-METNI-", "play lobby")
	assertNoLeak(t, d, correctID, expl, "SORU-METNI-", "display lobby")

	check := func(label string) {
		p, d := fetch()
		assertNoLeak(t, p, correctID, expl, future, "play "+label)
		assertNoLeak(t, d, correctID, expl, future, "display "+label)
	}
	g.act("show_question", nil)
	check("question_shown")
	st := g.act("start_timer", nil)
	sq := g.sqID(st)
	data(t, w.answer(player, sq, w.opts[q1.ID][0].ID.String(), uuid.NewString()), http.StatusCreated)
	check("answering")
	g.act("pause", nil)
	check("paused")
	g.act("resume", nil)
	g.act("close", nil)
	check("locked")

	// Play: kendi cevabı var ama doğruluğu yok; display: kim cevapladı var ama şık seçimi yok.
	pd := data(t, w.call(http.MethodGet, "/play/state", player, nil), http.StatusOK)
	assert.Equal(t, w.opts[q1.ID][0].ID.String(), pd["my_answer"].(obj)["option_id"])
	assert.NotContains(t, pd["my_answer"].(obj), "correct")
	dd := data(t, w.call(http.MethodGet, "/display/state", display, nil), http.StatusOK)
	answeredSeen := false
	for _, tm := range dd["teams"].([]any) {
		m := tm.(obj)
		assert.NotContains(t, m, "option_id", "display revealed öncesi seçilen şıkkı görmemeli")
		assert.NotContains(t, m, "question_delta")
		assert.NotContains(t, m, "answer_order")
		if m["answered"] == true {
			answeredSeen = true
		}
	}
	assert.True(t, answeredSeen, "display kimin cevapladığını görür")

	// reveal sonrası doğru cevap play ve display'de görünür.
	g.act("reveal", nil)
	pr := data(t, w.call(http.MethodGet, "/play/state", player, nil), http.StatusOK)
	dr := data(t, w.call(http.MethodGet, "/display/state", display, nil), http.StatusOK)
	assert.Equal(t, correctID, pr["question"].(obj)["correct_option_id"])
	assert.NotContains(t, pr["question"].(obj), "explanation", "play açıklama almaz (K3)")
	assert.NotContains(t, fmtJSON(t, pr), expl)
	assert.Equal(t, correctID, dr["question"].(obj)["correct_option_id"])
	assert.Equal(t, true, pr["my_answer"].(obj)["correct"])
	assert.Equal(t, 10.0, pr["my_delta"])
	// Revealed olsa bile sonraki soru görünmez.
	for _, rec := range []*httptest.ResponseRecorder{w.call(http.MethodGet, "/play/state", player, nil), w.call(http.MethodGet, "/display/state", display, nil)} {
		assert.NotContains(t, rec.Body.String(), future)
		assert.NotContains(t, rec.Body.String(), w.qs[1].ID.String())
	}
	// Host ses URL'si almaz, doğru cevabı her zaman görür.
	hs := g.hostState()
	assert.NotContains(t, fmt.Sprint(hs), "audio")
	assert.Equal(t, correctID, hs["question"].(obj)["correct_option_id"])

	// Skip edilen sorunun doğru cevabı sonraki durumlarda sızmaz (L4).
	g.act("show_scoreboard", nil)
	st = g.act("show_question", nil)
	g.act("skip", nil)
	q2Correct := w.opts[w.qs[1].ID][0].ID.String()
	for _, rec := range []*httptest.ResponseRecorder{w.call(http.MethodGet, "/play/state", player, nil), w.call(http.MethodGet, "/display/state", display, nil)} {
		assert.NotContains(t, rec.Body.String(), "correct_option_id")
		_ = q2Correct
	}
}

// katılım, cihazlar, kod döndürme, display anahtarı -------------------------------------

func TestJoinDevicesAndRotate(t *testing.T) {
	w := newWorld(t)
	host := w.hostLogin()
	code := w.codes[0]

	// Küçük harf, tire ve boşluk yok sayılır.
	lower := strings.ToLower(code[:4] + "-" + code[4:])
	d := data(t, w.call(http.MethodPost, "/play/join", "", obj{"code": " " + lower + " "}), http.StatusCreated)
	assert.Equal(t, w.teams[0].ID.String(), d["team"].(obj)["id"])
	assert.Equal(t, w.gm.ID.String(), d["game"].(obj)["id"])
	assert.NotContains(t, fmt.Sprint(d), code, "yanıt kodu geri vermemeli")

	// Biçimsiz, bilinmeyen kod: aynı 404 invalid_code.
	errCode(t, w.call(http.MethodPost, "/play/join", "", obj{"code": "x"}), http.StatusNotFound, "invalid_code")
	errCode(t, w.call(http.MethodPost, "/play/join", "", obj{"code": "ZZZZ-ZZZZ"}), http.StatusNotFound, "invalid_code")
	errCode(t, w.call(http.MethodPost, "/play/join", "", obj{"code": "!!!!!!!!"}), http.StatusNotFound, "invalid_code")

	// Cihaz sınırı: 5 cihazdan sonra 6. katılım 409.
	for i := 0; i < 4; i++ {
		w.join(0)
	}
	errCode(t, w.call(http.MethodPost, "/play/join", "", obj{"code": code}), http.StatusConflict, "team_device_limit")

	// Host cihaz listesini görür ve bir cihazı iptal eder.
	list := w.call(http.MethodGet, "/host/game/teams/"+w.teams[0].ID.String()+"/devices", host, nil)
	require.Equal(t, http.StatusOK, list.Code)
	var env struct {
		Data []obj `json:"data"`
	}
	require.NoError(t, json.Unmarshal(list.Body.Bytes(), &env))
	require.Len(t, env.Data, 5)
	assert.NotContains(t, list.Body.String(), "token")
	revoked := env.Data[0]["id"].(string)
	data(t, w.call(http.MethodDelete, "/host/game/teams/"+w.teams[0].ID.String()+"/devices/"+revoked, host, nil), http.StatusOK)
	errCode(t, w.call(http.MethodDelete, "/host/game/teams/"+w.teams[0].ID.String()+"/devices/"+revoked, host, nil), http.StatusNotFound, "not_found")
	// Başka oyunun grubu: 404.
	errCode(t, w.call(http.MethodGet, "/host/game/teams/"+uuid.NewString()+"/devices", host, nil), http.StatusNotFound, "not_found")

	// Kod döndürme (yalnız admin): eski kod geçersiz, cihazlar iptal.
	p := w.join(0)
	data(t, w.call(http.MethodGet, "/play/state", p, nil), http.StatusOK)
	errCode(t, w.call(http.MethodPost, "/competition-teams/"+w.qteams[0].ID.String()+"/rotate-code", host, nil), http.StatusForbidden, "forbidden")
	rot := data(t, w.call(http.MethodPost, "/competition-teams/"+w.qteams[0].ID.String()+"/rotate-code", w.adminToken(), nil), http.StatusOK)
	newCode, _ := rot["join_code"].(string)
	require.Len(t, newCode, 8)
	assert.NotEqual(t, code, newCode)
	errCode(t, w.call(http.MethodGet, "/play/state", p, nil), http.StatusUnauthorized, "unauthorized")
	errCode(t, w.call(http.MethodPost, "/play/join", "", obj{"code": code}), http.StatusNotFound, "invalid_code")
	data(t, w.call(http.MethodPost, "/play/join", "", obj{"code": newCode}), http.StatusCreated)

	// DELETE /play/session cihazı iptal eder.
	p2 := w.join(1)
	data(t, w.call(http.MethodDelete, "/play/session", p2, nil), http.StatusOK)
	errCode(t, w.call(http.MethodGet, "/play/state", p2, nil), http.StatusUnauthorized, "unauthorized")
}

func TestJoinFailureBlock(t *testing.T) {
	buf := &syncBuffer{}
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(prev) })
	w := newWorld(t)
	for i := 0; i < 100; i++ {
		errCode(t, w.call(http.MethodPost, "/play/join", "", obj{"code": "kısa"}), http.StatusNotFound, "invalid_code") // biçimsiz: sayılmaz
	}
	for i := 0; i < 100; i++ {
		errCode(t, w.call(http.MethodPost, "/play/join", "", obj{"code": "ZZZZZZZZ"}), http.StatusNotFound, "invalid_code")
	}
	// 100 başarısız denemeden sonra IP 429 alır; doğru kod da.
	rec := w.call(http.MethodPost, "/play/join", "", obj{"code": w.codes[0]})
	errCode(t, rec, http.StatusTooManyRequests, "rate_limited")
	assert.NotEmpty(t, rec.Header().Get("Retry-After"))
	// Engelleme loglanır ama istemci IP'si (kişisel veri) loga yazılmaz.
	logs := buf.String()
	assert.Contains(t, logs, "join attempts blocked")
	assert.NotContains(t, logs, "192.0.2.1", "istemci IP'si loglanmamalı")
	assert.NotContains(t, logs, `"ip"`)
}

func TestDisplaySessionLifecycle(t *testing.T) {
	w := newWorld(t)
	host := w.hostLogin()
	var keys []string
	for i := 0; i < 5; i++ {
		keys = append(keys, w.displayKey(host))
	}
	// Bilet tek kullanımlıktır.
	d := data(t, w.call(http.MethodPost, "/host/display-tickets", host, obj{}), http.StatusCreated)
	ticket := d["ticket"].(string)
	sixth := data(t, w.call(http.MethodPost, "/display/claim", "", obj{"ticket": ticket}), http.StatusCreated)["display_token"].(string)
	errCode(t, w.call(http.MethodPost, "/display/claim", "", obj{"ticket": ticket}), http.StatusUnauthorized, "invalid_ticket")
	errCode(t, w.call(http.MethodPost, "/display/claim", "", obj{"ticket": "stk_nope"}), http.StatusUnauthorized, "invalid_ticket")
	// 6. display en eski oturumu düşürür (sınır 5).
	errCode(t, w.call(http.MethodGet, "/display/state", keys[0], nil), http.StatusUnauthorized, "unauthorized")

	st := data(t, w.call(http.MethodGet, "/display/state", keys[1], nil), http.StatusOK)
	assert.Nil(t, st["session"])

	list := w.call(http.MethodGet, "/host/display-sessions", host, nil)
	require.Equal(t, http.StatusOK, list.Code)
	assert.NotContains(t, list.Body.String(), keys[1], "ham belirteç listede dönmez")
	var env struct {
		Data []obj `json:"data"`
	}
	require.NoError(t, json.Unmarshal(list.Body.Bytes(), &env))
	require.Len(t, env.Data, 5)

	data(t, w.call(http.MethodDelete, "/host/display-sessions/"+env.Data[0]["id"].(string), host, nil), http.StatusOK)
	errCode(t, w.call(http.MethodDelete, "/host/display-sessions/"+uuid.NewString(), host, nil), http.StatusNotFound, "not_found")
	alive := 0
	for _, k := range append(keys[1:], sixth) {
		if w.call(http.MethodGet, "/display/state", k, nil).Code == http.StatusOK {
			alive++
		}
	}
	assert.Equal(t, 4, alive)
	// Başka oyunun host'u bu display'i iptal edemez.
	errCode(t, w.call(http.MethodDelete, "/host/display-sessions/"+env.Data[1]["id"].(string), w.otherGameHost(), nil), http.StatusNotFound, "not_found")
}

func TestHostLogout(t *testing.T) {
	w := newWorld(t)
	host := w.hostLogin()
	data(t, w.call(http.MethodGet, "/host/game/state", host, nil), http.StatusOK)
	data(t, w.call(http.MethodDelete, "/host/sessions/current", host, nil), http.StatusOK)
	errCode(t, w.call(http.MethodGet, "/host/game/state", host, nil), http.StatusUnauthorized, "unauthorized")
}

func TestHostSessionLimitRevokesOldest(t *testing.T) {
	w := newWorld(t)
	first := w.hostLogin()
	time.Sleep(5 * time.Millisecond)
	w.hostLogin()
	w.hostLogin()
	data(t, w.call(http.MethodGet, "/host/game/state", first, nil), http.StatusOK) // last_seen güncellenir
	time.Sleep(5 * time.Millisecond)
	w.hostLogin() // 4. oturum: last_seen'i en eski olan iptal edilir
	var active int64
	require.NoError(t, testDB.Model(&models.HostSession{}).Where("game_id = ? AND revoked_at IS NULL", w.gm.ID).Count(&active).Error)
	assert.EqualValues(t, 3, active)
}

// host cevap girişi, override, silme, puan düzeltme ------------------------------------

func TestHostAnswerAndScoreEndpoints(t *testing.T) {
	w := newWorld(t)
	host := w.hostLogin()
	g := w.startGame(host)
	// Etkin mod 'both' olsun diye yarışma modunu değiştir.
	require.NoError(t, testDB.Model(&models.Game{}).Where("id = ?", w.gm.ID).Update("answer_mode", models.ModeBoth).Error)
	g.act("show_question", nil)
	st := g.act("start_timer", nil)
	sq, correct, wrong := g.sqID(st), g.correctOption(st), g.wrongOption(st)
	base := "/host/game/" + g.sid

	a := data(t, w.call(http.MethodPost, base+"/answers", host, obj{"sq_id": sq, "team_id": w.teams[0].ID, "option_id": wrong, "request_id": uuid.NewString()}), http.StatusCreated)
	assert.Equal(t, "host", a["source"])
	errCode(t, w.call(http.MethodPost, base+"/answers", host, obj{"sq_id": sq, "team_id": w.teams[0].ID, "option_id": correct, "request_id": uuid.NewString()}), http.StatusConflict, "already_answered")
	o := data(t, w.call(http.MethodPut, base+"/answers/"+w.teams[0].ID.String(), host, obj{"sq_id": sq, "option_id": correct, "reason": "yanlış girildi", "request_id": uuid.NewString()}), http.StatusOK)
	assert.Equal(t, correct, o["option_id"])
	data(t, w.call(http.MethodDelete, base+"/answers/"+w.teams[0].ID.String(), host, obj{"sq_id": sq, "reason": "iptal"}), http.StatusOK)
	data(t, w.call(http.MethodPost, base+"/answers", host, obj{"sq_id": sq, "team_id": w.teams[0].ID, "option_id": correct, "request_id": uuid.NewString()}), http.StatusCreated)

	g.act("close", nil)
	g.act("reveal", nil)
	errCode(t, w.call(http.MethodPut, base+"/answers/"+w.teams[0].ID.String(), host, obj{"sq_id": sq, "option_id": wrong, "reason": "geç", "request_id": uuid.NewString()}), http.StatusConflict, "already_revealed")

	adj := data(t, w.call(http.MethodPost, base+"/score-adjustments", host, obj{"team_id": w.teams[1].ID, "delta": 5, "reason": "bonus", "request_id": uuid.NewString()}), http.StatusCreated)
	assert.EqualValues(t, 5, adj["delta"])
	rev := data(t, w.call(http.MethodPost, base+"/score-events/"+adj["id"].(string)+"/reverse", host, obj{"reason": "geri", "request_id": uuid.NewString()}), http.StatusCreated)
	assert.EqualValues(t, -5, rev["delta"])
	errCode(t, w.call(http.MethodPost, base+"/score-events/"+adj["id"].(string)+"/reverse", host, obj{"reason": "tekrar", "request_id": uuid.NewString()}), http.StatusConflict, "already_reversed")

	list := w.call(http.MethodGet, base+"/score-events", host, nil)
	require.Equal(t, http.StatusOK, list.Code)
	assert.Contains(t, list.Body.String(), `"kind":"manual"`)
	assert.Contains(t, list.Body.String(), `"kind":"reversal"`)
}

func TestBodyValidation(t *testing.T) {
	w := newWorld(t)
	host := w.hostLogin()
	g := w.startGame(host)
	// from_version eksik.
	errCode(t, w.call(http.MethodPost, "/host/game/"+g.sid+"/actions/show_question", host, obj{"request_id": uuid.NewString()}), http.StatusBadRequest, "validation_failed")
	// Boş gövde, bozuk JSON, bilinmeyen alan.
	errCode(t, w.call(http.MethodPost, "/host/game/"+g.sid+"/actions/show_question", host, nil), http.StatusBadRequest, "validation_failed")
	errCode(t, w.call(http.MethodPost, "/host/game/"+g.sid+"/actions/show_question", host, "{not json"), http.StatusBadRequest, "validation_failed")
	// Gövde sınırı.
	big := `{"from_version":1,"request_id":"` + strings.Repeat("a", 70<<10) + `"}`
	errCode(t, w.call(http.MethodPost, "/host/game/"+g.sid+"/actions/show_question", host, big), http.StatusRequestEntityTooLarge, "body_too_large")
	// Biçimsiz oturum kimliği: 404.
	errCode(t, w.call(http.MethodGet, "/host/game/not-a-uuid/score-events", host, nil), http.StatusNotFound, "not_found")
	// Desteklenmeyen dil.
	p := w.join(0)
	errCode(t, w.call(http.MethodGet, "/play/state?lang=de", p, nil), http.StatusBadRequest, "unsupported_locale")
	// Etap 2 gruptan azken oturum açılamaz değil; mevcut oturum varken ikinci açılış 409.
	errCode(t, w.call(http.MethodPost, "/host/game/sessions", host, obj{"stage_id": w.stage.ID, "request_id": uuid.NewString()}), http.StatusConflict, "session_open")
}

func TestPlayStateBeforeSessionAndLang(t *testing.T) {
	w := newWorld(t)
	host := w.hostLogin()
	p := w.join(0)
	st := data(t, w.call(http.MethodGet, "/play/state", p, nil), http.StatusOK)
	assert.Nil(t, st["session"])
	assert.Equal(t, w.teams[0].ID.String(), st["team"].(obj)["id"])
	assert.Equal(t, []any{"tr", "en"}, st["available_locales"])

	g := w.startGame(host)
	g.act("show_question", nil)
	tr := data(t, w.call(http.MethodGet, "/play/state?lang=en", p, nil), http.StatusOK)
	q := tr["question"].(obj)
	assert.Equal(t, false, q["can_answer"], "start_timer'dan önce cevap verilemez")
	opt := q["options"].([]any)[0].(obj)
	assert.Equal(t, "A", opt["label"])
	// L2b: play soru/şık metni ve medya almaz; yalnız harf.
	assert.Equal(t, []string{"id", "label"}, keysOf(opt))
	for _, k := range []string{"text", "image_url", "audio_url", "passage", "explanation"} {
		assert.NotContains(t, q, k)
	}
	assert.NotContains(t, fmtJSON(t, tr), "QUESTION-TEXT")
	assert.NotContains(t, fmtJSON(t, tr), "SORU-METNI")

	g.act("start_timer", nil)
	st = data(t, w.call(http.MethodGet, "/play/state", p, nil), http.StatusOK)
	assert.Equal(t, true, st["question"].(obj)["can_answer"])
	assert.NotNil(t, st["session"].(obj)["remaining_ms"])
	assert.Contains(t, st["session"], "version")
	assert.Contains(t, st["session"], "rev")
}

func keysOf(m obj) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

func fmtJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	require.NoError(t, err)
	return string(b)
}
