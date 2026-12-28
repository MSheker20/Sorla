package main

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"net/http"
	"os"
	"os/signal"
	"sort"
	"sync"
	"syscall"
	"time"
)

// Sanal oyuncu modu (-pin): oyunu bir insan stüdyodan açar ve yönetir; araç yalnız PIN'le katılan
// telefonları taklit eder. Yönetici şifresi gerekmez. Her sanal telefon gerçek istemcinin trafiğini
// üretir (frontend/src/hooks/useLiveState.ts): PIN + katılım, SSE, her olayda durum çekme (süren istek
// bitince bir kez daha), 10 sn'de bir yoklama ve soru açılınca rastgele bir anda cevap.

const (
	botStateTimeout = 4 * time.Second // istemcideki STATE_TIMEOUT_MS
	botPingEvery    = 10 * time.Second
	botQuietExit    = 30 * time.Second // oyun bittikten sonra bu kadar olaysız kalınca çıkılır
	botMinAnswer    = 500 * time.Millisecond
	botStreamLife   = 9 * time.Minute // sunucu akışı ~10 dk'da kapatır; daha erken kopma hatadır
)

type botConfig struct {
	pin          string
	joinSpread   time.Duration
	answerSpread time.Duration
	maxRun       time.Duration
}

type botState struct {
	Session *struct {
		Status      string `json:"status"`
		RemainingMS *int   `json:"remaining_ms"`
	} `json:"session"`
	Question *struct {
		SQID      string      `json:"sq_id"`
		Ordinal   int         `json:"ordinal"`
		CanAnswer bool        `json:"can_answer"`
		Options   []optionDTO `json:"options"`
	} `json:"question"`
	MyAnswer *struct {
		OptionID string `json:"option_id"`
	} `json:"my_answer"`
}

type questionTally struct {
	ordinal  int
	accepted int
	printed  bool
}

type botRun struct {
	*runner
	bc botConfig

	joinLat series
	spread  series
	rtt     series

	mu        sync.Mutex
	joined    int
	late      int
	skipped   map[string]bool
	questions map[string]*questionTally
	firstSeen map[int64]time.Time // v → ilk cihazın olayı aldığı an
	lastEvent time.Time
	finished  bool
}

func newBotRun(r *runner, bc botConfig) *botRun {
	b := &botRun{runner: r, bc: bc, skipped: map[string]bool{}, questions: map[string]*questionTally{},
		firstSeen: map[int64]time.Time{}}
	b.joinLat.name = "PIN + katılım"
	b.spread.name = "olayın telefonlara yayılması"
	b.rtt.name = "ağ gidiş dönüşü (boşta /health)"
	return b
}

func (b *botRun) run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ctx, cancel := context.WithTimeout(ctx, b.bc.maxRun)
	defer cancel()
	if err := b.measureRTT(ctx); err != nil {
		return err
	}
	// Yanlış PIN'i önce tek istek dener: 50 hatalı deneme bütün ağı 2 dakika engeller.
	pctx, pcancel := context.WithTimeout(ctx, b.cfg.timeout)
	defer pcancel()
	pub := &api{base: b.cfg.base + "/api/v1", client: newClient()}
	if _, err := pub.do(pctx, http.MethodPost, "/play/pin", map[string]any{"pin": b.bc.pin}, nil); err != nil {
		return fmt.Errorf("PIN denetimi: %w", err)
	}
	fmt.Printf("%d sanal oyuncu %s içinde katılıyor. Oyunu host ekranından yönetin; erken bitirmek için Ctrl+C.\n", b.cfg.teams, b.bc.joinSpread)

	b.lastEvent = time.Now()
	go b.stopWhenQuiet(ctx, cancel)
	var wg sync.WaitGroup
	for i := range b.cfg.teams {
		wg.Add(1)
		go func() {
			defer wg.Done()
			b.device(ctx, i)
		}()
	}
	wg.Wait()
	if b.joined == 0 {
		return errors.New("hiçbir sanal oyuncu katılamadı (ayrıntı aşağıda)")
	}
	return nil
}

