// Command load, Sorla için yük ve SSE toparlanma testidir (ROADMAP Faz 4, paket E).
//
// Ne yapar: 1 host + 1 display + N grup cihazı (varsayılan 20) aynı yarışmaya bağlanır, hepsi SSE
// akışı açar. Her turda host soruyu gösterir ve süreyi başlatır; her grup `changed` olayını alıp durumu
// çeker, sonra tüm gruplar bir bariyerden aynı anda `POST /play/answers` gönderir. Ölçülenler:
//   - cevap gönderim gecikmesi (p50/p95/p99; kabul: p95 < -p95-limit, varsayılan 300 ms)
//   - host eylemi → her istemcide SSE `changed` teslimi (fan-out)
//   - son cevap → display'de `changed` (150 ms birleştirme penceresi dahil)
//   - durum ucu (GET …/state) gecikmesi
//
// Toparlanma senaryosu (-reconnect-round): display ve birkaç grup cihazının akışı süre başlamadan
// koparılır; kopukken süre başlar ve cevaplar verilir; yeniden bağlanınca ilk olayın güncel `v` ile
// geldiği ve durumun (answering, grubun cevabı, display'de cevaplayan grup sayısı) doğru toparlandığı
// doğrulanır. İsteğe bağlı -stall: hiç okunmayan bir SSE akışı açık tutulur (hub bloklanmamalı).
//
// Yalnızca standart kütüphane kullanır; ayrı bir veritabanına karşı çalışan yerel test API'si ister.
// Test DB'si (docker compose --profile test, 127.0.0.1:55432) silinmez; yük testi kendi veritabanını
// (sorla_load) kullanır. e2e API'si 18080'i kullandığından bu API 18090'da açılır:
//
//	docker exec sorla-test-db psql -U sorla -d sorla_test -c 'CREATE DATABASE sorla_load'   # bir kez
//	export DATABASE_URL='postgres://sorla:sorla_test@localhost:55432/sorla_load?sslmode=disable'
//	export APP_ENV=development PORT=18090 JWT_SECRET=load-local-dev-placeholder-secret-0123456789
//	export LOG_LEVEL=warn
//	cd backend
//	SEED_ADMIN_EMAIL=load-admin@example.test SEED_ADMIN_PASSWORD=load-local-admin-pass-0123 go run ./cmd/seed
//	go run ./cmd/api &                                                     # ayrı terminalde
//	LOAD_ADMIN_PASSWORD=load-local-admin-pass-0123 go run ./test/load -admin load-admin@example.test -api http://127.0.0.1:18090
//
// Her çalıştırma yeni bir quiz (rounds soru) ve açık girişli yeni bir oyun açar; gruplar PIN + grup adıyla
// katılır (Faz 5 prova senaryosu), display host'un biletiyle bağlanır. Her çalıştırma kendi quiz'ini açtığından veritabanını
// yeniden kurmak gerekmez.
//
// Sanal oyuncu modu (-pin): oyunu stüdyodan siz açıp host ekranından yönetirsiniz, araç yalnız PIN'le katılan
// telefonları taklit eder (bots.go). Yönetici şifresi istemez. Canlı sitede yalnız site sahibi, oynanan başka
// oyun yokken çalıştırır:
//
//	go run ./test/load -api https://sorla.msheker.dev -teams 100 -pin <oyun PIN'i>
//
// Çıkış kodu: 0 başarılı; 1 kabul ölçütü ya da doğrulama başarısız.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"sort"
	"strings"
	"sync"
	"time"
)

type sessionDTO struct {
	ID      string `json:"id"`
	Status  string `json:"status"`
	Version int64  `json:"version"`
	Rev     int64  `json:"rev"`
	// NextFinalView yalnız host durumunda: büyük finalin sıradaki adımı.
	NextFinalView string `json:"next_final_view"`
}

type optionDTO struct {
	ID string `json:"id"`
}

type hostState struct {
	Session  *sessionDTO `json:"session"`
	Question *struct {
		SQID    string      `json:"sq_id"`
		Options []optionDTO `json:"options"`
	} `json:"question"`
	Teams []struct {
		ID     string `json:"id"`
		Answer *struct {
			OptionID string `json:"option_id"`
		} `json:"answer"`
	} `json:"teams"`
	Results *struct {
		Tie *struct {
			TeamIDs []string `json:"team_ids"`
		} `json:"tie"`
	} `json:"results"`
}

