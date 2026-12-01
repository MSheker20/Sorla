package controllers

import (
	"context"
	"net/http"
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
	// AuthAdminHost admin JWT ya da host oturumu kabul eden uçlardır (middleware.RequireAdminOrHost).
	AuthAdminHost = "admin_host"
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
	// HostConnected oturumun host SSE bağlantısı olup olmadığını söyler (parça 3'te hub bağlanır);
	// nil ise her zaman true döner.
	HostConnected func(sessionID uuid.UUID) bool
	// Now test için saat; nil ise time.Now.
	Now func() time.Time
}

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
	if d.HostConnected == nil {
		d.HostConnected = func(uuid.UUID) bool { return true }
	}
	if d.Now == nil {
		d.Now = time.Now
	}
	reg := &registrar{}
	st := &stateBuilder{game: d.Game, hostConnected: d.HostConnected}
	registerAdmin(api, reg, d)
	registerMedia(api, reg, d)
	registerHost(api, reg, d, st)
	registerStageWithdraw(api, reg, d)
	registerPlay(api, reg, d, st)
	registerDisplay(api, reg, d, st)
	return reg.routes
}

// RegisterUnavailable veritabanı hiç kurulamadığında DB gerektiren uçları 503 db_unavailable ile
// yanıtlar (sistem uçları etkilenmez).
func RegisterUnavailable(api *gin.RouterGroup) {
	h := func(c *gin.Context) { RespondError(c, http.StatusServiceUnavailable, "db_unavailable") }
	for _, p := range []string{"/host", "/play", "/display", "/teams", "/auth", "/me", "/admin", "/competitions", "/stages", "/questions", "/scoring-rules", "/media", "/themes"} {
		api.Any(p+"/*path", h)
	}
}

// stateBuilder durum DTO'larını servis çağrılarından üretir (play/display/host ortak).
type stateBuilder struct {
	game          *services.Game
	hostConnected func(uuid.UUID) bool
}

func (b *stateBuilder) media(ctx context.Context, idSets ...[]uuid.UUID) (map[uuid.UUID]string, error) {
	var all []uuid.UUID
	for _, s := range idSets {
		all = append(all, s...)
	}
	return b.game.MediaURLs(ctx, all)
}

// adminOrHost admin JWT ya da host belirteci isteyen ara katmandır. d.Auth nil ise yalnızca host kabul edilir.
func adminOrHost(d Deps) gin.HandlerFunc {
	var adm middleware.AdminAuthenticator
	if d.Auth != nil {
		adm = d.Auth
	}
	return middleware.RequireAdminOrHost(d.Access, adm)
}
