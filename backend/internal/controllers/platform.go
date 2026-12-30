package controllers

import (
	"net/http"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Bu dosya Yönetim panelinin uçlarıdır (PC §8.2a, S50). Hedef hesap yüzünden 401 dönülmez: arayüz
// 401'de site sahibinin oturumunu siler.

type platformController struct{ d Deps }

// registerPlatform site sahibi uçlarını g'ye (RequireAdmin'li), şifre bağlantısı ucunu api'ye kaydeder.
func registerPlatform(api, g *gin.RouterGroup, reg *registrar, d Deps, lim, pw gin.HandlerFunc) {
	if d.Accounts == nil {
		return
	}
	p := &platformController{d: d}
	reg.add(api, http.MethodPost, "/auth/password-link", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("pwlink"), 10.0/60.0, 10), p.useLink)

	reg.add(api, http.MethodPost, "/auth/account-request", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("accreq"), 5.0/3600.0, 5), p.requestAccount)

	// Ad değişikliği silinmeyen kayıt yazar: hesap başına dakikada 5.
	reg.add(g, http.MethodPut, "/me/name", AuthAdmin, lim,
		middleware.RateLimit(d.Limiter, middleware.ByPrincipal("admname"), 5.0/60.0, 5), p.rename)

	reg.add(g, http.MethodGet, "/me/notifications", AuthAdmin, lim, p.notifications)
	reg.add(g, http.MethodPost, "/me/notifications/read", AuthAdmin, lim, p.readNotifications)

	reg.add(g, http.MethodPost, "/feedback", AuthAdmin, lim, feedbackLimit(d), p.sendFeedback)

	o := g.Group("/admin", middleware.RequirePlatformOwner(), lim)
	reg.add(o, http.MethodGet, "/accounts", AuthOwner, p.accounts)
	reg.add(o, http.MethodPost, "/accounts", AuthOwner, pw, p.createAccount)
	reg.add(o, http.MethodPost, "/accounts/:id/password-link", AuthOwner, pw, p.createLink)
	reg.add(o, http.MethodPost, "/accounts/:id/disable", AuthOwner, pw, p.setDisabled(true))
	reg.add(o, http.MethodPost, "/accounts/:id/enable", AuthOwner, pw, p.setDisabled(false))
	reg.add(o, http.MethodPatch, "/accounts/:id", AuthOwner, p.updateAccount)
	reg.add(o, http.MethodPut, "/accounts/:id/overrides/:capability", AuthOwner, p.setOverride)
	reg.add(o, http.MethodDelete, "/accounts/:id/overrides/:capability", AuthOwner, p.removeOverride)
	reg.add(o, http.MethodGet, "/account-requests", AuthOwner, p.accountRequests)
	reg.add(o, http.MethodPost, "/account-requests/:id/approve", AuthOwner, pw, p.approveRequest)
	reg.add(o, http.MethodPost, "/account-requests/:id/reject", AuthOwner, p.rejectRequest)
	reg.add(o, http.MethodGet, "/feedback", AuthOwner, p.feedback)
	reg.add(o, http.MethodPost, "/feedback/:id/resolve", AuthOwner, p.resolveFeedback)
	reg.add(o, http.MethodDelete, "/feedback/:id", AuthOwner, p.deleteFeedback)
	reg.add(o, http.MethodGet, "/settings", AuthOwner, p.settings)
	reg.add(o, http.MethodPut, "/settings", AuthOwner, p.updateSettings)
	reg.add(o, http.MethodGet, "/events", AuthOwner, p.events)
	reg.add(o, http.MethodGet, "/games", AuthOwner, p.liveGames)
	reg.add(o, http.MethodGet, "/status", AuthOwner, p.status)
}

type accountView struct {
	ID          uuid.UUID  `json:"id"`
	Name        string     `json:"name"`
	Email       string     `json:"email"`
	Status      string     `json:"status"` // active | password_pending | disabled
	CreatedAt   time.Time  `json:"created_at"`
	LastLoginAt *time.Time `json:"last_login_at"`
	QuizCount   int        `json:"quiz_count"`
	MediaBytes  int64      `json:"media_bytes"`
	OpenGames   int        `json:"open_game_count"`

	Duty         string           `json:"duty"`
	Plan         string           `json:"plan"`
	Overrides    []overrideView   `json:"overrides"`
	Capabilities capabilitiesView `json:"capabilities"`
}

// overrideView geçerli istisnadır; expires_at null ise kalıcıdır.
type overrideView struct {
	Capability string     `json:"capability"`
	Value      *int       `json:"value"`
	ExpiresAt  *time.Time `json:"expires_at"`
	Reason     *string    `json:"reason"`
	CreatedAt  time.Time  `json:"created_at"`
}

