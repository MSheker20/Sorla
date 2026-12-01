package controllers

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"sync/atomic"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/realtime"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const (
	// defaultSSEVerifyTimeout ping tikindeki belirteç denetiminin süre sınırıdır. DB takılırsa denetim
	// bu süre sonunda bırakılır; akış (ping ve olay teslimi) en fazla bu kadar bekler.
	defaultSSEVerifyTimeout = 2 * time.Second
	// defaultSSEMaxVerifyFails art arda bu kadar geçici denetim hatasından sonra akış `revoked`
	// yazılmadan kapatılır: istemci yeniden bağlanır ve belirteç bağlanırken yeniden doğrulanır.
	defaultSSEMaxVerifyFails = 3
	// sseVerifyLogEvery DB kesintisinde denetim hatası uyarısının en sık yazılma aralığıdır
	// (2000 akış × her ping yerine handler başına ilk hata + aralık başına bir özet).
	sseVerifyLogEvery = time.Minute

	sseWriteTimeout   = 10 * time.Second
	sseRetryAfterSecs = 5
	revokedData       = `{"reason":"revoked"}`
)

// Revoker belirteç iptallerini SSE akışlarına iletir (*realtime.Notifier karşılar).
type Revoker interface {
	RevokeHostSession(id uuid.UUID)
	RevokeDevice(id uuid.UUID)
	RevokeDisplayKey(id uuid.UUID)
	RevokeTeam(teamID uuid.UUID)
}

// sseStream bir akışın kimlik bilgisidir.
type sseStream struct {
	req realtime.SubscribeRequest
	// verify belirtecin hâlâ geçerli olduğunu denetler (her ping tikinde; PC §7.3 iptal güvenlik ağı).
	verify func(ctx context.Context) error
}

// RegisterSSE PC §7.2 SSE uçlarını kaydeder ve rota kimlik tablosunu döner.
func RegisterSSE(api *gin.RouterGroup, d Deps, hub *realtime.Hub) []RouteInfo {
	reg := &registrar{}
	h := newSSEHandler(d, hub)

	host := api.Group("/host", middleware.RequireHost(d.Access))
	reg.add(host, http.MethodGet, "/game/events", AuthHost, h.serve(func(c *gin.Context, token string) sseStream {
		p := middleware.HostFrom(c)
		return sseStream{
			req: realtime.SubscribeRequest{CompetitionID: p.CompetitionID, Role: realtime.RoleHost, Key: realtime.HostKey(p.SessionID)},
			verify: func(ctx context.Context) error {
				_, err := d.Access.AuthenticateHost(ctx, token)
				return err
			},
		}
	}))

	display := api.Group("/display", middleware.RequireDisplay(d.Access))
	reg.add(display, http.MethodGet, "/events", AuthDisplay, h.serve(func(c *gin.Context, token string) sseStream {
		p := middleware.DisplayFrom(c)
		return sseStream{
			req: realtime.SubscribeRequest{CompetitionID: p.CompetitionID, Role: realtime.RoleDisplay, Key: realtime.DisplayKey(p.KeyID)},
			verify: func(ctx context.Context) error {
				_, err := d.Access.AuthenticateDisplay(ctx, token)
				return err
			},
		}
	}))

	play := api.Group("/play", middleware.RequirePlayer(d.Access))
	reg.add(play, http.MethodGet, "/events", AuthPlayer, h.serve(func(c *gin.Context, token string) sseStream {
		p := middleware.PlayerFrom(c)
		return sseStream{
			req: realtime.SubscribeRequest{CompetitionID: p.CompetitionID, Role: realtime.RolePlayer,
				Key: realtime.PlayerKey(p.DeviceID), TeamID: p.TeamID},
			verify: func(ctx context.Context) error {
				_, err := d.Access.AuthenticatePlayer(ctx, token)
				return err
			},
		}
	}))
	return reg.routes
}

type sseHandler struct {
	d   Deps
	hub *realtime.Hub
	// verifyTimeout ping tikindeki belirteç denetiminin süre sınırı; testler kısaltır.
	verifyTimeout time.Duration
	// maxVerifyFails akışı düz kapatan art arda geçici denetim hatası sayısı.
	maxVerifyFails int
	// verifyLog tüm akışların paylaştığı seyreltilmiş uyarı yazıcısı.
	verifyLog *throttledWarn
}

func newSSEHandler(d Deps, hub *realtime.Hub) *sseHandler {
	return &sseHandler{d: d, hub: hub, verifyTimeout: defaultSSEVerifyTimeout,
		maxVerifyFails: defaultSSEMaxVerifyFails,
		verifyLog:      &throttledWarn{every: sseVerifyLogEvery, now: time.Now, warn: slog.Warn}}
}