type playState struct {
	Session  *sessionDTO `json:"session"`
	Question *struct {
		SQID      string      `json:"sq_id"`
		CanAnswer bool        `json:"can_answer"`
		Options   []optionDTO `json:"options"`
	} `json:"question"`
	MyAnswer *struct {
		OptionID string `json:"option_id"`
	} `json:"my_answer"`
}

type displayState struct {
	Session *sessionDTO `json:"session"`
	Teams   []struct {
		Answered *bool `json:"answered"`
	} `json:"teams"`
}

type player struct {
	idx    int
	teamID string
	api    *api
	sse    *sseConn
	option string // bu turda gönderdiği şık
}

type config struct {
	base           string
	adminEmail     string
	adminPassword  string
	teams          int
	rounds         int
	reconnectRound int
	reconnectN     int
	stall          bool
	p95Limit       time.Duration
	timeout        time.Duration
}

type runner struct {
	cfg     config
	host    *api
	display *api
	hostSSE *sseConn
	dispSSE *sseConn
	stalled *sseConn
	players []*player
	admin   *api
	gameID  string
	session sessionDTO

	answerLat  series
	stateLat   series
	fanout     series
	answerToDS series
	reconnLat  series
	finalWave  series
	actionLat  series

	errMu    sync.Mutex
	errs     map[string]int
	failures []string
}

func main() {
	var cfg config
	var bots botConfig
	flag.StringVar(&bots.pin, "pin", "", "açık giriş oyununun PIN'i: yalnız sanal oyuncu olarak katıl")
	flag.DurationVar(&bots.joinSpread, "join-spread", 20*time.Second, "-pin: katılımların yayıldığı süre (0: hepsi aynı anda)")
	flag.DurationVar(&bots.answerSpread, "answer-spread", 15*time.Second, "-pin: cevapların yayıldığı süre (0: hepsi aynı anda)")
	flag.DurationVar(&bots.maxRun, "max-run", time.Hour, "-pin: en uzun çalışma süresi")
	flag.StringVar(&cfg.base, "api", "http://127.0.0.1:18090", "test API kök adresi")
	flag.StringVar(&cfg.adminEmail, "admin", "", "yönetici e-postası (seed'deki)")
	flag.IntVar(&cfg.teams, "teams", 20, "eşzamanlı grup sayısı (yarışmada en az bu kadar grup olmalı)")
	flag.IntVar(&cfg.rounds, "rounds", 10, "en fazla tur (soru) sayısı")
	flag.IntVar(&cfg.reconnectRound, "reconnect-round", 2, "SSE kopup bağlanma senaryosunun turu (0: kapalı)")
	flag.IntVar(&cfg.reconnectN, "reconnect-players", 5, "senaryoda akışı koparılan grup cihazı sayısı")
	flag.BoolVar(&cfg.stall, "stall", true, "hiç okunmayan ek bir SSE akışı açık tut")
	flag.DurationVar(&cfg.p95Limit, "p95-limit", 300*time.Millisecond, "cevap gönderim p95 kabul sınırı")
	flag.DurationVar(&cfg.timeout, "timeout", 10*time.Second, "tek bekleme için üst sınır")
	flag.Parse()
	cfg.base = strings.TrimRight(cfg.base, "/")
	cfg.adminPassword = os.Getenv("LOAD_ADMIN_PASSWORD") // şifre komut satırına/geçmişe yazılmaz
	if bots.pin == "" && (cfg.adminEmail == "" || cfg.adminPassword == "") {
		fmt.Fprintln(os.Stderr, "load: -admin ve LOAD_ADMIN_PASSWORD ortam değişkeni gerekli (dosya başındaki kullanım notuna bakın)")
		os.Exit(2)
	}
	r := &runner{cfg: cfg, errs: map[string]int{}}
	r.answerLat.name = "cevap POST /play/answers"
	r.stateLat.name = "durum GET …/state"
	r.fanout.name = "host eylemi → SSE changed (fan-out)"
	r.answerToDS.name = "son cevap → display changed"
	r.reconnLat.name = "yeniden bağlanma → ilk changed"
	r.actionLat.name = "host eylemi POST"
	r.finalWave.name = "oyun sonu: herkesin durumu çekmesi"

	var err error
	if bots.pin != "" {
		b := newBotRun(r, bots)
		err = b.run()
		b.report()
	} else {
		err = r.run()
		r.cleanup()
		r.report()
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "load: HATA:", err)
		os.Exit(1)
	}
	if len(r.failures) > 0 || r.errorCount() > 0 || r.answerLat.summary().N == 0 {
		os.Exit(1)
	}
	if p95 := r.answerLat.summary().P95; p95 >= cfg.p95Limit {
		fmt.Fprintf(os.Stderr, "load: KABUL DIŞI: cevap p95 %s ms ≥ %s\n", ms(p95), cfg.p95Limit)
		os.Exit(1)
	}
}

