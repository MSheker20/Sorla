package controllers_test

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/controllers"
	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/realtime"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// sseEnv gerçek httptest.Server üzerinde hub'a bağlı bir test dünyasıdır. Eylemler w.call ile aynı
// engine'e (aynı hub ve Game) gider; akışlar gerçek HTTP bağlantısıyla okunur.
type sseEnv struct {
	*world
	hub *realtime.Hub
	srv *httptest.Server
}

func newSSEEnv(t *testing.T, cfg realtime.Config) *sseEnv {
	t.Helper()
	w := newWorld(t)
	hub := realtime.NewHub(cfg)
	store := repository.New(testDB)
	n := realtime.NewNotifier(hub, realtime.SessionFinderFunc(func(ctx context.Context, id uuid.UUID) (*models.GameSession, error) {
		return store.Repo(ctx).FindSession(id)
	}))
	game := services.NewGame(services.GameOptions{Store: repository.New(testDB), AnswerGrace: 250 * time.Millisecond, Notifier: n})
	t.Cleanup(game.Close)

	r := gin.New()
	r.Use(middleware.RequestID(), middleware.Recovery(), middleware.BodyLimit(middleware.DefaultBodyLimit))
	api := r.Group("/api/v1")
	w.access.WithRevoker(n)
	auth, err := services.NewAuth(services.AuthOptions{Store: store, Secret: adminSecret, BcryptCost: testCost, Revoker: n})
	require.NoError(t, err)
	w.auth = auth
	studio := services.NewStudio(services.StudioOptions{Store: repository.New(testDB), Access: w.access, Game: game, Revoker: n})
	deps := controllers.Deps{Game: game, Access: w.access, Auth: w.auth, Studio: studio, Limiter: middleware.NewLimiter(nil), Presence: n,
		PublicOrigin: "https://sorla.test"}
	routes := controllers.Register(api, deps)
	routes = append(routes, controllers.RegisterSSE(api, deps, hub)...)
	w.r, w.game, w.routes = r, game, routes

	srv := httptest.NewServer(r)
	t.Cleanup(srv.Close) // LIFO: önce hub kapanır, akışlar biter, sonra sunucu kapanır
	t.Cleanup(hub.Close)
	return &sseEnv{world: w, hub: hub, srv: srv}
}

type sseEvent struct {
	Name    string
	Data    string
	ID      string
	Comment bool
}

type sseStream struct {
	t      *testing.T
	resp   *http.Response
	cancel context.CancelFunc
	events chan sseEvent
	done   chan struct{}

	mu  sync.Mutex
	raw bytes.Buffer
}

func (e *sseEnv) request(path, token string) (*http.Response, context.CancelFunc) {
	e.t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, e.srv.URL+"/api/v1"+path, nil)
	require.NoError(e.t, err)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := e.srv.Client().Do(req)
	require.NoError(e.t, err)
	return resp, cancel
}

// open akışı açar, 200 ve PC §7.2 başlıklarını doğrular ve okuyucu goroutine'i başlatır.
func (e *sseEnv) open(path, token string) *sseStream {
	e.t.Helper()
	resp, cancel := e.request(path, token)
	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		cancel()
		e.t.Fatalf("open %s: %d %s", path, resp.StatusCode, body)
	}
	assert.Equal(e.t, "text/event-stream", resp.Header.Get("Content-Type"))
	assert.Equal(e.t, "no-store", resp.Header.Get("Cache-Control"))
	assert.Equal(e.t, "no", resp.Header.Get("X-Accel-Buffering"))
	s := &sseStream{t: e.t, resp: resp, cancel: cancel, events: make(chan sseEvent, 4096), done: make(chan struct{})}
	go s.read()
	e.t.Cleanup(s.close)
	return s
}

func (s *sseStream) read() {
	defer close(s.done)
	defer close(s.events)
	br := bufio.NewReader(s.resp.Body)
	var cur sseEvent
	for {
		line, err := br.ReadString('\n')
		s.mu.Lock()
		s.raw.WriteString(line)
		s.mu.Unlock()
		if err != nil {
			return
		}
		line = strings.TrimSuffix(line, "\n")
		switch {
		case line == "":
			if cur != (sseEvent{}) {
				s.events <- cur
			}
			cur = sseEvent{}
		case strings.HasPrefix(line, ":"):
			cur = sseEvent{Comment: true, Data: strings.TrimSpace(line[1:])}
		case strings.HasPrefix(line, "event: "):
			cur.Name = line[len("event: "):]
		case strings.HasPrefix(line, "data: "):
			cur.Data = line[len("data: "):]
		case strings.HasPrefix(line, "id: "):
			cur.ID = line[len("id: "):]
		default:
			cur = sseEvent{Name: "?unknown", Data: line}
			s.events <- cur
		}
	}
}

