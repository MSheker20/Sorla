package controllers

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Bu dosya hatırlanan stüdyo cihazlarının uçlarıdır (PC §8.2). Cihaz anahtarı yalnız HttpOnly çerezdedir ve
// yalnız /auth uçlarına gider; öbür uçlar Bearer ister, bu yüzden CSRF yüzeyi bu iki uçla sınırlıdır.

const (
	adminCookie     = "sorla_studio"
	adminCookiePath = "/api/v1/auth"
)

func registerAdminSessions(api, g *gin.RouterGroup, reg *registrar, a *adminController, lim gin.HandlerFunc) {
	// Okuldaki bütün cihazlar aynı IP'den çıkar; anahtar 256 bit olduğundan sınır tahmine değil yüke karşıdır.
	ip := middleware.RateLimit(a.d.Limiter, middleware.ByIP("admsess"), 60.0/60.0, 60)
	reg.add(api, http.MethodPost, "/auth/refresh", AuthPublic, middleware.NoStore(), ip, a.sameOrigin, a.refresh)
	reg.add(api, http.MethodPost, "/auth/logout", AuthPublic, middleware.NoStore(), ip, a.sameOrigin, a.logout)
	reg.add(g, http.MethodGet, "/me/sessions", AuthAdmin, lim, a.sessions)
	reg.add(g, http.MethodPost, "/me/sessions/revoke", AuthAdmin, lim, a.revokeSession)
}

// sameOrigin çerezle çalışan uçları yalnız kendi sayfamıza açar. SameSite=Strict aynı alan adının öbür alt
// adlarını durdurmaz; Origin durdurur.
func (a *adminController) sameOrigin(c *gin.Context) {
	if o := c.GetHeader("Origin"); o == "" || o != publicOrigin(c, a.d) {
		RespondError(c, http.StatusForbidden, "forbidden")
		c.Abort()
	}
}

func (a *adminController) setCookie(c *gin.Context, value string, maxAge int) {
	http.SetCookie(c.Writer, &http.Cookie{Name: adminCookie, Value: value, Path: adminCookiePath, MaxAge: maxAge, HttpOnly: true,
		Secure: strings.HasPrefix(publicOrigin(c, a.d), "https://"), SameSite: http.SameSiteStrictMode})
}

func (a *adminController) writeKey(c *gin.Context, t *services.RememberedToken) {
	// Kalan süre belirtecin üretildiği andan sayılır; saat servisinkidir.
	issued := t.ExpiresAt.Add(-services.AdminTokenTTL)
	a.setCookie(c, t.Key, int(t.KeyExpiresAt.Sub(issued)/time.Second))
}

// forget tarayıcıdaki eski cihazı siler: çıkışta, ve her girişte (önceki hesabın hatırlaması kalmaz).
func (a *adminController) forget(c *gin.Context) error {
	key, err := c.Cookie(adminCookie)
	if err != nil {
		return nil // çerez yok
	}
	if err := a.d.Auth.Forget(c.Request.Context(), key); err != nil {
		return err
	}
	a.setCookie(c, "", -1)
	return nil
}

// remember girişten sonra istenirse cihazı kaydeder ve ona bağlı belirteci, istenmezse girişinkini döner.
func (a *adminController) remember(c *gin.Context, res *services.LoginResult, want bool) (services.AdminToken, error) {
	if err := a.forget(c); err != nil {
		return services.AdminToken{}, err
	}
	if !want {
		return res.AdminToken, nil
	}
	t, err := a.d.Auth.Remember(c.Request.Context(), res.User, c.GetHeader("User-Agent"))
	if err != nil {
		return services.AdminToken{}, err
	}
	a.writeKey(c, t)
	return t.AdminToken, nil
}

// refresh POST /auth/refresh: hatırlanan cihaz için yeni belirteç.
func (a *adminController) refresh(c *gin.Context) {
	key, err := c.Cookie(adminCookie)
	if err != nil {
		RespondError(c, http.StatusUnauthorized, "unauthorized")
		return
	}
	t, err := a.d.Auth.Refresh(c.Request.Context(), key)
	if err != nil {
		if errors.Is(err, services.ErrUnauthorized) {
			a.setCookie(c, "", -1)
		}
		Fail(c, err)
		return
	}
	a.writeKey(c, t)
	Respond(c, http.StatusOK, tokenView{Token: t.Token, ExpiresAt: t.ExpiresAt})
}

// logout POST /auth/logout: bu tarayıcının hatırlamasını siler; hatırlanmıyorsa da başarılıdır.
func (a *adminController) logout(c *gin.Context) {
	if err := a.forget(c); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

type adminSessionView struct {
	ID         uuid.UUID `json:"id"`
	Label      string    `json:"label"`
	CreatedAt  time.Time `json:"created_at"`
	LastUsedAt time.Time `json:"last_used_at"`
	ExpiresAt  time.Time `json:"expires_at"`
	Current    bool      `json:"current"`
}

// sessions GET /me/sessions: hesabın hatırlanan cihazları.
func (a *adminController) sessions(c *gin.Context) {
	me := middleware.AdminFrom(c)
	list, err := a.d.Auth.Sessions(c.Request.Context(), me.UserID)
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]adminSessionView, 0, len(list))
	for _, s := range list {
		out = append(out, adminSessionView{ID: s.ID, Label: s.Label, CreatedAt: s.CreatedAt, LastUsedAt: s.LastUsedAt,
			ExpiresAt: s.ExpiresAt, Current: s.ID == me.SessionID})
	}
	Respond(c, http.StatusOK, out)
}

// revokeSession POST /me/sessions/revoke {id}: tek cihazı kapatır.
func (a *adminController) revokeSession(c *gin.Context) {
	var body struct {
		ID uuid.UUID `json:"id"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if err := a.d.Auth.RevokeSession(c.Request.Context(), middleware.AdminFrom(c).UserID, body.ID); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}