func (r *runner) ctx() (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.Background(), r.cfg.timeout)
}

func (r *runner) fail(format string, args ...any) {
	r.errMu.Lock()
	r.failures = append(r.failures, fmt.Sprintf(format, args...))
	r.errMu.Unlock()
}

func (r *runner) countErr(kind string, err error) {
	code := err.Error()
	var ae *apiError
	if errors.As(err, &ae) {
		code = fmt.Sprintf("%d %s", ae.Status, ae.Code)
	}
	r.errMu.Lock()
	r.errs[kind+": "+code]++
	r.errMu.Unlock()
}

func (r *runner) errorCount() int {
	r.errMu.Lock()
	defer r.errMu.Unlock()
	n := 0
	for _, v := range r.errs {
		n += v
	}
	return n
}

func (r *runner) run() error {
	if err := r.setup(); err != nil {
		return err
	}
	for round := 1; round <= r.cfg.rounds; round++ {
		more, err := r.round(round)
		if err != nil {
			return fmt.Errorf("tur %d: %w", round, err)
		}
		if !more {
			break
		}
	}
	return r.final()
}

// final oyunu bitirir, büyük final adımlarını ilerletir ve özet görünümünü değiştirir: her adımda
// bütün istemciler durumu yeniden çeker.
func (r *runner) final() error {
	step := func(action string, extra map[string]any) (*hostState, error) {
		t0, st, err := r.action(action, extra)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", action, err)
		}
		r.measureFanout(t0, r.session.Rev, r.allSSE())
		if action != "end_stage" {
			t := time.Now()
			r.stateWave()
			r.finalWave.add(time.Since(t))
		}
		return st, nil
	}
	st, err := step("end_stage", nil)
	if err != nil {
		return err
	}
	var extra map[string]any
	if st.Results != nil && st.Results.Tie != nil { // ortak birincilik
		extra = map[string]any{"tie_resolution": map[string]any{"advancing_team_ids": st.Results.Tie.TeamIDs}}
	}
	if _, err := step("finalize", extra); err != nil {
		return err
	}
	for r.session.NextFinalView != "" {
		if _, err := step("set_final_view", map[string]any{"view": r.session.NextFinalView}); err != nil {
			return err
		}
	}
	for _, view := range []string{"hardest", "podium"} {
		if _, err := step("set_final_view", map[string]any{"view": view}); err != nil {
			return err
		}
	}
	return nil
}