func (s *sseStream) close() {
	s.cancel()
	<-s.done
	_ = s.resp.Body.Close()
}

func (s *sseStream) rawBytes() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.raw.String()
}

// next bir sonraki olayı bekler; ok=false akış kapandı demektir.
func (s *sseStream) next(within time.Duration) (sseEvent, bool) {
	s.t.Helper()
	select {
	case ev, ok := <-s.events:
		return ev, ok
	case <-time.After(within):
		s.t.Fatalf("no sse event within %s", within)
		return sseEvent{}, false
	}
}

func vOf(t *testing.T, ev sseEvent) int64 {
	t.Helper()
	m := regexp.MustCompile(`^\{"v":(\d+)\}$`).FindStringSubmatch(ev.Data)
	require.NotNil(t, m, "changed data biçimi: %q", ev.Data)
	v, err := strconv.ParseInt(m[1], 10, 64)
	require.NoError(t, err)
	return v
}

// waitV v >= want olan bir `changed` gelene kadar okur (ping atlanır) ve okunan olayları döner.
func (s *sseStream) waitV(want int64, within time.Duration) []sseEvent {
	s.t.Helper()
	deadline := time.Now().Add(within)
	var seen []sseEvent
	for {
		ev, ok := s.next(time.Until(deadline))
		require.True(s.t, ok, "stream closed while waiting for v>=%d", want)
		seen = append(seen, ev)
		if ev.Name == realtime.KindChanged && vOf(s.t, ev) >= want {
			return seen
		}
	}
}

// waitClosed akış kapanana kadar okur ve olayları döner.
func (s *sseStream) waitClosed(within time.Duration) []sseEvent {
	s.t.Helper()
	deadline := time.Now().Add(within)
	var seen []sseEvent
	for {
		ev, ok := s.next(time.Until(deadline))
		if !ok {
			return seen
		}
		seen = append(seen, ev)
	}
}

var eventDataSchema = regexp.MustCompile(`^(\{"v":\d+\}|\{"reason":"revoked"\})$`)

func revOf(state obj) int64 { return int64(state["session"].(obj)["rev"].(float64)) }

// PC §5.3 L5 + §7: tam akış boyunca display/play olayları yalnızca {"v":n} / {"reason":...} taşır;
// reveal öncesi ham akışta doğru şık, is_correct, soru ve şık metni yoktur.
func TestSSEFullGameFlowNoLeak(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{})
	host := e.hostLogin()
	players := []string{e.join(0), e.join(1), e.join(2)}
	disp := e.displayKey(host)

	hs := e.open("/host/game/events", host)
	ds := e.open("/display/events", disp)
	var ps []*sseStream
	for _, p := range players {
		ps = append(ps, e.open("/play/events", p))
	}
	publics := append([]*sseStream{ds}, ps...)
	for _, s := range append([]*sseStream{hs}, publics...) {
		ev, ok := s.next(2 * time.Second) // bağlanır bağlanmaz güncel v (açık oturum yok → 0)
		require.True(t, ok)
		assert.Equal(t, "changed", ev.Name)
		assert.Equal(t, `{"v":0}`, ev.Data)
		assert.Equal(t, "0", ev.ID)
	}
	g := e.startGame(host)
	catchUp := func(state obj) {
		t.Helper()
		v := revOf(state)
		for _, s := range append([]*sseStream{hs}, publics...) {
			s.waitV(v, 3*time.Second)
		}
	}
	catchUp(g.hostState())

	for q := 0; q < 3; q++ {
		st := g.act("show_question", nil)
		catchUp(st)
		st = g.act("start_timer", nil)
		catchUp(st)
		correct, wrong, sq := g.correctOption(st), g.wrongOption(st), g.sqID(st)
		for i, p := range players {
			opt := wrong
			if i == 0 {
				opt = correct
			}
			data(t, e.answer(p, sq, opt, uuid.NewString()), http.StatusCreated)
		}
		catchUp(g.hostState()) // birleştirilmiş cevap olayı son v ile gelir
		st = g.act("close", nil)
		catchUp(st)

		// Reveal öncesi ham akış taraması (display + play).
		forbidden := []string{correct, "is_correct", "correct_option_id", "explanation", e.expl[e.qs[q].ID],
			"SORU-METNI", "QUESTION-TEXT", "Şık"}
		for _, o := range e.opts[e.qs[q].ID] {
			forbidden = append(forbidden, o.ID.String())
		}
		for i, s := range publics {
			raw := s.rawBytes()
			for _, f := range forbidden {
				assert.NotContains(t, raw, f, "akış %d, soru %d", i, q+1)
			}
		}

		st = g.act("reveal", nil)
		catchUp(st)
		st = g.act("show_scoreboard", nil)
		catchUp(st)
	}
	catchUp(g.act("end_stage", nil))
	catchUp(g.act("finalize", nil))

	// Tüm akışların tüm olayları şemaya uyar.
	for i, s := range publics {
		s.close()
		assertEventSchema(t, s, i)
	}
	hs.close()
	require.Eventually(t, func() bool { return e.hub.Streams() == 0 }, 2*time.Second, 10*time.Millisecond,
		"kopan istemcilerin aboneliği kaldırılmalı")
}