// capabilitiesView hesabın etkin yetkileridir; open_games null ise sınırsızdır.
type capabilitiesView struct {
	Explore      bool  `json:"explore"`
	Share        bool  `json:"share"`
	MediaQuotaMB int64 `json:"media_quota_mb"`
	OpenGames    *int  `json:"open_games"`
	TeamsPerGame int   `json:"teams_per_game"`
}

func toCapabilitiesView(c services.Capabilities) capabilitiesView {
	return capabilitiesView{Explore: c.Explore, Share: c.Share, MediaQuotaMB: c.MediaQuota >> 20, OpenGames: c.OpenGames, TeamsPerGame: c.TeamsPerGame}
}

func toAccountView(a services.Account) accountView {
	status := "active"
	switch {
	case a.DisabledAt != nil:
		status = "disabled"
	case a.PasswordPending:
		status = "password_pending"
	}
	overrides := make([]overrideView, 0, len(a.Overrides))
	for _, o := range a.Overrides {
		overrides = append(overrides, overrideView{Capability: o.Capability, Value: o.Value, ExpiresAt: o.ExpiresAt, Reason: o.Reason, CreatedAt: o.CreatedAt})
	}
	return accountView{ID: a.ID, Name: a.Name, Email: a.Email, Status: status, CreatedAt: a.CreatedAt, LastLoginAt: a.LastLoginAt,
		QuizCount: a.Quizzes, MediaBytes: a.MediaBytes, OpenGames: a.OpenGames,
		Duty: a.Duty, Plan: a.Plan, Overrides: overrides, Capabilities: toCapabilitiesView(a.Capabilities)}
}

func (p *platformController) accounts(c *gin.Context) {
	rows, err := p.d.Accounts.List(c.Request.Context())
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]accountView, 0, len(rows))
	for _, r := range rows {
		out = append(out, toAccountView(r))
	}
	Respond(c, http.StatusOK, out)
}

// confirm site sahibinin kendi şifresini doğrular; geçmezse yanıtı yazar.
func (p *platformController) confirm(c *gin.Context, password string) bool {
	if password == "" || len(password) > 1024 {
		invalid(c)
		return false
	}
	if err := p.d.Auth.CheckPassword(c.Request.Context(), middleware.AdminFrom(c).UserID, password); err != nil {
		Fail(c, err)
		return false
	}
	return true
}

// confirmTarget {current_password} gövdesini doğrular ve yoldaki kimliği (hesap ya da istek) döner.
func (p *platformController) confirmTarget(c *gin.Context) (uuid.UUID, bool) {
	var body struct {
		CurrentPassword string `json:"current_password"`
	}
	if !bindJSON(c, &body, false) || !p.confirm(c, body.CurrentPassword) {
		return uuid.Nil, false
	}
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		RespondError(c, http.StatusNotFound, "not_found")
		return uuid.Nil, false
	}
	return id, true
}

// linkView bağlantıdır; ham kod yalnız bu yanıtta ve adresin # parçasında bulunur.
func (p *platformController) linkView(c *gin.Context, id uuid.UUID, l *services.AccountLink) gin.H {
	return gin.H{"account_id": id, "url": publicOrigin(c, p.d) + "/set-password#t=" + l.Token, "expires_at": l.ExpiresAt}
}

func (p *platformController) createAccount(c *gin.Context) {
	var body struct {
		Email           string `json:"email"`
		Name            string `json:"name"`
		CurrentPassword string `json:"current_password"`
	}
	if !bindJSON(c, &body, false) || !p.confirm(c, body.CurrentPassword) {
		return
	}
	u, link, err := p.d.Accounts.CreateWithLink(c.Request.Context(), services.PanelActor(middleware.AdminFrom(c).UserID),
		services.NewAccount{Email: services.NormalizeEmail(body.Email), Name: strings.TrimSpace(body.Name)})
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, p.linkView(c, u.ID, link))
}

func (p *platformController) createLink(c *gin.Context) {
	id, ok := p.confirmTarget(c)
	if !ok {
		return
	}
	link, err := p.d.Accounts.CreateLink(c.Request.Context(), services.PanelActor(middleware.AdminFrom(c).UserID), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, p.linkView(c, id, link))
}

func (p *platformController) setDisabled(disabled bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := p.confirmTarget(c)
		if !ok {
			return
		}
		if err := p.d.Accounts.SetDisabled(c.Request.Context(), services.PanelActor(middleware.AdminFrom(c).UserID), id, disabled); err != nil {
			Fail(c, err)
			return
		}
		Respond(c, http.StatusOK, gin.H{})
	}
}

