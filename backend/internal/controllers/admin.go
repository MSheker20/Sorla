package controllers

import (
	"errors"
	"math"
	"net/http"
	"strconv"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
)

const (
	loginFailWindow = 15 * time.Minute
	loginMaxFails   = 5
	// loginMaxEmailFails tüm IP'lerin toplamıdır: dağıtık denemeyi durdurur, tek istemci hesabı kilitleyemez.
	loginMaxEmailFails = 100
	loginLockFor       = 15 * time.Minute
)

type adminController struct{ d Deps }

// RegisterAdmin admin kimliği ve hesap uçlarını kaydeder (d.Auth gerekir) ve rota kimlik tablosunu döner.
func RegisterAdmin(api *gin.RouterGroup, d Deps) []RouteInfo {
	reg := newRegistrar(d)
	registerAdmin(api, reg, d)
	return reg.routes
}

func registerAdmin(api *gin.RouterGroup, reg *registrar, d Deps) {
	if d.Auth == nil {
		return
	}
	a := &adminController{d: d}
	// Giriş: IP başına 20/dk; kilitler ve IP+e-posta sınırı işleyicide (PC §9.5).
	reg.add(api, http.MethodPost, "/auth/login", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("login"), 20.0/60.0, 20), a.login)

	g := api.Group("", middleware.NoStore(), middleware.RequireAdmin(d.Auth))
	lim := middleware.RateLimit(d.Limiter, middleware.ByPrincipal("adm"), 300.0/60.0, 60)
	// Parola değiştirme tahmin yüzeyidir: yönetici başına dakikada 5.
	pw := middleware.RateLimit(d.Limiter, middleware.ByPrincipal("admpw"), 5.0/60.0, 5)
	reg.add(g, http.MethodGet, "/me", AuthAdmin, lim, a.me)
	reg.add(g, http.MethodPut, "/me/password", AuthAdmin, lim, pw, a.changePassword)
	reg.add(g, http.MethodPost, "/me/sessions/revoke-all", AuthAdmin, lim, pw, a.revokeAll)
	registerAdminSessions(api, g, reg, a, lim)
	registerPlatform(api, g, reg, d, lim, pw)
	registerStudio(g, reg, d, lim)
	registerExplore(g, reg, d, lim)
}

type userView struct {
	ID        string  `json:"id"`
	Email     string  `json:"email"`
	Name      string  `json:"name"`
	UILocale  *string `json:"ui_locale"`
	LastLogin *string `json:"last_login_at"`
}

func toUserView(u models.User) userView {
	v := userView{ID: u.ID.String(), Email: u.Email, Name: u.Name, UILocale: u.UILocale}
	if u.LastLoginAt != nil {
		s := u.LastLoginAt.UTC().Format(time.RFC3339)
		v.LastLogin = &s
	}
	return v
}

type tokenView struct {
	Token     string    `json:"token"`
	ExpiresAt time.Time `json:"expires_at"`
}

func respondLocked(c *gin.Context, wait time.Duration) {
	secs := int(math.Ceil(wait.Seconds()))
	if secs < 1 {
		secs = 1
	}
	c.Header("Retry-After", strconv.Itoa(secs))
	RespondError(c, http.StatusLocked, "account_locked")
}

// loginKeys giriş kilidinin IP+e-posta ve e-posta anahtarlarıdır.
func loginKeys(c *gin.Context, email string) (ipKey, emailKey string) {
	return "login:ipemail:" + middleware.ClientKey(c) + ":" + email, "login:email:" + email
}