// assertEventSchema kapalı akışın her satırının PC §5.3 L5 şemasına uyduğunu doğrular.
func assertEventSchema(t *testing.T, s *sseStream, i int) {
	t.Helper()
	for _, line := range strings.Split(s.rawBytes(), "\n") {
		switch {
		case line == "", line == ": ping", strings.HasPrefix(line, "id: "):
		case strings.HasPrefix(line, "event: "):
			assert.Contains(t, []string{"event: changed", "event: revoked"}, line, "akış %d", i)
		case strings.HasPrefix(line, "data: "):
			assert.Regexp(t, eventDataSchema, strings.TrimPrefix(line, "data: "), "akış %d", i)
		default:
			t.Errorf("akış %d: beklenmeyen satır %q", i, line)
		}
	}
}

// PC §5.3 L5 açık giriş modunda + Faz 4.5 kabulü: oyuncular PIN + adla girer, host lobide bir grubu
// çıkarır (cihazına `revoked`), oyun tek etapta biter ve PIN geçersizleşir.
func TestSSEOpenModeFlowNoLeak(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{})
	pin, err := services.GeneratePIN()
	require.NoError(t, err)
	require.NoError(t, testDB.Model(&models.Game{}).Where("id = ?", e.gm.ID).
		Updates(map[string]any{"join_mode": models.JoinOpen, "quiz_id": e.quiz.ID, "competition_id": nil, "pin": pin}).Error)
	host := e.hostLogin()
	g := e.startGame(host)
	disp := e.displayKey(host)

	joinOpen := func(name string) (string, string) {
		d := data(t, e.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": name}), http.StatusCreated)
		return d["player_token"].(string), d["team"].(obj)["id"].(string)
	}
	p1, _ := joinOpen("Kartallar")
	p2, _ := joinOpen("Şahinler")
	gone, goneTeam := joinOpen("Davetsiz")
	errCode(t, e.call(http.MethodPost, "/play/join", "", obj{"pin": pin, "team_name": "kartallar"}), http.StatusConflict, "team_name_taken")

	ds := e.open("/display/events", disp)
	ps := []*sseStream{e.open("/play/events", p1), e.open("/play/events", p2)}
	gs := e.open("/play/events", gone)
	publics := append([]*sseStream{ds}, ps...)
	catchUp := func(state obj) {
		t.Helper()
		for _, s := range publics {
			s.waitV(revOf(state), 3*time.Second)
		}
	}

	// Host lobide grubu çıkarır: cihazın akışı revoked ile kapanır, belirteci geçersizdir.
	data(t, e.call(http.MethodDelete, "/host/game/teams/"+goneTeam, host, nil), http.StatusOK)
	evs := gs.waitClosed(3 * time.Second)
	require.NotEmpty(t, evs)
	assert.Equal(t, realtime.KindRevoked, evs[len(evs)-1].Name)
	errCode(t, e.call(http.MethodGet, "/play/state", gone, nil), http.StatusUnauthorized, "unauthorized")
	for _, tm := range data(t, e.call(http.MethodGet, "/display/state", disp, nil), http.StatusOK)["teams"].([]any) {
		assert.NotEqual(t, goneTeam, tm.(obj)["id"], "çıkarılan grup listede kalmamalı")
	}

	// Host katılımı kapatır: display PIN ve QR adresini almaz, yeni grup giremez; açınca geri gelir.
	displayState := func() obj { return data(t, e.call(http.MethodGet, "/display/state", disp, nil), http.StatusOK) }
	errCode(t, e.call(http.MethodPut, "/host/game/join", host, obj{}), http.StatusBadRequest, "validation_failed")
	errCode(t, e.call(http.MethodPut, "/host/game/join", p1, obj{"closed": true}), http.StatusForbidden, "forbidden")
	data(t, e.call(http.MethodPut, "/host/game/join", host, obj{"closed": true}), http.StatusOK)
	errCode(t, e.call(http.MethodPost, "/play/pin", "", obj{"pin": pin}), http.StatusConflict, "join_closed")
	assert.Equal(t, true, displayState()["join_closed"])
	assert.NotContains(t, displayState(), "join")
	assert.Equal(t, true, data(t, e.call(http.MethodGet, "/host/game/state", host, nil), http.StatusOK)["game"].(obj)["join_closed"])
	data(t, e.call(http.MethodPut, "/host/game/join", host, obj{"closed": false}), http.StatusOK)
	assert.Contains(t, displayState(), "join")
	_, extra := joinOpen("Fazladan")
	assert.EqualValues(t, 1, data(t, e.call(http.MethodPost, "/host/game/teams/remove", host, obj{"team_ids": []string{extra}}), http.StatusOK)["removed"])

	st := g.act("show_question", nil)
	catchUp(st)
	st = g.act("start_timer", nil)
	catchUp(st)
	correct, wrong, sq := g.correctOption(st), g.wrongOption(st), g.sqID(st)
	data(t, e.answer(p1, sq, correct, uuid.NewString()), http.StatusCreated)
	data(t, e.answer(p2, sq, wrong, uuid.NewString()), http.StatusCreated)
	st = g.act("close", nil)
	catchUp(st)
	forbidden := []string{correct, "is_correct", "correct_option_id", "explanation", e.expl[e.qs[0].ID], "SORU-METNI", "QUESTION-TEXT", "Şık", pin}
	for i, s := range publics {
		for _, f := range forbidden {
			assert.NotContains(t, s.rawBytes(), f, "akış %d", i)
		}
	}
	catchUp(g.act("reveal", nil))
	catchUp(g.act("show_scoreboard", nil))
	catchUp(g.act("end_stage", nil))
	fin := g.act("finalize", nil)
	assert.Equal(t, "finished", fin["session"].(obj)["status"])
	catchUp(fin)

	// Tek etap: oyun biter, PIN boşalır.
	var gm models.Game
	require.NoError(t, testDB.First(&gm, "id = ?", e.gm.ID).Error)
	assert.Equal(t, models.GameFinished, gm.Status)
	assert.Nil(t, gm.PIN)
	errCode(t, e.call(http.MethodPost, "/play/pin", "", obj{"pin": pin}), http.StatusNotFound, "invalid_pin")

	for i, s := range append(publics, gs) {
		s.close()
		assertEventSchema(t, s, i)
	}
}

