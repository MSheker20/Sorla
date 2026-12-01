package controllers

import (
	"bufio"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/realtime"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Ping tikindeki belirteç denetimi DB'ye takılırsa akış durmamalı: denetim süre sınırıyla bırakılır,
// ping ve olay teslimi sürer, yetki düşürülmez; yalnızca kesin ErrUnauthorized akışı kapatır.

type verifyStreamEnv struct {
	hub  *realtime.Hub
	comp uuid.UUID
	srv  *httptest.Server
	h    *sseHandler
}

// newVerifyStreamEnv denetim süre sınırını alan üzerinden kısaltır (paket düzeyinde durum yok);
// opts handler alanlarını (ör. maxVerifyFails, verifyLog) teste göre ayarlar.
func newVerifyStreamEnv(t *testing.T, ping time.Duration, verify func(ctx context.Context) error, opts ...func(*sseHandler)) *verifyStreamEnv {
	t.Helper()
	hub := realtime.NewHub(realtime.Config{Ping: ping, Lifetime: time.Minute})
	comp := uuid.New()
	h := newSSEHandler(Deps{}, hub)
	h.verifyTimeout = 60 * time.Millisecond
	for _, o := range opts {
		o(h)
	}
	r := gin.New()
	r.GET("/events", func(c *gin.Context) {
		st := sseStream{req: realtime.SubscribeRequest{CompetitionID: comp, Role: realtime.RoleDisplay, Key: "d:1"}, verify: verify}
		sub, v, err := hub.Subscribe(st.req)
		if err != nil {
			c.Status(http.StatusServiceUnavailable)
			return
		}
		defer hub.Unsubscribe(sub)
		h.stream(c, sub, v, st)
	})
	srv := httptest.NewServer(r)
	t.Cleanup(srv.Close)
	t.Cleanup(hub.Close)
	return &verifyStreamEnv{hub: hub, comp: comp, srv: srv, h: h}
}

// noFailLimit art arda başarısızlık sınırını devre dışı bırakır: zaman aşımı davranışını tek başına sınar.
func noFailLimit(h *sseHandler) { h.maxVerifyFails = 1 << 30 }

// captureWarn seyreltilmiş uyarıları sayar.
func captureWarn(n *atomic.Int32) func(*sseHandler) {
	return func(h *sseHandler) { h.verifyLog.warn = func(string, ...any) { n.Add(1) } }
}

// drainClosed akışın (revoked yazmadan ya da yazarak) kapandığını doğrular ve kalan satırları döner.
func drainClosed(t *testing.T, ch <-chan string, within time.Duration) []string {
	t.Helper()
	var rest []string
	deadline := time.After(within)
	for {
		select {
		case l, ok := <-ch:
			if !ok {
				return rest
			}
			rest = append(rest, l)
		case <-deadline:
			t.Fatalf("akış %v içinde kapanmadı; görülen: %q", within, rest)
		}
	}
}

// lines akışın satırlarını kanal olarak döner (boş satırlar atlanır); akış bitince kanal kapanır.
func (e *verifyStreamEnv) lines(t *testing.T) <-chan string {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, e.srv.URL+"/events", nil)
	require.NoError(t, err)
	resp, err := http.DefaultClient.Do(req)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	out := make(chan string, 64)
	go func() {
		defer close(out)
		defer func() { _ = resp.Body.Close() }()
		sc := bufio.NewScanner(resp.Body)
		for sc.Scan() {
			if l := sc.Text(); l != "" {
				out <- l
			}
		}
	}()
	return out
}

func waitLine(t *testing.T, ch <-chan string, match func(string) bool, within time.Duration) []string {
	t.Helper()
	var seen []string
	deadline := time.After(within)
	for {
		select {
		case l, ok := <-ch:
			if !ok {
				t.Fatalf("akış beklenmedik biçimde kapandı; görülen: %q", seen)
			}
			seen = append(seen, l)
			if match(l) {
				return seen
			}
		case <-deadline:
			t.Fatalf("beklenen satır %v içinde gelmedi; görülen: %q", within, seen)
		}
	}
}

func isPing(l string) bool { return l == ": ping" }