func (r *runner) setup() error {
	ctx, cancel := r.ctx()
	defer cancel()
	pub := &api{base: r.cfg.base + "/api/v1", client: newClient()}
	var login struct {
		Token string `json:"token"`
	}
	if _, err := pub.do(ctx, "POST", "/auth/login", map[string]any{"email": r.cfg.adminEmail, "password": r.cfg.adminPassword}, &login); err != nil {
		return fmt.Errorf("yönetici girişi: %w", err)
	}
	r.admin = &api{base: pub.base, token: login.Token, client: newClient()}
	en := func(v string) map[string]string { return map[string]string{"en": v} }
	var quiz struct {
		ID string `json:"id"`
	}
	if _, err := r.admin.do(ctx, "POST", "/quizzes", map[string]any{"title": en("load-test"), "content_locales": []string{"en"}, "default_locale": "en"}, &quiz); err != nil {
		return fmt.Errorf("quiz: %w", err)
	}
	for i := 1; i <= r.cfg.rounds; i++ {
		opts := []map[string]any{}
		for j, l := range []string{"A", "B", "C", "D"} {
			opts = append(opts, map[string]any{"text": en(fmt.Sprintf("option %d%s", i, l)), "is_correct": j == 0})
		}
		if _, err := r.admin.do(ctx, "POST", "/quizzes/"+quiz.ID+"/questions", map[string]any{"text": en(fmt.Sprintf("question %d", i)), "time_limit_sec": 60, "options": opts}, nil); err != nil {
			return fmt.Errorf("soru %d: %w", i, err)
		}
	}
	var opened struct {
		Game struct {
			ID string `json:"id"`
		} `json:"game"`
		HostToken string `json:"host_token"`
	}
	if _, err := r.admin.do(ctx, "POST", "/quizzes/"+quiz.ID+"/games", map[string]any{"request_id": newRequestID()}, &opened); err != nil {
		return fmt.Errorf("oyun açma: %w", err)
	}
	r.gameID = opened.Game.ID
	r.host = &api{base: pub.base, token: opened.HostToken, client: newClient()}
	var game struct {
		PIN string `json:"pin"`
	}
	if _, err := r.admin.do(ctx, "GET", "/games/"+r.gameID, nil, &game); err != nil {
		return fmt.Errorf("oyun: %w", err)
	}

	var ticket struct {
		URL string `json:"display_url"`
	}
	if _, err := r.host.do(ctx, "POST", "/host/display-tickets", map[string]any{"label": "load-test"}, &ticket); err != nil {
		return fmt.Errorf("display bileti: %w", err)
	}
	_, t, ok := strings.Cut(ticket.URL, "#t=")
	if !ok {
		return fmt.Errorf("display bileti adresi beklenmedik biçimde")
	}
	var claim struct {
		Token string `json:"display_token"`
	}
	if _, err := pub.do(ctx, "POST", "/display/claim", map[string]any{"ticket": t}, &claim); err != nil {
		return fmt.Errorf("display bağlama: %w", err)
	}
	r.display = &api{base: pub.base, token: claim.Token, client: newClient()}

	for i := 0; i < r.cfg.teams; i++ {
		var joined struct {
			PlayerToken string `json:"player_token"`
			Team        struct {
				ID string `json:"id"`
			} `json:"team"`
		}
		if _, err := pub.do(ctx, "POST", "/play/join", map[string]any{"pin": game.PIN, "team_name": fmt.Sprintf("load-%02d", i+1)}, &joined); err != nil {
			return fmt.Errorf("grup %d katılım: %w", i+1, err)
		}
		r.players = append(r.players, &player{idx: i, teamID: joined.Team.ID,
			api: &api{base: pub.base, token: joined.PlayerToken, client: newClient()}})
	}

	// Akışlar eşzamanlı açılır (aynı anda bağlanan sınıf senaryosu).
	var wg sync.WaitGroup
	var mu sync.Mutex
	var firstErr error
	open := func(path, token, name string, dst **sseConn) {
		defer wg.Done()
		c, err := openSSE(r.cfg.base, "/api/v1"+path, token, name)
		mu.Lock()
		defer mu.Unlock()
		if err != nil && firstErr == nil {
			firstErr = err
		}
		*dst = c
	}
	wg.Add(2 + len(r.players))
	go open("/host/game/events", r.host.token, "host", &r.hostSSE)
	go open("/display/events", r.display.token, "display", &r.dispSSE)
	for _, p := range r.players {
		go open("/play/events", p.api.token, fmt.Sprintf("player-%02d", p.idx+1), &p.sse)
	}
	wg.Wait()
	if firstErr != nil {
		return firstErr
	}
	for _, c := range r.allSSE() {
		ev, err := c.first(r.cfg.timeout)
		if err != nil {
			return err
		}
		if ev.Kind != "changed" {
			r.fail("%s: ilk olay %q (changed bekleniyordu)", c.name, ev.Kind)
		}
	}
	if r.cfg.stall {
		c, err := openStalledSSE(r.cfg.base, "/api/v1/play/events", r.players[0].api.token)
		if err != nil {
			return fmt.Errorf("okunmayan akış: %w", err)
		}
		r.stalled = c
	}

	var hs hostState
	if _, err := r.host.do(ctx, "GET", "/host/game/state", nil, &hs); err != nil {
		return fmt.Errorf("host durumu: %w", err)
	}
	if hs.Session == nil || terminal(hs.Session.Status) {
		return errors.New("yeni oyunun lobi oturumu yok")
	}
	r.session = *hs.Session
	fmt.Printf("hazır: %d grup, 1 display, 1 host; oturum %s (%s, rev %d)\n", len(r.players), r.session.ID, r.session.Status, r.session.Rev)
	return nil
}

