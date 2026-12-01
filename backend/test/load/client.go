package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// apiError zarf hatasıdır ({"success":false,"error":"<kod>"}).
type apiError struct {
	Status int
	Code   string
}

func (e *apiError) Error() string { return fmt.Sprintf("http %d %s", e.Status, e.Code) }

// newClient her sanal cihaz için ayrı bağlantı havuzu üretir (gerçek cihazlar bağlantı paylaşmaz).
func newClient() *http.Client {
	tr := &http.Transport{
		Proxy:               nil,
		DialContext:         (&net.Dialer{Timeout: 5 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
		MaxIdleConns:        4,
		MaxIdleConnsPerHost: 4,
		IdleConnTimeout:     90 * time.Second,
		DisableCompression:  true,
	}
	return &http.Client{Transport: tr}
}

// api tek bir kimlikle (Bearer) JSON çağrısı yapar.
type api struct {
	base   string
	token  string
	client *http.Client
}

func (a *api) do(ctx context.Context, method, path string, body any, out any) (int, error) {
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return 0, err
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, a.base+path, rd)
	if err != nil {
		return 0, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if a.token != "" {
		req.Header.Set("Authorization", "Bearer "+a.token)
	}
	res, err := a.client.Do(req)
	if err != nil {
		return 0, err
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		return res.StatusCode, err
	}
	var env struct {
		Success bool            `json:"success"`
		Data    json.RawMessage `json:"data"`
		Error   string          `json:"error"`
	}
	if err := json.Unmarshal(raw, &env); err != nil {
		return res.StatusCode, fmt.Errorf("%s %s: http %d: %w", method, path, res.StatusCode, err)
	}
	if !env.Success {
		return res.StatusCode, &apiError{Status: res.StatusCode, Code: env.Error}
	}
	if out != nil && len(env.Data) > 0 {
		if err := json.Unmarshal(env.Data, out); err != nil {
			return res.StatusCode, fmt.Errorf("%s %s: decode: %w", method, path, err)
		}
	}
	return res.StatusCode, nil
}

func newRequestID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// sseEvent okunan bir SSE olayıdır.
type sseEvent struct {
	Kind string
	V    int64
	At   time.Time
}

// sseConn tek bir SSE akışıdır. Olaylar bellekte tutulur (okuyucu asla bloklanmaz; böylece yük
// aracı hub'ın yavaş istemci korumasını tetiklemez).
type sseConn struct {
	name   string
	cancel context.CancelFunc
	done   chan struct{}

	mu     sync.Mutex
	events []sseEvent
	pings  int
	err    error
	notify chan struct{} // her yeni olayda kapatılıp yenilenir
}

// openSSE akışı açar ve ilk baytları beklemeden döner; HTTP durum kodu 200 değilse hata.
func openSSE(base, path, token, name string) (*sseConn, error) {
	ctx, cancel := context.WithCancel(context.Background())
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+path, nil)
	if err != nil {
		cancel()
		return nil, err
	}
	req.Header.Set("Accept", "text/event-stream")
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := newClient().Do(req)
	if err != nil {
		cancel()
		return nil, err
	}
	if res.StatusCode != http.StatusOK {
		b, _ := io.ReadAll(res.Body)
		_ = res.Body.Close()
		cancel()
		return nil, fmt.Errorf("sse %s: http %d %s", name, res.StatusCode, strings.TrimSpace(string(b)))
	}
	c := &sseConn{name: name, cancel: cancel, done: make(chan struct{}), notify: make(chan struct{})}
	go c.read(res.Body)
	return c, nil
}

func (c *sseConn) read(body io.ReadCloser) {
	defer close(c.done)
	defer body.Close()
	br := bufio.NewReader(body)
	var kind, data string
	for {
		line, err := br.ReadString('\n')
		if err != nil {
			c.mu.Lock()
			if !errors.Is(err, context.Canceled) && !errors.Is(err, io.EOF) {
				c.err = err
			}
			c.mu.Unlock()
			c.wake()
			return
		}
		line = strings.TrimRight(line, "\r\n")
		switch {
		case line == "":
			if data != "" {
				c.record(kind, data)
			}
			kind, data = "", ""
		case strings.HasPrefix(line, ":"):
			c.mu.Lock()
			c.pings++
			c.mu.Unlock()
		case strings.HasPrefix(line, "event:"):
			kind = strings.TrimSpace(strings.TrimPrefix(line, "event:"))
		case strings.HasPrefix(line, "data:"):
			data = strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		}
	}
}

func (c *sseConn) record(kind, data string) {
	ev := sseEvent{Kind: kind, At: time.Now()}
	var p struct {
		V *int64 `json:"v"`
	}
	if err := json.Unmarshal([]byte(data), &p); err == nil && p.V != nil {
		ev.V = *p.V
	}
	c.mu.Lock()
	c.events = append(c.events, ev)
	c.mu.Unlock()
	c.wake()
}

func (c *sseConn) wake() {
	c.mu.Lock()
	close(c.notify)
	c.notify = make(chan struct{})
	c.mu.Unlock()
}

// waitV v >= target olan ilk `changed` olayının varış zamanını döner (zaten geldiyse hemen).
func (c *sseConn) waitV(target int64, timeout time.Duration) (time.Time, error) {
	deadline := time.After(timeout)
	for {
		c.mu.Lock()
		for _, ev := range c.events {
			if ev.Kind == "changed" && ev.V >= target {
				c.mu.Unlock()
				return ev.At, nil
			}
		}
		ch := c.notify
		closed := c.isDone()
		c.mu.Unlock()
		if closed {
			return time.Time{}, fmt.Errorf("sse %s closed before v>=%d", c.name, target)
		}
		select {
		case <-ch:
		case <-deadline:
			return time.Time{}, fmt.Errorf("sse %s: no changed v>=%d within %s", c.name, target, timeout)
		}
	}
}

func (c *sseConn) isDone() bool {
	select {
	case <-c.done:
		return true
	default:
		return false
	}
}

// first ilk olayı bekler.
func (c *sseConn) first(timeout time.Duration) (sseEvent, error) {
	deadline := time.After(timeout)
	for {
		c.mu.Lock()
		if len(c.events) > 0 {
			ev := c.events[0]
			c.mu.Unlock()
			return ev, nil
		}
		ch := c.notify
		c.mu.Unlock()
		select {
		case <-ch:
		case <-deadline:
			return sseEvent{}, fmt.Errorf("sse %s: no event within %s", c.name, timeout)
		}
	}
}

func (c *sseConn) stats() (events int, pings int, err error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.events), c.pings, c.err
}