// measureRTT boştaki gidiş dönüşü ölçer: sonuçlardaki gecikmenin ne kadarının ağ olduğunu gösterir.
func (b *botRun) measureRTT(ctx context.Context) error {
	client := newClient()
	for i := range 6 {
		rctx, cancel := context.WithTimeout(ctx, b.cfg.timeout)
		req, err := http.NewRequestWithContext(rctx, http.MethodGet, b.cfg.base+"/health", nil)
		if err != nil {
			cancel()
			return err
		}
		t := time.Now()
		res, err := client.Do(req)
		cancel()
		if err != nil {
			return fmt.Errorf("sunucuya ulaşılamadı: %w", err)
		}
		_ = res.Body.Close()
		if i > 0 { // ilki TCP + TLS kurulumunu da içerir
			b.rtt.add(time.Since(t))
		}
	}
	return nil
}

func (b *botRun) stopWhenQuiet(ctx context.Context, cancel context.CancelFunc) {
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			b.mu.Lock()
			quiet := b.finished && time.Since(b.lastEvent) > botQuietExit
			b.mu.Unlock()
			if quiet {
				cancel()
				return
			}
		}
	}
}

// pause d kadar bekler; ctx biterse false.
func pause(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-t.C:
		return true
	}
}

func randUpTo(d time.Duration) time.Duration {
	if d <= 0 {
		return 0
	}
	return rand.N(d)
}

// bot tek bir sanal telefondur.
type bot struct {
	run  *botRun
	idx  int
	api  *api
	wake chan struct{} // 1 arabellek: süren istek varken gelen olaylar tek yenilemeye iner

	mu       sync.Mutex
	pending  string // cevabı zamanlanmış ya da kabul edilmiş soru
	accepted map[string]bool
}

func (b *botRun) device(ctx context.Context, idx int) {
	if !pause(ctx, randUpTo(b.bc.joinSpread)) {
		return
	}
	a := &api{base: b.cfg.base + "/api/v1", client: newClient()}
	token, err := b.join(ctx, a, idx)
	if err != nil {
		if ctx.Err() == nil {
			b.countErr("katılım", err)
		}
		return
	}
	a.token = token
	b.mu.Lock()
	b.joined++
	if b.joined == b.cfg.teams {
		fmt.Printf("%d sanal oyuncunun hepsi katıldı.\n", b.joined)
	}
	b.mu.Unlock()

	d := &bot{run: b, idx: idx, api: a, wake: make(chan struct{}, 1), accepted: map[string]bool{}}
	var wg sync.WaitGroup
	wg.Add(3)
	go func() { defer wg.Done(); d.stream(ctx) }()
	go func() { defer wg.Done(); d.refresh(ctx) }()
	go func() { defer wg.Done(); d.ping(ctx) }()
	wg.Wait()

	// Cihaz oturumu kapanır; host ekranında bağlı telefon kalmaz.
	lctx, cancel := context.WithTimeout(context.Background(), b.cfg.timeout)
	defer cancel()
	_, _ = a.do(lctx, http.MethodDelete, "/play/session", nil, nil)
}

func (b *botRun) join(ctx context.Context, a *api, idx int) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, b.cfg.timeout)
	defer cancel()
	t := time.Now()
	if _, err := a.do(ctx, http.MethodPost, "/play/pin", map[string]any{"pin": b.bc.pin}, nil); err != nil {
		return "", err
	}
	var out struct {
		Token string `json:"player_token"`
	}
	body := map[string]any{"pin": b.bc.pin, "team_name": fmt.Sprintf("Test %03d", idx+1)}
	if _, err := a.do(ctx, http.MethodPost, "/play/join", body, &out); err != nil {
		return "", err
	}
	b.joinLat.add(time.Since(t))
	return out.Token, nil
}

func (d *bot) nudge() {
	select {
	case d.wake <- struct{}{}:
	default:
	}
}