// serve ortak akış döngüsü. Gövde yalnızca `changed {"v":n}`, `revoked {"reason":"revoked"}` ve
// `: ping` içerir; oturum verisi asla yazılmaz (PC §7.1). Last-Event-ID okunmaz (PC §7.4).
func (h *sseHandler) serve(build func(c *gin.Context, token string) sseStream) gin.HandlerFunc {
	return func(c *gin.Context) {
		token, _ := middleware.BearerToken(c) // kimlik middleware'i doğruladı
		st := build(c, token)
		ctx := c.Request.Context()

		v, err := h.currentRev(ctx, st.req.CompetitionID)
		if err != nil {
			Fail(c, err)
			return
		}
		st.req.V = v
		sub, v, err := h.hub.Subscribe(st.req)
		if errors.Is(err, realtime.ErrStreamLimit) || errors.Is(err, realtime.ErrClosed) {
			c.Header("Retry-After", strconv.Itoa(sseRetryAfterSecs))
			RespondError(c, http.StatusServiceUnavailable, "stream_limit")
			return
		}
		if err != nil {
			RespondInternal(c, err)
			return
		}
		defer h.hub.Unsubscribe(sub)

		h.stream(c, sub, v, st)
	}
}

// stream abonelik kurulduktan sonraki akış döngüsüdür: ilk `changed`, olaylar, ping ve ömür.
func (h *sseHandler) stream(c *gin.Context, sub *realtime.Subscriber, v int64, st sseStream) {
	ctx := c.Request.Context()
	cfg := h.hub.Config()
	w := &sseWriter{c: c, rc: http.NewResponseController(c.Writer)}
	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-store")
	c.Header("X-Accel-Buffering", "no")
	c.Status(http.StatusOK)
	if !w.changed(v) {
		return
	}

	ping := time.NewTicker(cfg.Ping)
	defer ping.Stop()
	life := time.NewTimer(cfg.Lifetime)
	defer life.Stop()
	fails := 0 // art arda geçici denetim hatası
	for {
		select {
		case <-ctx.Done():
			return
		case <-life.C:
			return // istemci hemen yeniden bağlanır; belirteç yeniden denetlenir
		case ev, ok := <-sub.Events():
			if !ok {
				return // hub kapattı: yavaş istemci, en eski akış, iptal sonrası ya da kapanış
			}
			switch ev.Kind {
			case realtime.KindRevoked:
				w.revoked()
				return
			default:
				if !w.changed(ev.V) {
					return
				}
			}
		case <-ping.C:
			res, err := h.recheck(ctx, st)
			switch res {
			case verifyRevoked:
				w.revoked()
				return
			case verifyAborted:
				return // istemci koptu
			case verifyFailed:
				fails++
				closing := fails >= h.maxVerifyFails
				h.verifyLog.log("sse token recheck failed", "role", int(st.req.Role),
					"competition_id", st.req.CompetitionID, "consecutive", fails, "closing", closing, "err", err)
				if closing {
					// Düz kapanış (revoked YOK): geçici hata iptal değildir; istemci yeniden bağlanır ve
					// belirteç bağlanırken doğrulanır. Takılı DB'de akış süresiz doğrulanmadan yaşamaz.
					return
				}
			default:
				fails = 0
			}
			if !w.write(": ping\n\n") {
				return
			}
		}
	}
}

// verifyResult ping tikindeki belirteç denetiminin sonucudur.
type verifyResult int

const (
	verifyOK      verifyResult = iota
	verifyRevoked              // kesin yetki reddi: `revoked` + kapanış
	verifyFailed               // zaman aşımı ya da geçici DB hatası: akış sürer, art arda K kez olursa düz kapanır
	verifyAborted              // istemci koptu: sayılmaz, loglanmaz
)

// recheck belirteci süre sınırlı bir bağlamla yeniden denetler. Yalnızca kesin yetki reddi
// (services.ErrUnauthorized) verifyRevoked döner; zaman aşımı ve geçici DB hatası verifyFailed'dir ve
// denetim bir sonraki ping tikinde yeniden denenir (PC §7.3 iptal güvenlik ağı). Loglama çağırandadır.
func (h *sseHandler) recheck(ctx context.Context, st sseStream) (verifyResult, error) {
	vctx, cancel := context.WithTimeout(ctx, h.verifyTimeout)
	defer cancel()
	err := st.verify(vctx)
	switch {
	case err == nil:
		return verifyOK, nil
	case errors.Is(err, services.ErrUnauthorized):
		return verifyRevoked, err
	case ctx.Err() != nil:
		return verifyAborted, err
	default:
		return verifyFailed, err
	}
}

