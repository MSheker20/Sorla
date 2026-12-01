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
	loginLockFor    = 15 * time.Minute
)

type adminController struct{ d Deps }

// RegisterAdmin admin kimliği ve hesap uçlarını kaydeder (d.Auth gerekir) ve rota kimlik tablosunu döner.
func RegisterAdmin(api *gin.RouterGroup, d Deps) []RouteInfo {
	reg := &registrar{}
	registerAdmin(api, reg, d)
	return reg.routes
}

func registerAdmin(api *gin.RouterGroup, reg *registrar, d Deps) {
	if d.Auth == nil {
		return
	}
	a := &adminController{d: d}
	// Giriş: IP başına 20/dk; e-posta kilidi ve IP+e-posta sınırı işleyicide (PC §9.5).
	reg.add(api, http.MethodPost, "/auth/login", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("login"), 20.0/60.0, 20), a.login)

	g := api.Group("", middleware.NoStore(), middleware.RequireAdmin(d.Auth))
	lim := middleware.RateLimit(d.Limiter, middleware.ByPrincipal("adm"), 300.0/60.0, 60)
	// Parola değiştirme tahmin yüzeyidir: yönetici başına dakikada 5.
	pw := middleware.RateLimit(d.Limiter, middleware.ByPrincipal("admpw"), 5.0/60.0, 5)
	reg.add(g, http.MethodGet, "/me", AuthAdmin, lim, a.me)
	reg.add(g, http.MethodPut, "/me/password", AuthAdmin, lim, pw, a.changePassword)
	reg.add(g, http.MethodPost, "/me/sessions/revoke-all", AuthAdmin, lim, a.revokeAll)
	reg.add(g, http.MethodGet, "/admin/users", AuthAdmin, lim, a.listUsers)
	reg.add(g, http.MethodPost, "/admin/users", AuthAdmin, lim, a.createUser)
	reg.add(g, http.MethodDelete, "/admin/users/:id", AuthAdmin, lim, a.deleteUser)
	registerStudio(g, reg, d, lim)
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

// login POST /auth/login. E-posta başına 5 ardışık hata → 15 dk kilit (kayıtlı olmayan e-posta için
// de aynı: kilit durumu kullanıcı varlığını sızdırmaz); kilit sürerken doğru parola da 423 alır.
func (a *adminController) login(c *gin.Context) {
	var body struct {
		Email    string `json:"email"`
		Password string `json:"password"`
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
	lockKey := "login:email:" + email
	if wait, blocked := lim.Blocked(lockKey); blocked {
		respondLocked(c, wait)
		return
	}
	// IP+e-posta başına: aynı istemcinin tek hesaba art arda denemesi yavaşlatılır.
	if ok, wait := lim.Allow("login:ipemail:"+middleware.ClientKey(c)+":"+email, 10.0/60.0, 10); !ok {
		middleware.RespondRateLimited(c, wait)
		return
	}
	res, err := a.d.Auth.Login(c.Request.Context(), email, body.Password)
	if err != nil {
		if errors.Is(err, services.ErrInvalidCredentials) {
			lim.Failure(lockKey, loginFailWindow, loginMaxFails, loginLockFor)
		}
		Fail(c, err)
		return
	}
	lim.Reset(lockKey)
	Respond(c, http.StatusOK, gin.H{"token": res.Token, "expires_at": res.ExpiresAt, "user": toUserView(res.User)})
}

func (a *adminController) me(c *gin.Context) {
	u, err := a.d.Auth.Me(c.Request.Context(), middleware.AdminFrom(c).UserID)
	if err != nil {
		Fail(c, err)
		return
	}
	v := toUserView(*u)
	Respond(c, http.StatusOK, gin.H{"id": v.ID, "email": v.Email, "name": v.Name, "ui_locale": v.UILocale})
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
	tok, err := a.d.Auth.ChangePassword(c.Request.Context(), middleware.AdminFrom(c).UserID, body.CurrentPassword, body.NewPassword)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, tokenView{Token: tok.Token, ExpiresAt: tok.ExpiresAt})
}

func (a *adminController) revokeAll(c *gin.Context) {
	tok, err := a.d.Auth.RevokeAll(c.Request.Context(), middleware.AdminFrom(c).UserID)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, tokenView{Token: tok.Token, ExpiresAt: tok.ExpiresAt})
}

func (a *adminController) listUsers(c *gin.Context) {
	us, err := a.d.Auth.ListUsers(c.Request.Context())
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]userView, 0, len(us))
	for _, u := range us {
		out = append(out, toUserView(u))
	}
	Respond(c, http.StatusOK, out)
}

func (a *adminController) createUser(c *gin.Context) {
	var body struct {
		Email    string `json:"email"`
		Name     string `json:"name"`
		Password string `json:"password"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	u, err := a.d.Auth.CreateUser(c.Request.Context(), body.Email, body.Name, body.Password)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, toUserView(*u))
}

func (a *adminController) deleteUser(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	if err := a.d.Auth.DeleteUser(c.Request.Context(), middleware.AdminFrom(c).UserID, id); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}