func terminal(status string) bool {
	return status == "finished" || status == "aborted"
}

func (r *runner) allSSE() []*sseConn {
	out := []*sseConn{r.hostSSE, r.dispSSE}
	for _, p := range r.players {
		out = append(out, p.sse)
	}
	return out
}

// action host eylemini uygular ve yanıttaki oturumu saklar; isteğin başladığı anı döner.
func (r *runner) action(name string, extra map[string]any) (time.Time, *hostState, error) {
	ctx, cancel := r.ctx()
	defer cancel()
	body := map[string]any{"from_version": r.session.Version, "request_id": newRequestID()}
	for k, v := range extra {
		body[k] = v
	}
	var res struct {
		Applied bool      `json:"applied"`
		State   hostState `json:"state"`
	}
	t0 := time.Now()
	_, err := r.host.do(ctx, "POST", "/host/game/"+r.session.ID+"/actions/"+name, body, &res)
	if err != nil {
		return t0, nil, err
	}
	r.actionLat.add(time.Since(t0))
	if res.State.Session != nil {
		r.session = *res.State.Session
	}
	return t0, &res.State, nil
}

// measureFanout bağlı her akışta v>=rev olan `changed`'in host isteğinin başından itibaren varış süresi.
func (r *runner) measureFanout(t0 time.Time, rev int64, conns []*sseConn) {
	var wg sync.WaitGroup
	for _, c := range conns {
		wg.Add(1)
		go func(c *sseConn) {
			defer wg.Done()
			at, err := c.waitV(rev, r.cfg.timeout)
			if err != nil {
				r.countErr("sse", err)
				return
			}
			r.fanout.add(at.Sub(t0))
		}(c)
	}
	wg.Wait()
}