// stream SSE akışını açık tutar; kopunca artan beklemeyle yeniden bağlanır.
func (d *bot) stream(ctx context.Context) {
	attempt := 0
	for ctx.Err() == nil {
		c, err := openSSE(d.run.cfg.base, "/api/v1/play/events", d.api.token, fmt.Sprintf("test-%03d", d.idx+1))
		if err != nil {
			d.run.countErr("sse bağlantısı", err)
		} else {
			opened := time.Now()
			revoked := d.follow(ctx, c)
			c.close()
			if ctx.Err() != nil {
				return
			}
			if revoked {
				d.run.countErr("sse", errors.New("oturum sunucu tarafından kapatıldı"))
				return
			}
			if lived := time.Since(opened); lived >= botStreamLife {
				attempt = 0
				continue
			}
			d.run.countErr("sse", errors.New("akış erken koptu"))
		}
		wait := min(8*time.Second, 500*time.Millisecond<<min(attempt, 4))
		attempt++
		if !pause(ctx, wait*4/5+randUpTo(wait*2/5)) {
			return
		}
	}
}

// follow akış kapanana dek olayları işler; `revoked` geldiyse true döner.
func (d *bot) follow(ctx context.Context, c *sseConn) bool {
	seen := 0
	var lastV int64
	for {
		c.mu.Lock()
		events := c.events[seen:]
		ch := c.notify
		c.mu.Unlock()
		for i, ev := range events {
			if ev.Kind == "revoked" {
				return true
			}
			// Bağlanınca gelen ilk olay yalnız o cihaza gider; yayılma ölçümüne girmez.
			d.run.sawEvent(ev, seen+i > 0 && ev.V > lastV)
			lastV = max(lastV, ev.V)
		}
		if len(events) > 0 {
			seen += len(events)
			d.nudge()
			continue
		}
		select {
		case <-ctx.Done():
			return false
		case <-c.done:
			return false
		case <-ch:
		}
	}
}

func (b *botRun) sawEvent(ev sseEvent, measure bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if ev.At.After(b.lastEvent) {
		b.lastEvent = ev.At
	}
	if !measure {
		return
	}
	first, ok := b.firstSeen[ev.V]
	if !ok {
		b.firstSeen[ev.V] = ev.At
		return
	}
	b.spread.add(max(0, ev.At.Sub(first)))
}

func (d *bot) ping(ctx context.Context) {
	for pause(ctx, botPingEvery) {
		pctx, cancel := context.WithTimeout(ctx, d.run.cfg.timeout)
		_, err := d.api.do(pctx, http.MethodPost, "/play/ping", nil, nil)
		cancel()
		if err != nil && ctx.Err() == nil {
			d.run.countErr("yoklama", err)
		}
	}
}

// refresh her uyandırmada durumu çeker. Hata sayılır ve kısa bekleyip yeniden denenir.
func (d *bot) refresh(ctx context.Context) {
	var answers sync.WaitGroup
	defer answers.Wait()
	for {
		select {
		case <-ctx.Done():
			return
		case <-d.wake:
		}
		var st botState
		sctx, cancel := context.WithTimeout(ctx, botStateTimeout)
		t := time.Now()
		_, err := d.api.do(sctx, http.MethodGet, "/play/state", nil, &st)
		cancel()
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			d.run.countErr("durum", err)
			if !pause(ctx, 300*time.Millisecond) {
				return
			}
			d.nudge()
			continue
		}
		d.run.stateLat.add(time.Since(t))
		if delay, optionID, ok := d.plan(&st); ok {
			sqid := st.Question.SQID
			answers.Add(1)
			go func() {
				defer answers.Done()
				if pause(ctx, delay) {
					d.answer(ctx, sqid, optionID)
				}
			}()
		}
	}
}