// rename PUT /me/name: hesap kendi adını değiştirir.
func (p *platformController) rename(c *gin.Context) {
	var body struct {
		Name string `json:"name"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	me, name := middleware.AdminFrom(c).UserID, strings.TrimSpace(body.Name)
	if err := p.d.Accounts.Rename(c.Request.Context(), me, name); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

func (p *platformController) updateAccount(c *gin.Context) {
	var body struct {
		Name *string `json:"name"`
		Duty *string `json:"duty"`
		Plan *string `json:"plan"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if body.Name != nil {
		*body.Name = strings.TrimSpace(*body.Name)
	}
	if body.Name == nil && body.Duty == nil && body.Plan == nil {
		invalid(c)
		return
	}
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	if err := p.d.Accounts.Update(c.Request.Context(), services.PanelActor(middleware.AdminFrom(c).UserID), id,
		services.AccountPatch{Name: body.Name, Duty: body.Duty, Plan: body.Plan}); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

func (p *platformController) setOverride(c *gin.Context) {
	var body struct {
		Value  services.Opt[*int] `json:"value"` // null sınırsızdır; alan yoksa istek geçersizdir
		Days   *int               `json:"expires_in_days"`
		Reason string             `json:"reason"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if !body.Value.Set {
		invalid(c)
		return
	}
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	if err := p.d.Accounts.SetOverride(c.Request.Context(), middleware.AdminFrom(c).UserID, id,
		services.OverrideInput{Capability: c.Param("capability"), Value: body.Value.Val, Days: body.Days, Reason: body.Reason}); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

func (p *platformController) removeOverride(c *gin.Context) {
	kind := c.Query("kind")
	if kind != "permanent" && kind != "temporary" {
		invalid(c)
		return
	}
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	if err := p.d.Accounts.RemoveOverride(c.Request.Context(), middleware.AdminFrom(c).UserID, id, c.Param("capability"), kind == "temporary"); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

// settings site ayarlarıdır; media_quota_mb istisnası olmayan her hesabın alanıdır.
func (p *platformController) settings(c *gin.Context) {
	mb, err := p.d.Accounts.DefaultMediaQuotaMB(c.Request.Context())
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{"media_quota_mb": mb})
}

func (p *platformController) updateSettings(c *gin.Context) {
	var body struct {
		MediaQuotaMB *int `json:"media_quota_mb"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if err := p.d.Accounts.SetDefaultMediaQuotaMB(c.Request.Context(), middleware.AdminFrom(c).UserID, body.MediaQuotaMB); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

func (p *platformController) events(c *gin.Context) {
	rows, err := p.d.Accounts.Events(c.Request.Context())
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]gin.H, 0, len(rows))
	for _, e := range rows {
		out = append(out, gin.H{"id": e.ID, "source": e.Source, "action": e.Action, "account_name": e.AccountName,
			"account_email": e.AccountEmail, "actor_name": e.ActorName, "detail": e.Detail, "created_at": e.CreatedAt})
	}
	Respond(c, http.StatusOK, out)
}

// liveGames açık oyunları döner. Quiz ve etap adı, soru, sonuç ve PIN yanıta girmez.
func (p *platformController) liveGames(c *gin.Context) {
	rows, err := p.d.Accounts.LiveGames(c.Request.Context())
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]gin.H, 0, len(rows))
	for _, g := range rows {
		out = append(out, gin.H{"id": g.ID, "account_name": g.AccountName, "started_at": g.StartedAt, "playing": g.Playing,
			"status": g.Status, "stage": g.Stage, "stage_count": g.StageCount, "question": g.Question, "question_count": g.QuestionCount,
			"tiebreak": g.Tiebreak, "team_count": g.TeamCount, "last_activity_at": g.LastActivityAt,
			"host_connected": p.d.Presence.GameHostConnected(g.ID)})
	}
	Respond(c, http.StatusOK, out)
}

// status sürüm, boş disk ve son gece yedeğidir.
func (p *platformController) status(c *gin.Context) {
	Respond(c, http.StatusOK, p.d.Site.Status(time.Now()))
}

// useLink POST /auth/password-link: kişi şifresini bağlantıyla belirler. Oturum açmaz; giriş kilidini temizler.
func (p *platformController) useLink(c *gin.Context) {
	var body struct {
		Token    string `json:"token"`
		Password string `json:"password"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if body.Token == "" || body.Password == "" {
		invalid(c)
		return
	}
	email, err := p.d.Accounts.UseLink(c.Request.Context(), body.Token, body.Password)
	if err != nil {
		Fail(c, err)
		return
	}
	ipKey, emailKey := loginKeys(c, email)
	p.d.Limiter.Reset(ipKey)
	p.d.Limiter.Reset(emailKey)
	Respond(c, http.StatusOK, gin.H{})
}
