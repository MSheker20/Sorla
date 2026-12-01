package controllers

import (
	"bufio"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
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
}

func newVerifyStreamEnv(t *testing.T, ping time.Duration, verify func(ctx context.Context) error) *verifyStreamEnv {
	t.Helper()
	old := sseVerifyTimeout
	sseVerifyTimeout = 60 * time.Millisecond
	t.Cleanup(func() { sseVerifyTimeout = old })

	hub := realtime.NewHub(realtime.Config{Ping: ping, Lifetime: time.Minute})
	comp := uuid.New()
	h := &sseHandler{hub: hub}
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
	return &verifyStreamEnv{hub: hub, comp: comp, srv: srv}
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
	})
	ch := env.lines(t)
	waitLine(t, ch, func(l string) bool { return l == "event: changed" }, time.Second)

	// Takılan denetime rağmen ping'ler gelir (her biri en fazla sseVerifyTimeout gecikir).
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

func TestSSETransientVerifyErrorRetriesThenRevokesOnUnauthorized(t *testing.T) {
	var calls atomic.Int32
	env := newVerifyStreamEnv(t, 20*time.Millisecond, func(context.Context) error {
		if calls.Add(1) <= 3 {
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
	assert.Equal(t, 3, pings, "geçici hatalarda ping sürer ve denetim her tikte yeniden denenir")
	assert.Equal(t, int32(4), calls.Load())

	select {
	case _, ok := <-ch:
		for ok {
			_, ok = <-ch
		}
	case <-time.After(time.Second):
		t.Fatal("kesin yetki reddinden sonra akış kapanmalı")
	}
}

func TestTokenRevokedClassifiesErrors(t *testing.T) {
	old := sseVerifyTimeout
	sseVerifyTimeout = 20 * time.Millisecond
	t.Cleanup(func() { sseVerifyTimeout = old })
	cases := []struct {
		name   string
		verify func(ctx context.Context) error
		want   bool
	}{
		{"ok", func(context.Context) error { return nil }, false},
		{"unauthorized", func(context.Context) error { return services.ErrUnauthorized }, true},
		{"wrapped unauthorized", func(context.Context) error { return errors.Join(errors.New("x"), services.ErrUnauthorized) }, true},
		{"transient", func(context.Context) error { return errors.New("db down") }, false},
		{"timeout", func(ctx context.Context) error { <-ctx.Done(); return ctx.Err() }, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			start := time.Now()
			got := tokenRevoked(context.Background(), sseStream{verify: tc.verify})
			assert.Equal(t, tc.want, got)
			assert.Less(t, time.Since(start), time.Second, "denetim süre sınırını aşmamalı")
		})
	}
}