// login POST /auth/login. IP+e-posta başına 5 hata → yalnız o IP'ye 15 dk kilit; e-posta başına bütün
// IP'lerden 100 hata → hesaba 15 dk kilit (kayıtlı olmayan e-posta için de aynı: kilit durumu kullanıcı
// varlığını sızdırmaz). Kilit sürerken doğru parola da 423 alır. Deneme parola denetiminden önce sayılır.
func (a *adminController) login(c *gin.Context) {
	var body struct {
		Email    string `json:"email"`
		Password string `json:"password"`
		Remember bool   `json:"remember"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if body.Email == "" || body.Password == "" {
		invalid(c)
		return
	}
	email := services.NormalizeEmail(body.Email)
	if len(email) > 254 || len(body.Password) > 1024 {
		RespondError(c, http.StatusUnauthorized, "invalid_credentials")
		return
	}
	lim := a.d.Limiter
	ipKey, emailKey := loginKeys(c, email)
	if wait, ok := lim.Reserve(ipKey, loginFailWindow, loginMaxFails, loginLockFor); !ok {
		respondLocked(c, wait)
		return
	}
	if wait, ok := lim.Reserve(emailKey, loginFailWindow, loginMaxEmailFails, loginLockFor); !ok {
		lim.Refund(ipKey)
		respondLocked(c, wait)
		return
	}
	// IP+e-posta başına: aynı istemcinin tek hesaba art arda denemesi yavaşlatılır.
	if ok, wait := lim.Allow(ipKey, 10.0/60.0, 10); !ok {
		lim.Refund(ipKey)
		lim.Refund(emailKey)
		middleware.RespondRateLimited(c, wait)
		return
	}
	res, err := a.d.Auth.Login(c.Request.Context(), email, body.Password)
	if err != nil {
		if !errors.Is(err, services.ErrInvalidCredentials) {
			lim.Refund(ipKey)
			lim.Refund(emailKey)
		}
		Fail(c, err)
		return
	}
	lim.Reset(ipKey)
	lim.Refund(emailKey) // yalnız bu deneme: başka IP'lerin hataları sayılmaya devam eder
	if res.AdminToken, err = a.remember(c, res, body.Remember); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{"token": res.Token, "expires_at": res.ExpiresAt, "user": toUserView(res.User)})
}

func (a *adminController) me(c *gin.Context) {
	u, err := a.d.Auth.Me(c.Request.Context(), middleware.AdminFrom(c).UserID)
	if err != nil {
		Fail(c, err)
		return
	}
	own, err := a.d.Accounts.Own(c.Request.Context(), u)
	if err != nil {
		Fail(c, err)
		return
	}
	overrides := make([]gin.H, 0, len(own.Overrides)) // işlemi yapan kişiye gösterilmez
	for _, o := range own.Overrides {
		overrides = append(overrides, gin.H{"capability": o.Capability, "value": o.Value, "expires_at": o.ExpiresAt, "reason": o.Reason})
	}
	v := toUserView(*u)
	Respond(c, http.StatusOK, gin.H{"id": v.ID, "email": v.Email, "name": v.Name, "ui_locale": v.UILocale,
		"is_platform_owner": u.IsPlatformOwner, "duty": u.Duty, "plan": u.Plan, "capabilities": toCapabilitiesView(own.Capabilities),
		"overrides": overrides, "media_bytes": own.MediaBytes})
}

func (a *adminController) changePassword(c *gin.Context) {
	var body struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if body.CurrentPassword == "" || len(body.CurrentPassword) > 1024 {
		invalid(c)
		return
	}
	tok, err := a.d.Auth.ChangePassword(c.Request.Context(), middleware.AdminFrom(c).UserID, middleware.AdminFrom(c).SessionID, body.CurrentPassword, body.NewPassword)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, tokenView{Token: tok.Token, ExpiresAt: tok.ExpiresAt})
}

func (a *adminController) revokeAll(c *gin.Context) {
	var body struct {
		CurrentPassword string `json:"current_password"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if body.CurrentPassword == "" || len(body.CurrentPassword) > 1024 {
		invalid(c)
		return
	}
	tok, err := a.d.Auth.RevokeAll(c.Request.Context(), middleware.AdminFrom(c).UserID, middleware.AdminFrom(c).SessionID, body.CurrentPassword)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, tokenView{Token: tok.Token, ExpiresAt: tok.ExpiresAt})
}