func (r *runner) round(n int) (bool, error) {
	if r.session.Status == "answering" || r.session.Status == "paused" || r.session.Status == "locked" {
		if _, _, err := r.action("reveal", nil); err != nil {
			return false, fmt.Errorf("reveal (önceki tur): %w", err)
		}
	}
	t0, st, err := r.action("show_question", nil)
	if err != nil {
		var ae *apiError
		if errors.As(err, &ae) && ae.Status == 409 {
			fmt.Printf("tur %d: soru kalmadı (%s), bitiyor\n", n, ae.Code)
			return false, nil
		}
		return false, fmt.Errorf("show_question: %w", err)
	}
	if st.Question == nil {
		return false, errors.New("show_question sonrası soru yok")
	}
	r.measureFanout(t0, r.session.Rev, r.allSSE())

	reconnect := n == r.cfg.reconnectRound
	var cut []*player
	if reconnect {
		// Süre başlamadan display ve ilk K grubun akışı kopar: geçişi ve cevapları kaçıracaklar.
		r.dispSSE.close()
		for i := 0; i < r.cfg.reconnectN && i < len(r.players); i++ {
			r.players[i].sse.close()
			cut = append(cut, r.players[i])
		}
	}

	t0, _, err = r.action("start_timer", nil)
	if err != nil {
		return false, fmt.Errorf("start_timer: %w", err)
	}
	connected := []*sseConn{r.hostSSE}
	if !reconnect {
		connected = append(connected, r.dispSSE)
	}
	for _, p := range r.players {
		if !p.sse.isDone() {
			connected = append(connected, p.sse)
		}
	}
	r.measureFanout(t0, r.session.Rev, connected)

	// Her grup (changed sonrası) durumu çeker, sonra bariyerde bekler ve hep birlikte cevap gönderir.
	ready := sync.WaitGroup{}
	start := make(chan struct{})
	var doneMu sync.Mutex
	var lastDone time.Time
	var wg sync.WaitGroup
	for _, p := range r.players {
		wg.Add(1)
		ready.Add(1)
		go func(p *player) {
			defer wg.Done()
			ps, err := r.playState(p)
			if err != nil || ps.Question == nil || !ps.Question.CanAnswer || len(ps.Question.Options) == 0 {
				if err == nil {
					r.fail("grup %d: cevap verilemez durum (%+v)", p.idx+1, ps.Session)
				}
				ready.Done()
				return
			}
			p.option = ps.Question.Options[p.idx%len(ps.Question.Options)].ID
			body := map[string]any{"sq_id": ps.Question.SQID, "option_id": p.option, "request_id": newRequestID()}
			ready.Done()
			<-start
			ctx, cancel := r.ctx()
			defer cancel()
			t := time.Now()
			_, err = p.api.do(ctx, "POST", "/play/answers", body, nil)
			d := time.Since(t)
			if err != nil {
				r.countErr("answer", err)
				return
			}
			r.answerLat.add(d)
			doneMu.Lock()
			if now := time.Now(); now.After(lastDone) {
				lastDone = now
			}
			doneMu.Unlock()
		}(p)
	}
	ready.Wait()
	close(start)
	wg.Wait()

	ctx, cancel := r.ctx()
	var hs hostState
	_, err = r.host.do(ctx, "GET", "/host/game/state", nil, &hs)
	cancel()
	if err != nil {
		return false, fmt.Errorf("host durumu: %w", err)
	}
	answered := 0
	for _, t := range hs.Teams {
		if t.Answer != nil {
			answered++
		}
	}
	if answered != len(r.players) {
		r.fail("tur %d: host %d cevap görüyor, %d bekleniyordu", n, answered, len(r.players))
	}
	rev := hs.Session.Rev
	r.session = *hs.Session

	if reconnect {
		r.verifyReconnect(n, rev, cut)
	} else if !lastDone.IsZero() {
		at, err := r.dispSSE.waitV(rev, r.cfg.timeout)
		if err != nil {
			r.countErr("sse", err)
		} else {
			r.answerToDS.add(at.Sub(lastDone))
		}
	}

	// reveal: tüm istemciler (SSE dalgası gibi) aynı anda durumu çeker.
	t0, _, err = r.action("reveal", nil)
	if err != nil {
		return false, fmt.Errorf("reveal: %w", err)
	}
	r.measureFanout(t0, r.session.Rev, r.allSSE())
	r.stateWave()
	if _, _, err := r.action("show_scoreboard", nil); err != nil {
		return false, fmt.Errorf("show_scoreboard: %w", err)
	}
	fmt.Printf("tur %d tamam: %d/%d cevap, rev %d%s\n", n, answered, len(r.players), r.session.Rev,
		map[bool]string{true: " (SSE kopup bağlanma senaryosu)", false: ""}[reconnect])
	return true, nil
}

func (r *runner) playState(p *player) (*playState, error) {
	ctx, cancel := r.ctx()
	defer cancel()
	var ps playState
	t := time.Now()
	if _, err := p.api.do(ctx, "GET", "/play/state", nil, &ps); err != nil {
		r.countErr("play state", err)
		return nil, err
	}
	r.stateLat.add(time.Since(t))
	return &ps, nil
}

func (r *runner) stateWave() {
	var wg sync.WaitGroup
	for _, p := range r.players {
		wg.Add(1)
		go func(p *player) {
			defer wg.Done()
			_, _ = r.playState(p)
		}(p)
	}
	wg.Add(1)
	go func() {
		defer wg.Done()
		ctx, cancel := r.ctx()
		defer cancel()
		t := time.Now()
		if _, err := r.display.do(ctx, "GET", "/display/state", nil, nil); err != nil {
			r.countErr("display state", err)
			return
		}
		r.stateLat.add(time.Since(t))
	}()
	wg.Wait()
}