// plan durumu değerlendirir; cevaplanacak yeni bir soru varsa ne zaman hangi şıkkın gönderileceğini döner.
func (d *bot) plan(st *botState) (time.Duration, string, bool) {
	if st.Session == nil {
		return 0, "", false
	}
	if terminal(st.Session.Status) {
		d.run.mu.Lock()
		d.run.finished = true
		d.run.mu.Unlock()
	}
	q := st.Question
	if q == nil {
		return 0, "", false
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if st.Session.Status == "revealed" {
		if d.accepted[q.SQID] && st.MyAnswer == nil {
			d.run.fail("soru %d: oyuncu %d cevabı kabul edildi ama kayıtta yok", q.Ordinal, d.idx+1)
		}
		d.run.printQuestion(q.SQID)
	}
	if !q.CanAnswer || st.MyAnswer != nil || d.pending == q.SQID {
		return 0, "", false
	}
	if len(q.Options) == 0 { // değer tahmini ve oylama: şık yok
		d.run.mu.Lock()
		d.run.skipped[q.SQID] = true
		d.run.mu.Unlock()
		return 0, "", false
	}
	d.pending = q.SQID
	d.run.mu.Lock()
	if d.run.questions[q.SQID] == nil {
		d.run.questions[q.SQID] = &questionTally{ordinal: q.Ordinal}
	}
	d.run.mu.Unlock()
	return answerDelay(d.run.bc.answerSpread, st.Session.RemainingMS), q.Options[rand.IntN(len(q.Options))].ID, true
}

// answerDelay cevabı soru açıldıktan sonra rastgele bir ana koyar; kalan sürenin %80'ini aşmaz.
func answerDelay(spread time.Duration, remainingMS *int) time.Duration {
	if remainingMS != nil {
		spread = min(spread, time.Duration(*remainingMS)*time.Millisecond*4/5)
	}
	if spread <= botMinAnswer {
		return randUpTo(spread)
	}
	return botMinAnswer + randUpTo(spread-botMinAnswer)
}

func (d *bot) answer(ctx context.Context, sqid, optionID string) {
	actx, cancel := context.WithTimeout(ctx, d.run.cfg.timeout)
	defer cancel()
	t := time.Now()
	_, err := d.api.do(actx, http.MethodPost, "/play/answers",
		map[string]any{"sq_id": sqid, "option_id": optionID, "request_id": newRequestID()}, nil)
	took := time.Since(t)
	if err == nil {
		d.run.answerLat.add(took)
		d.mu.Lock()
		d.accepted[sqid] = true
		d.mu.Unlock()
		d.run.mu.Lock()
		d.run.questions[sqid].accepted++
		d.run.mu.Unlock()
		return
	}
	if ctx.Err() != nil {
		return
	}
	d.mu.Lock()
	if d.pending == sqid { // duraklatılan soru sürerse yeniden denenir
		d.pending = ""
	}
	d.mu.Unlock()
	var ae *apiError
	if errors.As(err, &ae) && ae.Status == http.StatusConflict { // host soruyu erken kapattı ya da duraklattı
		d.run.mu.Lock()
		d.run.late++
		d.run.mu.Unlock()
		return
	}
	d.run.countErr("cevap", err)
}

func (b *botRun) printQuestion(sqid string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if q := b.questions[sqid]; q != nil && !q.printed {
		q.printed = true
		fmt.Printf("soru %d: %d/%d cevap kabul edildi\n", q.ordinal, q.accepted, b.joined)
	}
}

func (b *botRun) report() {
	fmt.Printf("\n== Sonuçlar ==\nkatılan: %d/%d, cevaplanan soru: %d\n", b.joined, b.cfg.teams, len(b.questions))
	for _, s := range []*series{&b.rtt, &b.joinLat, &b.stateLat, &b.answerLat, &b.spread} {
		fmt.Println(s.line())
	}
	if b.late > 0 {
		fmt.Printf("soru kapandığı ya da duraklatıldığı için alınmayan cevap: %d (hata sayılmaz)\n", b.late)
	}
	if len(b.skipped) > 0 {
		fmt.Printf("atlanan soru (değer tahmini ya da oylama): %d\n", len(b.skipped))
	}
	fmt.Printf("hata sayısı: %d\n", b.errorCount())
	b.errMu.Lock()
	defer b.errMu.Unlock()
	keys := make([]string, 0, len(b.errs))
	for k := range b.errs {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		fmt.Printf("  %s × %d\n", k, b.errs[k])
	}
	for _, f := range b.failures {
		fmt.Println("DOĞRULAMA BAŞARISIZ:", f)
	}
}
