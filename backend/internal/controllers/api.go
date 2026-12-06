package controllers

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Auth rota kimlik türü etiketleri (RouteInfo.Auth).
const (
	AuthPublic  = "public"
	AuthAdmin   = "admin"
	AuthHost    = "host"
	AuthPlayer  = "player"
	AuthDisplay = "display"
)

// Deps HTTP katmanının bağımlılıklarıdır (yapıcıyla enjekte; global durum yok).
type Deps struct {
	Game   *services.Game
	Access *services.Access
	// Auth yönetici kimlik servisi; nil ise admin uçları kaydedilmez.
	Auth *services.Auth
	// Studio içerik CRUD servisi; nil ise stüdyo uçları kaydedilmez.
	Studio *services.Studio
	// Media medya kütüphanesi servisi; nil ise medya uçları kaydedilmez.
	Media *services.Media
	// ServeUploads true ise API /uploads'u kendisi sunar (yalnızca geliştirme; üretimde nginx).
	ServeUploads bool
	Limiter      *middleware.Limiter
	// Presence SSE bağlantı durumlarıdır (*realtime.Notifier karşılar); nil ise host bağlı, diğerleri
	// bağlı değil sayılır.
	Presence Presence
	// PublicOrigin katılım/eşleştirme/display adreslerinin köküdür (ör. https://sorla.msheker.dev);
	// boşsa istekten (X-Forwarded-Proto + Host) türetilir.
	PublicOrigin string
	// Now test için saat; nil ise time.Now.
	Now func() time.Time
}

// Presence SSE bağlantı durumu sorgularıdır.
type Presence interface {
	// HostConnected oturumun oyununda bağlı bir host akışı (ya da kopma toleransı) var mı.
	HostConnected(sessionID uuid.UUID) bool
	HostSessionConnected(id uuid.UUID) bool
	DisplayConnected(gameID uuid.UUID) bool
	DisplaySessionConnected(id uuid.UUID) bool
}

type defaultPresence struct{}

func (defaultPresence) HostConnected(uuid.UUID) bool           { return true }
func (defaultPresence) HostSessionConnected(uuid.UUID) bool    { return false }
func (defaultPresence) DisplayConnected(uuid.UUID) bool        { return false }
func (defaultPresence) DisplaySessionConnected(uuid.UUID) bool { return false }

// RouteInfo kayıtlı bir rotanın kimlik bildirimidir (her rota ya bir rol ister ya da açıkça public'tir).
type RouteInfo struct {
	Method string
	Path   string
	Auth   string
}

// registrar rotaları kaydeder ve kimlik türünü açıkça not eder.
type registrar struct {
	routes []RouteInfo
}

func (r *registrar) add(g *gin.RouterGroup, method, path, auth string, h ...gin.HandlerFunc) {
	g.Handle(method, path, h...)
	r.routes = append(r.routes, RouteInfo{Method: method, Path: g.BasePath() + path, Auth: auth})
}

// Register host, play ve display uçlarını api grubuna (/api/v1) kaydeder ve rota kimlik
// tablosunu döner. SSE uçları bu parçada yoktur (parça 3).
func Register(api *gin.RouterGroup, d Deps) []RouteInfo {
	if d.Presence == nil {
		d.Presence = defaultPresence{}
	}
	if d.Now == nil {
		d.Now = time.Now
	}
	reg := &registrar{}
	st := &stateBuilder{game: d.Game, access: d.Access, presence: d.Presence}
	registerAdmin(api, reg, d)
	registerMedia(api, reg, d)
	registerHost(api, reg, d, st)
	registerPlay(api, reg, d, st)
	registerDisplay(api, reg, d, st)
	return reg.routes
}

// RegisterUnavailable veritabanı hiç kurulamadığında DB gerektiren uçları 503 db_unavailable ile
// yanıtlar (sistem uçları etkilenmez).
func RegisterUnavailable(api *gin.RouterGroup) {
	h := func(c *gin.Context) { RespondError(c, http.StatusServiceUnavailable, "db_unavailable") }
	for _, p := range []string{"/host", "/play", "/display", "/auth", "/me", "/quizzes", "/quiz-teams", "/games", "/sessions", "/questions", "/scoring-rules", "/media", "/themes"} {
		api.Any(p+"/*path", h)
	}
}

// stateBuilder durum DTO'larını servis çağrılarından üretir (play/display/host ortak).
type stateBuilder struct {
	game     *services.Game
	access   *services.Access
	presence Presence
}

func (b *stateBuilder) media(ctx context.Context, idSets ...[]uuid.UUID) (map[uuid.UUID]string, error) {
	var all []uuid.UUID
	for _, s := range idSets {
		all = append(all, s...)
	}
	return b.game.MediaURLs(ctx, all)
}

// publicOrigin katılım/eşleştirme adreslerinin kökünü döner (Deps.PublicOrigin ya da istekten).
func publicOrigin(c *gin.Context, d Deps) string {
	if d.PublicOrigin != "" {
		return strings.TrimRight(d.PublicOrigin, "/")
	}
	// PUBLIC_ORIGIN yoksa (yalnız geliştirme; production'da zorunlu) tarayıcının Origin başlığı kullanılır:
	// Vite vekili Host'u API adresine çevirir, Origin ise kullanıcının açtığı adrestir. Yanıt yalnız
	// isteği yapan host oturumuna döner; başlığı değiştiren yalnız kendi bağlantısını bozar.
	if o, err := url.Parse(c.GetHeader("Origin")); err == nil && (o.Scheme == "http" || o.Scheme == "https") && o.Host != "" {
		return o.Scheme + "://" + o.Host
	}
	scheme := "https"
	if c.Request.TLS == nil && !strings.EqualFold(c.GetHeader("X-Forwarded-Proto"), "https") {
		scheme = "http"
	}
	return scheme + "://" + c.Request.Host
}