// close akışı istemci tarafında koparır ve okuyucunun bitmesini bekler.
func (c *sseConn) close() {
	c.cancel()
	<-c.done
}

func itoa(v int64) string { return strconv.FormatInt(v, 10) }

// openStalledSSE akışı açar ama gövdeyi hiç okumaz (donmuş sekme / yanıt vermeyen istemci). Sunucu
// yazımları önce çekirdek arabelleğine, sonra hub arabelleğine birikir; hub bloklanmamalıdır.
func openStalledSSE(base, path, token string) (*sseConn, error) {
	ctx, cancel := context.WithCancel(context.Background())
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+path, nil)
	if err != nil {
		cancel()
		return nil, err
	}
	req.Header.Set("Accept", "text/event-stream")
	req.Header.Set("Authorization", "Bearer "+token)
	res, err := newClient().Do(req)
	if err != nil {
		cancel()
		return nil, err
	}
	if res.StatusCode != http.StatusOK {
		_ = res.Body.Close()
		cancel()
		return nil, fmt.Errorf("stalled sse: http %d", res.StatusCode)
	}
	c := &sseConn{name: "stalled", cancel: cancel, done: make(chan struct{}), notify: make(chan struct{})}
	go func() {
		defer close(c.done)
		<-ctx.Done()
		_ = res.Body.Close()
	}()
	return c, nil
}