func TestSSESlowVerifyTimesOutKeepsStreamAndDelivery(t *testing.T) {
	var calls, sawDeadline atomic.Int32
	env := newVerifyStreamEnv(t, 30*time.Millisecond, func(ctx context.Context) error {
		calls.Add(1)
		if _, ok := ctx.Deadline(); ok {
			sawDeadline.Add(1)
		}
		<-ctx.Done() // takılmış DB: yalnızca bağlam bitince döner
		return ctx.Err()
	}, noFailLimit)
	ch := env.lines(t)
	waitLine(t, ch, func(l string) bool { return l == "event: changed" }, time.Second)

	// Takılan denetime rağmen ping'ler gelir (her biri en fazla verifyTimeout gecikir).
	waitLine(t, ch, isPing, time.Second)
	waitLine(t, ch, isPing, time.Second)

	// Olay teslimi sürer ve yetki düşmez.
	env.hub.Publish(env.comp, 42, true)
	seen := waitLine(t, ch, func(l string) bool { return l == `data: {"v":42}` }, time.Second)
	for _, l := range seen {
		assert.NotEqual(t, "event: revoked", l)
	}
	assert.GreaterOrEqual(t, calls.Load(), int32(2), "zaman aşımından sonra denetim bir sonraki tikte yeniden denenir")
	assert.Equal(t, calls.Load(), sawDeadline.Load(), "her denetim süre sınırlı bağlamla çağrılmalı")
}

// Geçici hata akışı kapatmaz (sınırın altında); ardından gelen kesin ret `revoked` yazar.
func TestSSETransientVerifyErrorRetriesThenRevokesOnUnauthorized(t *testing.T) {
	var calls atomic.Int32
	transient := int32(defaultSSEMaxVerifyFails - 1) // art arda sınırın hemen altı
	env := newVerifyStreamEnv(t, 20*time.Millisecond, func(context.Context) error {
		if calls.Add(1) <= transient {
			return errors.New("db: connection refused") // geçici hata: akış sürer
		}
		return services.ErrUnauthorized // kesin ret: revoked + kapanış
	})
	ch := env.lines(t)
	pings := 0
	waitLine(t, ch, func(l string) bool {
		if isPing(l) {
			pings++
		}
		return l == "event: revoked"
	}, 2*time.Second)
	assert.Equal(t, int(transient), pings, "geçici hatalarda ping sürer ve denetim her tikte yeniden denenir")
	assert.Equal(t, transient+1, calls.Load())

	select {
	case _, ok := <-ch:
		for ok {
			_, ok = <-ch
		}
	case <-time.After(time.Second):
		t.Fatal("kesin yetki reddinden sonra akış kapanmalı")
	}
}

func TestRecheckClassifiesErrors(t *testing.T) {
	h := newSSEHandler(Deps{}, nil)
	h.verifyTimeout = 20 * time.Millisecond
	cases := []struct {
		name   string
		verify func(ctx context.Context) error
		want   verifyResult
	}{
		{"ok", func(context.Context) error { return nil }, verifyOK},
		{"unauthorized", func(context.Context) error { return services.ErrUnauthorized }, verifyRevoked},
		{"wrapped unauthorized", func(context.Context) error { return errors.Join(errors.New("x"), services.ErrUnauthorized) }, verifyRevoked},
		{"transient", func(context.Context) error { return errors.New("db down") }, verifyFailed},
		{"timeout", func(ctx context.Context) error { <-ctx.Done(); return ctx.Err() }, verifyFailed},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			start := time.Now()
			got, _ := h.recheck(context.Background(), sseStream{verify: tc.verify})
			assert.Equal(t, tc.want, got)
			assert.Less(t, time.Since(start), time.Second, "denetim süre sınırını aşmamalı")
		})
	}

	t.Run("client gone", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		got, _ := h.recheck(ctx, sseStream{verify: func(ctx context.Context) error { return ctx.Err() }})
		assert.Equal(t, verifyAborted, got, "istemci koptuysa sayılmaz ve loglanmaz")
	})
}

// Varsayılanlar yapıcıdan gelir (paket düzeyinde değişken yok, CODING_RULES §2).
func TestNewSSEHandlerDefaults(t *testing.T) {
	h := newSSEHandler(Deps{}, nil)
	assert.Equal(t, 2*time.Second, h.verifyTimeout)
	assert.Equal(t, 3, h.maxVerifyFails)
	require.NotNil(t, h.verifyLog)
	assert.Equal(t, time.Minute, h.verifyLog.every)
}