func TestSSEInitialChangedCarriesOpenSessionRev(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{})
	host := e.hostLogin()
	g := e.startGame(host)
	st := g.act("show_question", nil)
	disp := e.displayKey(host)
	ds := e.open("/display/events", disp)
	ev, ok := ds.next(2 * time.Second)
	require.True(t, ok)
	assert.Equal(t, revOf(st), vOf(t, ev))
	assert.Equal(t, strconv.FormatInt(revOf(st), 10), ev.ID)
}

func displayKeyID(t *testing.T, e *sseEnv, host string) (string, string) {
	t.Helper()
	key := e.displayKey(host)
	rec := e.call(http.MethodGet, "/host/display-sessions", host, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	var env struct {
		Data []obj `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &env))
	require.Len(t, env.Data, 1)
	return key, env.Data[0]["id"].(string)
}

func expectRevoked(t *testing.T, s *sseStream) {
	t.Helper()
	evs := s.waitClosed(3 * time.Second)
	var names []string
	for _, ev := range evs {
		if ev.Name == realtime.KindRevoked {
			assert.Equal(t, `{"reason":"revoked"}`, ev.Data)
		}
		if !ev.Comment {
			names = append(names, ev.Name)
		}
	}
	require.NotEmpty(t, names)
	assert.Equal(t, realtime.KindRevoked, names[len(names)-1], "son olay revoked, ardından akış kapanır")
}

func TestSSERevokedDisplaySessionStreamCloses(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{})
	host := e.hostLogin()
	key, id := displayKeyID(t, e, host)
	ds := e.open("/display/events", key)
	_, _ = ds.next(2 * time.Second)

	data(t, e.call(http.MethodDelete, "/host/display-sessions/"+id, host, nil), http.StatusOK)
	expectRevoked(t, ds)

	resp, cancel := e.request("/display/events", key)
	defer cancel()
	defer func() { _ = resp.Body.Close() }()
	assert.Equal(t, http.StatusUnauthorized, resp.StatusCode)
}

func TestSSERevokedPlayerAndHostStreams(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{})
	host := e.hostLogin()
	p0a, p0b, p1, p2 := e.join(0), e.join(0), e.join(1), e.join(2)
	sa, sb, s1 := e.open("/play/events", p0a), e.open("/play/events", p0b), e.open("/play/events", p1)
	s2 := e.open("/play/events", p2)
	for _, s := range []*sseStream{sa, sb, s1, s2} {
		_, _ = s.next(2 * time.Second)
	}

	// Kod döndürme (admin): grubun tüm cihazları.
	data(t, e.call(http.MethodPost, "/competition-teams/"+e.qteams[0].ID.String()+"/rotate-code", e.adminToken(), nil), http.StatusOK)
	expectRevoked(t, sa)
	expectRevoked(t, sb)
	// Player kendi oturumunu kapatır.
	data(t, e.call(http.MethodDelete, "/play/session", p1, nil), http.StatusOK)
	expectRevoked(t, s1)
	// Host cihazı iptal eder.
	rec := e.call(http.MethodGet, "/host/game/teams/"+e.teams[2].ID.String()+"/devices", host, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	list := decode(t, rec)["data"].([]any)
	require.Len(t, list, 1)
	devID := list[0].(obj)["id"].(string)
	data(t, e.call(http.MethodDelete, "/host/game/teams/"+e.teams[2].ID.String()+"/devices/"+devID, host, nil), http.StatusOK)
	expectRevoked(t, s2)

	// Host çıkışı.
	hs := e.open("/host/game/events", host)
	_, _ = hs.next(2 * time.Second)
	data(t, e.call(http.MethodDelete, "/host/sessions/current", host, nil), http.StatusOK)
	expectRevoked(t, hs)
}

// Admin kod döndürme (stüdyo ucu) grubun cihaz akışlarına `revoked` gönderir (PC §8.4).
func TestSSEAdminRotateCodeRevokesDevices(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{})
	res, err := e.auth.Login(t.Context(), testOwnerEmail, adminPass) // dünya içeriğinin sahibi (S42)
	require.NoError(t, err)
	p0, p1 := e.join(0), e.join(1)
	s0, s1 := e.open("/play/events", p0), e.open("/play/events", p1)
	_, _ = s0.next(2 * time.Second)
	_, _ = s1.next(2 * time.Second)
	host := e.hostLogin()
	hs := e.open("/host/game/events", host)
	_, _ = hs.next(2 * time.Second)
	data(t, e.call(http.MethodPost, "/competition-teams/"+e.qteams[0].ID.String()+"/rotate-code", res.Token, nil), http.StatusOK)
	expectRevoked(t, s0)
	// Başka grubun akışı etkilenmez.
	assert.Equal(t, http.StatusOK, e.call(http.MethodGet, "/play/state", p1, nil).Code)
	// "Tüm oturumları kapat" açık oyunların host oturumlarını da kapatır.
	data(t, e.call(http.MethodPost, "/me/sessions/revoke-all", res.Token, obj{"current_password": adminPass}), http.StatusOK)
	expectRevoked(t, hs)
	errCode(t, e.call(http.MethodGet, "/host/game/state", host, nil), http.StatusUnauthorized, "unauthorized")
}

// Kancanın görmediği iptal (doğrudan servis çağrısı) ping tikindeki belirteç denetimiyle yakalanır.
func TestSSEPeriodicRevalidationAndPing(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{Ping: 40 * time.Millisecond})
	host := e.hostLogin()
	key, id := displayKeyID(t, e, host)
	ds := e.open("/display/events", key)
	_, _ = ds.next(2 * time.Second)
	ev, ok := ds.next(2 * time.Second)
	require.True(t, ok)
	assert.True(t, ev.Comment)
	assert.Equal(t, "ping", ev.Data)

	require.NoError(t, e.access.RevokeDisplaySession(t.Context(), e.gm.ID, uuid.MustParse(id)))
	expectRevoked(t, ds)
}

func TestSSELifetimeEndsStream(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{Ping: 30 * time.Millisecond, Lifetime: 250 * time.Millisecond})
	host := e.hostLogin()
	start := time.Now()
	hs := e.open("/host/game/events", host)
	evs := hs.waitClosed(3 * time.Second)
	assert.GreaterOrEqual(t, time.Since(start), 240*time.Millisecond, "%+v", evs)
	pings := 0
	for _, ev := range evs {
		if ev.Comment {
			pings++
		}
	}
	assert.GreaterOrEqual(t, pings, 2)
}

func TestSSEUnauthorizedAndWrongRole(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{})
	player := e.join(0)
	cases := []struct {
		path, token string
		status      int
		code        string
	}{
		{"/display/events", "", http.StatusUnauthorized, "unauthorized"},
		{"/play/events", "spk_nope", http.StatusUnauthorized, "unauthorized"},
		{"/host/game/events", "garbage", http.StatusUnauthorized, "unauthorized"},
		{"/display/events", player, http.StatusForbidden, "forbidden"},
		{"/host/game/events", player, http.StatusForbidden, "forbidden"},
	}
	for _, c := range cases {
		resp, cancel := e.request(c.path, c.token)
		body, err := io.ReadAll(resp.Body)
		require.NoError(t, err)
		_ = resp.Body.Close()
		cancel()
		assert.Equal(t, c.status, resp.StatusCode, c.path)
		assert.JSONEq(t, `{"success":false,"error":"`+c.code+`"}`, string(body), c.path)
	}
	assert.Equal(t, 0, e.hub.Streams())
}

func TestSSEStreamLimit503(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{MaxStreams: 1})
	host := e.hostLogin()
	hs := e.open("/host/game/events", host)
	_, _ = hs.next(2 * time.Second)

	resp, cancel := e.request("/play/events", e.join(0))
	defer cancel()
	body, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	_ = resp.Body.Close()
	assert.Equal(t, http.StatusServiceUnavailable, resp.StatusCode)
	assert.NotEmpty(t, resp.Header.Get("Retry-After"))
	assert.JSONEq(t, `{"success":false,"error":"stream_limit"}`, string(body))
}

func TestSSEPerTokenLimitClosesOldest(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{})
	host := e.hostLogin()
	var ss []*sseStream
	for i := 0; i < 4; i++ {
		s := e.open("/host/game/events", host)
		_, _ = s.next(2 * time.Second)
		ss = append(ss, s)
	}
	ss[0].waitClosed(2 * time.Second)
	assert.Equal(t, 3, e.hub.Streams())
}

func TestSSEHubShutdownClosesStreams(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{})
	host := e.hostLogin()
	hs := e.open("/host/game/events", host)
	_, _ = hs.next(2 * time.Second)
	e.hub.Close()
	hs.waitClosed(2 * time.Second)

	resp, cancel := e.request("/host/game/events", host)
	defer cancel()
	_ = resp.Body.Close()
	assert.Equal(t, http.StatusServiceUnavailable, resp.StatusCode)
}

func TestSSEHostConnectedFollowsHostStream(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{HostGrace: 100 * time.Millisecond})
	host := e.hostLogin()
	disp := e.displayKey(host)
	g := e.startGame(host)
	time.Sleep(150 * time.Millisecond) // hub açılış toleransı geçsin
	hc := func() any {
		return data(t, e.call(http.MethodGet, "/display/state", disp, nil), http.StatusOK)["session"].(obj)["host_connected"]
	}
	assert.Equal(t, false, hc())

	ds := e.open("/display/events", disp)
	_, _ = ds.next(2 * time.Second)
	hs := e.open("/host/game/events", host)
	ev, ok := ds.next(2 * time.Second) // host bağlandı → display'e changed
	require.True(t, ok)
	assert.Equal(t, realtime.KindChanged, ev.Name)
	assert.Equal(t, true, hc())

	hs.close()
	ev, ok = ds.next(2 * time.Second) // tolerans bitti → changed
	require.True(t, ok)
	assert.Equal(t, realtime.KindChanged, ev.Name)
	assert.Equal(t, false, hc())
	_ = g
}

// Akışı durmadan açıp kapatan istemci sınırlanır (her açılış host'a olay yollar).
func TestSSEReconnectRateLimited(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{})
	tok := e.join(0)
	codes := map[int]int{}
	for range 20 {
		resp, cancel := e.request("/play/events", tok)
		codes[resp.StatusCode]++
		cancel()
		_ = resp.Body.Close()
	}
	assert.GreaterOrEqual(t, codes[http.StatusOK], 10)
	assert.Positive(t, codes[http.StatusTooManyRequests])
}
