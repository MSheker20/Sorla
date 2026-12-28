package controllers

import (
	"context"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/repository"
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
	// AuthOwner site sahibidir (S50): admin JWT + users.is_platform_owner.
	AuthOwner = "owner"
	// AuthExplore Keşfet'tir: admin JWT + geçerli explore yetkisi; :id'li rotada görünürlük kuralı.
	AuthExplore = "explore"
	// AuthModerator bildirimlere bakandır: admin JWT + moderatör görevi ya da site sahibi.
	AuthModerator = "moderator"
)

// Deps HTTP katmanının bağımlılıklarıdır (yapıcıyla enjekte; global durum yok).
type Deps struct {
	Game   *services.Game
	Access *services.Access
	// Auth yönetici kimlik servisi; nil ise admin uçları kaydedilmez.
	Auth *services.Auth
	// Accounts hesap yönetimi servisi; nil ise Yönetim ve şifre bağlantısı uçları kaydedilmez.
	Accounts *services.Accounts
	// Site panelin Durum bölümünün kaynağıdır (sürüm, disk, gece yedeği).
	Site services.Site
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
	// GameHostConnected aynı soruyu oyun kimliğiyle sorar (etaplar arasında açık oturum olmayabilir).
	GameHostConnected(gameID uuid.UUID) bool
	HostSessionConnected(id uuid.UUID) bool
	DisplayConnected(gameID uuid.UUID) bool
	DisplaySessionConnected(id uuid.UUID) bool
}

type defaultPresence struct{}

func (defaultPresence) HostConnected(uuid.UUID) bool           { return true }
func (defaultPresence) GameHostConnected(uuid.UUID) bool       { return true }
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
	// owners admin rotalarındaki :id'nin sahibini bulur (S42); nil ise :param'lı admin rotası
	// kaydedilemez.
	owners ownerLookup
	// visible Keşfet rotalarındaki :id'nin görünürlük kuralına uyduğunu denetler.
	visible gin.HandlerFunc
	// busy hesabın süren geri yüklemesi ya da Keşfet kopyasıdır (hesap kimliği): aynı anda tek ağır iş.
	busy sync.Map
}

// copyPath görünürlüğü kendisi denetler: yinelenen kopya isteği quiz kaldırılmış olsa da ilk yanıtı alır.
const copyPath = "/quizzes/:id/copy"

// ownedPrefixes admin yolundaki ilk `:id`'nin hangi kaynağın kimliği olduğunu söyler (S42).
var ownedPrefixes = []struct{ prefix, kind string }{
	{"/competitions/:id", repository.OwnedCompetition},
	{"/quizzes/:id", repository.OwnedQuiz},
	{"/competition-teams/:id", repository.OwnedCompetitionTeam},
	{"/questions/:id", repository.OwnedQuestion},
	{"/games/:id", repository.OwnedGame},
	{"/sessions/:id", repository.OwnedSession},
	{"/themes/:id", repository.OwnedTheme},
	{"/media/:id", repository.OwnedMedia},
	{"/slides/:id", repository.OwnedSlide},
}

func (r *registrar) add(g *gin.RouterGroup, method, path, auth string, h ...gin.HandlerFunc) {
	if strings.Contains(path, ":") {
		// İşleyiciden hemen önce: hız sınırı DB sorgusundan önce işler.
		switch auth {
		case AuthAdmin:
			h = slices.Insert(slices.Clone(h), len(h)-1, r.ownerGuard(method, path))
		case AuthExplore:
			if path != copyPath {
				h = slices.Insert(slices.Clone(h), len(h)-1, r.visible)
			}
		}
	}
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
	reg := newRegistrar(d)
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
	for _, p := range []string{"/host", "/play", "/display", "/auth", "/me", "/admin", "/competitions", "/quizzes", "/competition-teams", "/demo", "/games", "/sessions", "/questions", "/slides", "/scoring-rules", "/media", "/themes", "/explore", "/moderation"} {
		api.Any(p+"/*path", h)
	}
}

// stateBuilder durum DTO'larını servis çağrılarından üretir (play/display/host ortak).
type stateBuilder struct {
	game     *services.Game
	access   *services.Access
	presence Presence
	plays    batcher[playKey, *playShared]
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

// ownerLookup kaynak sahibini bulan servistir (*services.Studio ve *services.Media karşılar).
type ownerLookup interface {
	OwnerOf(ctx context.Context, kind string, id uuid.UUID) (*uuid.UUID, bool, error)
}

// newRegistrar sahiplik denetimi için mevcut servisi bağlar.
func newRegistrar(d Deps) *registrar {
	switch {
	case d.Studio != nil:
		return &registrar{owners: d.Studio}
	case d.Media != nil:
		return &registrar{owners: d.Media}
	}
	return &registrar{}
}

// ownerGuard admin rotasındaki kaynağın oturumdaki hesaba ait olduğunu işleyiciden önce denetler
// (S42). Başka hesabın ya da var olmayan kaydı 404 not_found'dur (varlık sızdırılmaz). Sistem
// teması herkesçe okunur, değiştirilemez (409 theme_read_only); sistem medyası stüdyoda görünmez.
// Eşlemesi olmayan :param'lı admin rotası açılışta panikler: yeni uç denetimsiz kalamaz.
func (r *registrar) ownerGuard(method, path string) gin.HandlerFunc {
	kind := ""
	for _, p := range ownedPrefixes {
		if path == p.prefix || strings.HasPrefix(path, p.prefix+"/") {
			kind = p.kind
			break
		}
	}
	if kind == "" || r.owners == nil {
		panic("ownerGuard: sahiplik eşlemesi olmayan admin rotası: " + method + " " + path)
	}
	return func(c *gin.Context) {
		id, err := uuid.Parse(c.Param("id"))
		if err != nil {
			RespondError(c, http.StatusNotFound, "not_found")
			c.Abort()
			return
		}
		owner, found, err := r.owners.OwnerOf(c.Request.Context(), kind, id)
		if err != nil {
			RespondInternal(c, err)
			c.Abort()
			return
		}
		me := middleware.AdminFrom(c).UserID
		switch {
		case found && owner != nil && *owner == me:
			c.Next()
		case found && owner == nil && kind == repository.OwnedTheme && method == http.MethodGet:
			c.Next()
		case found && owner == nil && kind == repository.OwnedTheme:
			RespondError(c, http.StatusConflict, "theme_read_only")
			c.Abort()
		default:
			RespondError(c, http.StatusNotFound, "not_found")
			c.Abort()
		}
	}
}