// Art arda K geçici başarısızlık akışı DÜZ kapatır: `revoked` yazılmaz (geçici hata ≠ iptal); istemci
// yeniden bağlanır ve belirteç bağlanırken yeniden doğrulanır.
func TestSSEConsecutiveVerifyFailuresCloseWithoutRevoked(t *testing.T) {
	var calls, warns atomic.Int32
	env := newVerifyStreamEnv(t, 20*time.Millisecond, func(context.Context) error {
		calls.Add(1)
		return errors.New("db: connection refused")
	}, captureWarn(&warns))
	require.Equal(t, 3, env.h.maxVerifyFails)
	ch := env.lines(t)
	waitLine(t, ch, func(l string) bool { return l == "event: changed" }, time.Second)
	rest := drainClosed(t, ch, 2*time.Second)
	pings := 0
	for _, l := range rest {
		assert.NotEqual(t, "event: revoked", l, "geçici hata iptal değildir")
		if isPing(l) {
			pings++
		}
	}
	assert.Equal(t, 2, pings, "K-1 başarısızlıkta ping sürer, K'ıncıda akış ping yazmadan kapanır")
	assert.Equal(t, int32(3), calls.Load())
	assert.Equal(t, int32(1), warns.Load(), "aynı dakikadaki başarısızlıklar tek satırda özetlenir")
	assert.Eventually(t, func() bool { return env.hub.Streams() == 0 }, time.Second, 5*time.Millisecond)
}

// Başarılı denetim sayacı sıfırlar: toplam başarısızlık K'yı aşsa da art arda değilse akış sürer.
func TestSSEVerifyFailureCounterResetsOnSuccess(t *testing.T) {
	var calls atomic.Int32
	env := newVerifyStreamEnv(t, 20*time.Millisecond, func(context.Context) error {
		switch calls.Add(1) {
		case 3, 6:
			return nil
		case 7:
			return services.ErrUnauthorized
		default: // 1,2,4,5: geçici
			return errors.New("db: connection refused")
		}
	})
	ch := env.lines(t)
	pings := 0
	waitLine(t, ch, func(l string) bool {
		if isPing(l) {
			pings++
		}
		return l == "event: revoked"
	}, 2*time.Second)
	assert.Equal(t, 6, pings, "4 başarısızlık (art arda en çok 2) akışı kapatmaz")
}

// Seyreltme: süreç/handler başına ilk hata hemen, sonra en fazla dakikada bir özet (bastırılan sayıyla).
func TestThrottledWarnFirstThenSummaryPerInterval(t *testing.T) {
	now := time.Unix(1_000_000, 0)
	type entry struct {
		msg  string
		args []any
	}
	var got []entry
	l := &throttledWarn{every: time.Minute, now: func() time.Time { return now },
		warn: func(msg string, args ...any) { got = append(got, entry{msg, args}) }}

	for range 100 {
		l.log("sse token recheck failed", "err", "x")
	}
	require.Len(t, got, 1, "ilk hata hemen yazılır, ardından gelenler bastırılır")
	assert.Equal(t, []any{"err", "x", "suppressed", int64(0)}, got[0].args)

	now = now.Add(59 * time.Second)
	l.log("sse token recheck failed", "err", "y")
	require.Len(t, got, 1)

	now = now.Add(time.Second)
	l.log("sse token recheck failed", "err", "z")
	require.Len(t, got, 2, "aralık dolunca özet yazılır")
	assert.Equal(t, []any{"err", "z", "suppressed", int64(100)}, got[1].args, "arada bastırılan 99+1 sayılır")
}

// Eşzamanlı akışlar (2000 akış aynı tikte) tek satır üretir; yarışsızdır (-race).
func TestThrottledWarnConcurrent(t *testing.T) {
	var n atomic.Int32
	l := &throttledWarn{every: time.Minute, now: time.Now, warn: func(string, ...any) { n.Add(1) }}
	var wg sync.WaitGroup
	for range 2000 {
		wg.Go(func() { l.log("m") })
	}
	wg.Wait()
	assert.Equal(t, int32(1), n.Load())
	assert.Equal(t, int64(1999), l.suppressed.Load())
}