// throttledWarn aynı uyarıyı seyreltir: ilk çağrı hemen yazılır, sonrakiler `every` dolana kadar
// bastırılıp sayılır; aralık dolunca gelen ilk çağrı bastırılan sayıyla (`suppressed`) yazılır.
// Mutex yerine atomik değerler kullanılır (CODING_RULES §3.4: mutex yalnızca hub ve zamanlayıcıda).
type throttledWarn struct {
	every time.Duration
	now   func() time.Time
	warn  func(msg string, args ...any)

	last       atomic.Int64 // son yazımın UnixNano'su; 0 = hiç yazılmadı
	suppressed atomic.Int64
}

func (l *throttledWarn) log(msg string, args ...any) {
	now := l.now().UnixNano()
	last := l.last.Load()
	if (last != 0 && now-last < int64(l.every)) || !l.last.CompareAndSwap(last, now) {
		l.suppressed.Add(1)
		return
	}
	l.warn(msg, append(args, "suppressed", l.suppressed.Swap(0))...)
}

// currentRev PC §7.3: açık oturumun rev'i, yoksa 0.
func (h *sseHandler) currentRev(ctx context.Context, comp uuid.UUID) (int64, error) {
	s, err := h.d.Game.OpenSession(ctx, comp)
	if err != nil {
		return 0, err
	}
	if s == nil {
		return 0, nil
	}
	return s.Rev, nil
}

// sseWriter her yazımda kısa bir yazma süre sınırı koyar: yanıt vermeyen istemci goroutine'i tutamaz.
type sseWriter struct {
	c  *gin.Context
	rc *http.ResponseController
}

func (w *sseWriter) write(s string) bool {
	// Desteklenmiyorsa (test kaydedicisi) hata yok sayılır; süre sınırı yalnızca bir korumadır.
	_ = w.rc.SetWriteDeadline(time.Now().Add(sseWriteTimeout))
	if _, err := w.c.Writer.WriteString(s); err != nil {
		return false
	}
	w.c.Writer.Flush()
	return true
}

func (w *sseWriter) changed(v int64) bool {
	n := strconv.FormatInt(v, 10)
	return w.write("id: " + n + "\nevent: changed\ndata: {\"v\":" + n + "}\n\n")
}

func (w *sseWriter) revoked() {
	w.write("event: revoked\ndata: " + revokedData + "\n\n")
}

// RevocationHook başarılı iptal uçlarından sonra ilgili akışlara `revoked` gönderir (PC §7.3, §9.4).
// Mevcut iptal uçlarına dokunmadan, /api/v1 grubuna Register'dan önce takılır. Kapsamadığı iptaller
// (ör. 4. host oturumunun en eskiyi düşürmesi) akış döngüsündeki periyodik belirteç denetimiyle yakalanır.
func RevocationHook(r Revoker) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Next()
		if c.Writer.Status() < 200 || c.Writer.Status() >= 300 {
			return
		}
		param := func(name string) (uuid.UUID, bool) {
			id, err := uuid.Parse(c.Param(name))
			return id, err == nil
		}
		switch c.Request.Method + " " + c.FullPath() {
		case "DELETE /api/v1/host/sessions/current":
			if p := middleware.HostFrom(c); p != nil {
				r.RevokeHostSession(p.SessionID)
			}
		case "DELETE /api/v1/play/session":
			if p := middleware.PlayerFrom(c); p != nil {
				r.RevokeDevice(p.DeviceID)
			}
		case "DELETE /api/v1/teams/:id/devices/:deviceId":
			if id, ok := param("deviceId"); ok {
				r.RevokeDevice(id)
			}
		case "POST /api/v1/host/teams/:id/rotate-code", "POST /api/v1/teams/:id/rotate-code":
			if id, ok := param("id"); ok {
				r.RevokeTeam(id)
			}
		case "DELETE /api/v1/competitions/:id/host-sessions/:hsId":
			if id, ok := param("hsId"); ok {
				r.RevokeHostSession(id)
			}
		case "DELETE /api/v1/competitions/:id/display-keys/:keyId":
			if id, ok := param("keyId"); ok {
				r.RevokeDisplayKey(id)
			}
		case "DELETE /api/v1/host/display-keys/:keyId":
			if id, ok := param("keyId"); ok {
				r.RevokeDisplayKey(id)
			}
		}
	}
}