// verifyReconnect kopuk istemcileri yeniden bağlar: ilk olay güncel v ile `changed` olmalı (Last-Event-ID
// gönderilmez, geçmiş tutulmaz) ve çekilen durum kaçırılan geçişi ve cevapları yansıtmalı (PC §7.4).
func (r *runner) verifyReconnect(n int, rev int64, cut []*player) {
	reopen := func(path, token, name string) *sseConn {
		t := time.Now()
		c, err := openSSE(r.cfg.base, "/api/v1"+path, token, name)
		if err != nil {
			r.fail("tur %d: %s yeniden bağlanamadı: %v", n, name, err)
			return nil
		}
		ev, err := c.first(r.cfg.timeout)
		if err != nil {
			r.fail("tur %d: %s ilk olay yok: %v", n, name, err)
			return c
		}
		r.reconnLat.add(ev.At.Sub(t))
		if ev.Kind != "changed" || ev.V < rev {
			r.fail("tur %d: %s ilk olay %s v=%d (changed v>=%d bekleniyordu)", n, name, ev.Kind, ev.V, rev)
		}
		return c
	}
	if c := reopen("/display/events", r.display.token, "display"); c != nil {
		r.dispSSE = c
	}
	ctx, cancel := r.ctx()
	var ds displayState
	_, err := r.display.do(ctx, "GET", "/display/state", nil, &ds)
	cancel()
	if err != nil {
		r.fail("tur %d: display durumu: %v", n, err)
	} else {
		answered := 0
		for _, t := range ds.Teams {
			if t.Answered != nil && *t.Answered {
				answered++
			}
		}
		if ds.Session == nil || ds.Session.Status != "answering" || answered != len(r.players) {
			r.fail("tur %d: display toparlanmadı: status=%v answered=%d/%d", n, statusOf(ds.Session), answered, len(r.players))
		}
	}
	for _, p := range cut {
		if c := reopen("/play/events", p.api.token, fmt.Sprintf("player-%02d", p.idx+1)); c != nil {
			p.sse = c
		}
		ps, err := r.playState(p)
		if err != nil {
			r.fail("tur %d: grup %d durumu: %v", n, p.idx+1, err)
			continue
		}
		if ps.Session == nil || ps.Session.Status != "answering" || ps.MyAnswer == nil || ps.MyAnswer.OptionID != p.option {
			r.fail("tur %d: grup %d toparlanmadı: status=%v my_answer=%+v", n, p.idx+1, statusOf(ps.Session), ps.MyAnswer)
		}
	}
	if len(r.failures) == 0 {
		fmt.Printf("tur %d: SSE toparlanma doğrulandı (display + %d grup; ilk olay v>=%d, durum answering, cevaplar görünür)\n", n, len(cut), rev)
	}
}

func statusOf(s *sessionDTO) string {
	if s == nil {
		return "<yok>"
	}
	return s.Status
}

func (r *runner) cleanup() {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	for _, c := range r.allSSE() {
		if c != nil {
			c.close()
		}
	}
	if r.stalled != nil {
		r.stalled.close()
	}
	// Cihaz kotası (grup başına 5) tekrar çalıştırmada dolmasın.
	for _, p := range r.players {
		if _, err := p.api.do(ctx, "DELETE", "/play/session", nil, nil); err != nil {
			fmt.Fprintf(os.Stderr, "temizlik: grup %d cihazı: %v\n", p.idx+1, err)
		}
	}
	if r.host != nil {
		if _, err := r.host.do(ctx, "DELETE", "/host/sessions/current", nil, nil); err != nil {
			fmt.Fprintln(os.Stderr, "temizlik: host oturumu:", err)
		}
	}
}

func (r *runner) report() {
	fmt.Println()
	fmt.Println("== Sonuçlar ==")
	for _, s := range []*series{&r.answerLat, &r.stateLat, &r.actionLat, &r.fanout, &r.answerToDS, &r.reconnLat, &r.finalWave} {
		fmt.Println(s.line())
	}
	r.errMu.Lock()
	defer r.errMu.Unlock()
	keys := make([]string, 0, len(r.errs))
	for k := range r.errs {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	fmt.Printf("hata sayısı: %d\n", func() int {
		n := 0
		for _, v := range r.errs {
			n += v
		}
		return n
	}())
	for _, k := range keys {
		fmt.Printf("  %s × %d\n", k, r.errs[k])
	}
	if len(r.failures) == 0 {
		fmt.Println("doğrulama: tümü geçti")
	}
	for _, f := range r.failures {
		fmt.Println("DOĞRULAMA BAŞARISIZ:", f)
	}
	if r.stalled != nil {
		fmt.Println("okunmayan ek akış tüm çalıştırma boyunca açık tutuldu (diğer istemcilerin gecikmesi yukarıda)")
	}
	m := r.answerLat.summary()
	if m.N == 0 {
		fmt.Println("kabul: ölçüm yok (cevap gönderilemedi)")
		return
	}
	fmt.Printf("kabul (cevap p95 < %s): %v (p95 = %s ms)\n", r.cfg.p95Limit, m.P95 < r.cfg.p95Limit, ms(m.P95))
}
