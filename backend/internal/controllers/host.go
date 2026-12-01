package controllers

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/dto"
	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const ctxSessionID = "host.session_id"

type hostController struct {
	d  Deps
	st *stateBuilder
}

func registerHost(api *gin.RouterGroup, reg *registrar, d Deps, st *stateBuilder) {
	h := &hostController{d: d, st: st}
	g := api.Group("/host")

	// PIN girişi: IP başına dakikada 10 istek; yarışma başına kilit serviste (PC §9.3, §9.5).
	reg.add(g, http.MethodPost, "/sessions", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("hostpin"), 10.0/60.0, 10), h.login)

	reg.add(g, http.MethodGet, "/competitions/:id/public", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("hostpub"), 30.0/60.0, 30), h.publicInfo)

	auth := g.Group("", middleware.NoStore(), middleware.RequireHost(d.Access))
	act := middleware.RateLimit(d.Limiter, middleware.ByPrincipal("hostact"), 20, 20)
	state := middleware.RateLimit(d.Limiter, middleware.ByPrincipal("state"), 20, 20)

	reg.add(auth, http.MethodDelete, "/sessions/current", AuthHost, h.logout)
	reg.add(auth, http.MethodGet, "/competition", AuthHost, state, h.competition)
	// GEÇİCİ: admin JWT gelince admin ucu `/competitions/:id/teams` esastır; bu uç yazdırma kolaylığı olarak
	// kalır ya da kaldırılır (PC §8.9). Katılım kodu taşır: yalnızca host, no-store, log'a girmez.
	reg.add(auth, http.MethodGet, "/team-cards", AuthHost, state, h.teamCards)
	reg.add(auth, http.MethodGet, "/game/state", AuthHost, state, h.state)
	reg.add(auth, http.MethodPost, "/game/sessions", AuthHost, act, h.createSession)

	game := auth.Group("/game/:sid", h.scope)
	reg.add(game, http.MethodPost, "/actions/:action", AuthHost, act, h.action)
	reg.add(game, http.MethodPost, "/answers", AuthHost, act, h.submitAnswer)
	reg.add(game, http.MethodPut, "/answers/:teamId", AuthHost, act, h.overrideAnswer)
	reg.add(game, http.MethodDelete, "/answers/:teamId", AuthHost, act, h.deleteAnswer)
	reg.add(game, http.MethodPost, "/score-adjustments", AuthHost, act, h.scoreAdjust)
	reg.add(game, http.MethodPost, "/score-events/:eventId/reverse", AuthHost, act, h.reverse)
	reg.add(game, http.MethodGet, "/score-events", AuthHost, state, h.scoreEvents)

	reg.add(auth, http.MethodPost, "/teams/:id/rotate-code", AuthHost, act, h.rotateCode)
	reg.add(auth, http.MethodGet, "/display-keys", AuthHost, h.listDisplayKeys)
	reg.add(auth, http.MethodPost, "/display-keys", AuthHost, act, h.createDisplayKey)
	reg.add(auth, http.MethodDelete, "/display-keys/:keyId", AuthHost, act, h.revokeDisplayKey)

	// PC §8.4: cihaz listesi/iptali admin ve host'a açıktır (RequireAdminOrHost). Host kendi yarışmasının
	// grubuna, admin her gruba erişir.
	teams := api.Group("/teams", middleware.NoStore(), adminOrHost(d))
	reg.add(teams, http.MethodGet, "/:id/devices", AuthAdminHost, h.listDevices)
	reg.add(teams, http.MethodDelete, "/:id/devices/:deviceId", AuthAdminHost, act, h.revokeDevice)
}

// scope :sid oturumunun host token'ının yarışmasına ait olduğunu doğrular; değilse 404 (varlık sızdırılmaz).
func (h *hostController) scope(c *gin.Context) {
	sid, err := uuid.Parse(c.Param("sid"))
	if err != nil {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"success": false, "error": "not_found"})
		return
	}
	comp, err := h.d.Game.SessionCompetitionID(c.Request.Context(), sid)
	if err != nil {
		if services.Code(err) == "not_found" {
			c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"success": false, "error": "not_found"})
			return
		}
		Fail(c, err)
		c.Abort()
		return
	}
	if comp != middleware.HostFrom(c).CompetitionID {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"success": false, "error": "not_found"})
		return
	}
	c.Set(ctxSessionID, sid)
	c.Next()
}

func sessionID(c *gin.Context) uuid.UUID {
	v, _ := c.Get(ctxSessionID)
	id, _ := v.(uuid.UUID)
	return id
}

// ---- giriş / çıkış

type loginBody struct {
	CompetitionID uuid.UUID `json:"competition_id"`
	PIN           string    `json:"pin"`
	Label         string    `json:"label"`
}

type loginResponse struct {
	HostToken string    `json:"host_token"`
	ExpiresAt time.Time `json:"expires_at"`
}

// login POST /host/sessions. PIN hiçbir yerde loglanmaz.
func (h *hostController) login(c *gin.Context) {
	var body loginBody
	if !bindJSON(c, &body, false) {
		return
	}
	if body.CompetitionID == uuid.Nil || len(body.Label) > 200 || len(body.PIN) < 6 || len(body.PIN) > 8 {
		invalid(c)
		return
	}
	for _, r := range body.PIN {
		if r < '0' || r > '9' {
			invalid(c)
			return
		}
	}
	res, err := h.d.Access.HostLogin(c.Request.Context(), services.HostLoginRequest{CompetitionID: body.CompetitionID,
		PIN: body.PIN, Label: body.Label, IP: c.ClientIP(), UserAgent: c.GetHeader("User-Agent")})
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, loginResponse{HostToken: res.Token, ExpiresAt: res.ExpiresAt})
}

// logout DELETE /host/sessions/current.
func (h *hostController) logout(c *gin.Context) {
	if err := h.d.Access.RevokeHostSession(c.Request.Context(), middleware.HostFrom(c).SessionID); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

// ---- durum

// state GET /host/game/state: açık oturum yoksa {session: null}.
func (h *hostController) state(c *gin.Context) {
	p := middleware.HostFrom(c)
	s, err := h.d.Game.OpenSession(c.Request.Context(), p.CompetitionID)
	if err != nil {
		Fail(c, err)
		return
	}
	if s == nil {
		Respond(c, http.StatusOK, gin.H{"session": nil, "server_now": h.d.Game.Now()})
		return
	}
	state, err := h.st.host(c.Request.Context(), s.ID)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, state)
}

// competition GET /host/competition → {competition, stages, teams, open_session_id?} (PC §8.9).
func (h *hostController) competition(c *gin.Context) {
	ctx := c.Request.Context()
	o, err := h.d.Game.CompetitionOverview(ctx, middleware.HostFrom(c).CompetitionID)
	if err != nil {
		Fail(c, err)
		return
	}
	var logos []uuid.UUID
	for _, t := range o.Teams {
		if t.LogoAssetID != nil {
			logos = append(logos, *t.LogoAssetID)
		}
	}
	media, err := h.d.Game.MediaURLs(ctx, logos)
	if err != nil {
		Fail(c, err)
		return
	}
	loc := o.Competition.DefaultLocale
	stages := make([]gin.H, 0, len(o.Stages))
	for _, st := range o.Stages {
		stages = append(stages, gin.H{"id": st.ID, "title": dto.ResolveText(st.Title, loc, loc), "status": st.Status,
			"advance_count": st.AdvanceCount, "carry_points": st.CarryPoints, "question_count": st.QuestionCount})
	}
	teams := make([]gin.H, 0, len(o.Teams))
	for _, t := range o.Teams {
		tm := gin.H{"id": t.ID, "number": o.Numbers[t.ID], "name": dto.ResolveText(t.Name, loc, loc), "color": t.Color, "shape": t.Shape, "fill": t.Fill}
		if t.LogoAssetID != nil {
			if u, ok := media[*t.LogoAssetID]; ok {
				tm["logo_url"] = u
			}
		}
		teams = append(teams, tm)
	}
	out := gin.H{"competition": gin.H{"id": o.Competition.ID, "title": dto.ResolveText(o.Competition.Title, loc, loc),
		"default_locale": loc, "content_locales": o.Competition.ContentLocales, "answer_mode": o.Competition.AnswerMode,
		"status": o.Competition.Status}, "stages": stages, "teams": teams, "open_session_id": o.OpenSessionID}
	Respond(c, http.StatusOK, out)
}

// teamCards GET /host/team-cards → [{id, number, name, color, shape, fill, join_code}] (PC §8.9).
func (h *hostController) teamCards(c *gin.Context) {
	ctx := c.Request.Context()
	p := middleware.HostFrom(c)
	o, err := h.d.Game.CompetitionOverview(ctx, p.CompetitionID)
	if err != nil {
		Fail(c, err)
		return
	}
	cards, err := h.d.Game.TeamCards(ctx, p.CompetitionID)
	if err != nil {
		Fail(c, err)
		return
	}
	loc := o.Competition.DefaultLocale
	out := make([]gin.H, 0, len(cards))
	for _, tc := range cards {
		t := tc.Team
		out = append(out, gin.H{"id": t.ID, "number": tc.Number, "name": dto.ResolveText(t.Name, loc, loc),
			"color": t.Color, "shape": t.Shape, "fill": t.Fill, "join_code": tc.JoinCode})
	}
	Respond(c, http.StatusOK, out)
}

type createSessionBody struct {
	StageID   uuid.UUID `json:"stage_id"`
	RequestID string    `json:"request_id"`
}

// createSession POST /host/game/sessions: create_session eylemi (PC §4.3, §8.9).
func (h *hostController) createSession(c *gin.Context) {
	var body createSessionBody
	if !bindJSON(c, &body, false) {
		return
	}
	if body.StageID == uuid.Nil {
		invalid(c)
		return
	}
	rid, ok := parseRequestID(c, body.RequestID)
	if !ok {
		return
	}
	p := middleware.HostFrom(c)
	hid := p.SessionID
	s, replayed, err := h.d.Game.CreateSession(c.Request.Context(), services.CreateSessionRequest{CompetitionID: p.CompetitionID,
		StageID: body.StageID, RequestID: rid, HostSessionID: &hid})
	if err != nil {
		Fail(c, err)
		return
	}
	state, err := h.st.host(c.Request.Context(), s.ID)
	if err != nil {
		Fail(c, err)
		return
	}
	status := http.StatusCreated
	if replayed {
		status = http.StatusOK
	}
	Respond(c, status, state)
}

// ---- eylemler

type actionBody struct {
	FromVersion     *int64     `json:"from_version"`
	RequestID       string     `json:"request_id"`
	QuestionID      *uuid.UUID `json:"question_id"`
	Seconds         int        `json:"seconds"`
	SQID            *uuid.UUID `json:"sq_id"`
	CorrectOptionID *uuid.UUID `json:"correct_option_id"`
	Reason          string     `json:"reason"`
	Locale          string     `json:"locale"`
	Enabled         *bool      `json:"enabled"`
	Confirm         string     `json:"confirm"`
	TieResolution   *tieBody   `json:"tie_resolution"`
}

// tieBody PC §6.6: {advancing_team_ids: [...]}.
type tieBody struct {
	AdvancingTeamIDs []uuid.UUID `json:"advancing_team_ids"`
}

func (b actionBody) tieIDs() []uuid.UUID {
	if b.TieResolution == nil {
		return nil
	}
	if b.TieResolution.AdvancingTeamIDs == nil {
		return []uuid.UUID{} // nesne verildi ama liste boş: doğrulamada reddedilir
	}
	return b.TieResolution.AdvancingTeamIDs
}

// action POST /host/game/:sid/actions/:action → {applied, state}.
func (h *hostController) action(c *gin.Context) {
	name := c.Param("action")
	known := false
	for _, a := range services.Actions() {
		if a == name {
			known = true
			break
		}
	}
	if !known {
		RespondError(c, http.StatusBadRequest, "unknown_action")
		return
	}
	var body actionBody
	if !bindJSON(c, &body, false) {
		return
	}
	if body.FromVersion == nil {
		invalid(c)
		return
	}
	rid, ok := parseRequestID(c, body.RequestID)
	if !ok {
		return
	}
	sid := sessionID(c)
	res, err := h.d.Game.Act(c.Request.Context(), services.ActionRequest{SessionID: sid, Action: name,
		FromVersion: *body.FromVersion, RequestID: rid, Actor: services.HostActor(middleware.HostFrom(c).SessionID),
		QuestionID: body.QuestionID, Seconds: body.Seconds, SQID: body.SQID, CorrectOptionID: body.CorrectOptionID,
		Reason: body.Reason, Locale: body.Locale, Enabled: body.Enabled, Confirm: body.Confirm, TieResolution: body.tieIDs()})
	if err != nil {
		Fail(c, err)
		return
	}
	state, err := h.st.host(c.Request.Context(), sid)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, dto.ActionResponse{Applied: res.Applied, State: state})
}

// ---- cevaplar

type hostAnswerBody struct {
	SQID      uuid.UUID `json:"sq_id"`
	TeamID    uuid.UUID `json:"team_id"`
	OptionID  uuid.UUID `json:"option_id"`
	RequestID string    `json:"request_id"`
}

func answerStatus(replayed bool) int {
	if replayed {
		return http.StatusOK
	}
	return http.StatusCreated
}

// submitAnswer POST /host/game/:sid/answers.
func (h *hostController) submitAnswer(c *gin.Context) {
	var body hostAnswerBody
	if !bindJSON(c, &body, false) {
		return
	}
	if body.SQID == uuid.Nil || body.TeamID == uuid.Nil || body.OptionID == uuid.Nil {
		invalid(c)
		return
	}
	rid, ok := parseRequestID(c, body.RequestID)
	if !ok {
		return
	}
	res, err := h.d.Game.SubmitHostAnswer(c.Request.Context(), services.HostAnswerRequest{SessionID: sessionID(c),
		SQID: body.SQID, TeamID: body.TeamID, OptionID: body.OptionID, RequestID: rid, HostSessionID: middleware.HostFrom(c).SessionID})
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, answerStatus(res.Replayed), dto.NewHostAnswer(res.Answer))
}

type overrideBody struct {
	SQID      uuid.UUID `json:"sq_id"`
	OptionID  uuid.UUID `json:"option_id"`
	Reason    string    `json:"reason"`
	RequestID string    `json:"request_id"`
}

// overrideAnswer PUT /host/game/:sid/answers/:teamId.
func (h *hostController) overrideAnswer(c *gin.Context) {
	teamID, ok := pathUUID(c, "teamId")
	if !ok {
		return
	}
	var body overrideBody
	if !bindJSON(c, &body, false) {
		return
	}
	if body.SQID == uuid.Nil || body.OptionID == uuid.Nil {
		invalid(c)
		return
	}
	rid, ok := parseRequestID(c, body.RequestID)
	if !ok {
		return
	}
	res, err := h.d.Game.OverrideAnswer(c.Request.Context(), services.OverrideAnswerRequest{SessionID: sessionID(c), TeamID: teamID,
		SQID: body.SQID, OptionID: body.OptionID, Reason: body.Reason, RequestID: rid, HostSessionID: middleware.HostFrom(c).SessionID})
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, dto.NewHostAnswer(res.Answer))
}

type deleteAnswerBody struct {
	SQID   uuid.UUID `json:"sq_id"`
	Reason string    `json:"reason"`
}

// deleteAnswer DELETE /host/game/:sid/answers/:teamId (sq_id gövdede ya da ?sq_id=).
func (h *hostController) deleteAnswer(c *gin.Context) {
	teamID, ok := pathUUID(c, "teamId")
	if !ok {
		return
	}
	var body deleteAnswerBody
	if !bindJSON(c, &body, false) {
		return
	}
	if body.SQID == uuid.Nil {
		if q, err := uuid.Parse(c.Query("sq_id")); err == nil {
			body.SQID = q
		}
	}
	if body.SQID == uuid.Nil {
		invalid(c)
		return
	}
	err := h.d.Game.DeleteAnswer(c.Request.Context(), services.DeleteAnswerRequest{SessionID: sessionID(c), TeamID: teamID,
		SQID: body.SQID, Reason: body.Reason, HostSessionID: middleware.HostFrom(c).SessionID})
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

// ---- puan

type adjustBody struct {
	TeamID    uuid.UUID  `json:"team_id"`
	Delta     int        `json:"delta"`
	Reason    string     `json:"reason"`
	SQID      *uuid.UUID `json:"sq_id"`
	RequestID string     `json:"request_id"`
}

// scoreAdjust POST /host/game/:sid/score-adjustments.
func (h *hostController) scoreAdjust(c *gin.Context) {
	var body adjustBody
	if !bindJSON(c, &body, false) {
		return
	}
	if body.TeamID == uuid.Nil {
		invalid(c)
		return
	}
	rid, ok := parseRequestID(c, body.RequestID)
	if !ok {
		return
	}
	res, err := h.d.Game.ManualAdjust(c.Request.Context(), services.ManualAdjustRequest{SessionID: sessionID(c), TeamID: body.TeamID,
		Delta: body.Delta, Reason: body.Reason, SQID: body.SQID, RequestID: rid, Actor: services.HostActor(middleware.HostFrom(c).SessionID)})
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, answerStatus(res.Replayed), dto.NewScoreEvent(res.Event))
}

type reverseBody struct {
	Reason    string `json:"reason"`
	RequestID string `json:"request_id"`
}

// reverse POST /host/game/:sid/score-events/:eventId/reverse.
func (h *hostController) reverse(c *gin.Context) {
	eventID, ok := pathUUID(c, "eventId")
	if !ok {
		return
	}
	var body reverseBody
	if !bindJSON(c, &body, false) {
		return
	}
	rid, ok := parseRequestID(c, body.RequestID)
	if !ok {
		return
	}
	res, err := h.d.Game.Reverse(c.Request.Context(), services.ReverseRequest{SessionID: sessionID(c), EventID: eventID,
		Reason: body.Reason, RequestID: rid, Actor: services.HostActor(middleware.HostFrom(c).SessionID)})
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, answerStatus(res.Replayed), dto.NewScoreEvent(res.Event))
}

// scoreEvents GET /host/game/:sid/score-events.
func (h *hostController) scoreEvents(c *gin.Context) {
	events, err := h.d.Game.ListScoreEvents(c.Request.Context(), sessionID(c))
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]dto.ScoreEvent, 0, len(events))
	for _, e := range events {
		out = append(out, dto.NewScoreEvent(e))
	}
	Respond(c, http.StatusOK, out)
}

// ---- grup kodu, cihazlar, display anahtarları

// rotateCode POST /host/teams/:id/rotate-code → {join_code}; cihazlar iptal edilir.
func (h *hostController) rotateCode(c *gin.Context) {
	teamID, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	code, err := h.d.Access.RotateCode(c.Request.Context(), middleware.HostFrom(c).CompetitionID, teamID)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{"join_code": code})
}

type deviceDTO struct {
	ID         uuid.UUID `json:"id"`
	Label      *string   `json:"label"`
	LastSeenAt time.Time `json:"last_seen_at"`
}

// deviceScope cihaz uçlarının yarışma kapsamını döner: host için kendi yarışması, admin için grubun
// yarışması (grup yoksa 404).
func (h *hostController) deviceScope(c *gin.Context, teamID uuid.UUID) (uuid.UUID, bool) {
	if p := middleware.HostFrom(c); p != nil {
		return p.CompetitionID, true
	}
	comp, err := h.d.Access.TeamCompetitionID(c.Request.Context(), teamID)
	if err != nil {
		Fail(c, err)
		return uuid.Nil, false
	}
	return comp, true
}

// listDevices GET /teams/:id/devices.
func (h *hostController) listDevices(c *gin.Context) {
	teamID, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	comp, ok := h.deviceScope(c, teamID)
	if !ok {
		return
	}
	ds, err := h.d.Access.ListDevices(c.Request.Context(), comp, teamID)
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]deviceDTO, 0, len(ds))
	for _, d := range ds {
		out = append(out, deviceDTO{ID: d.ID, Label: d.Label, LastSeenAt: d.LastSeenAt})
	}
	Respond(c, http.StatusOK, out)
}

// revokeDevice DELETE /teams/:id/devices/:deviceId.
func (h *hostController) revokeDevice(c *gin.Context) {
	teamID, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	deviceID, ok := pathUUID(c, "deviceId")
	if !ok {
		return
	}
	comp, ok := h.deviceScope(c, teamID)
	if !ok {
		return
	}
	if err := h.d.Access.RevokeDevice(c.Request.Context(), comp, teamID, deviceID); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

type displayKeyBody struct {
	Label string `json:"label"`
}

type displayKeyResponse struct {
	ID         uuid.UUID `json:"id"`
	Key        string    `json:"key"`
	DisplayURL string    `json:"display_url"`
}

// createDisplayKey POST /host/display-keys → 201 {id, key, display_url}; ham anahtar yalnızca burada döner.
func (h *hostController) createDisplayKey(c *gin.Context) {
	var body displayKeyBody
	if !bindJSON(c, &body, true) {
		return
	}
	if len(body.Label) > 200 {
		invalid(c)
		return
	}
	p := middleware.HostFrom(c)
	hid := p.SessionID
	res, err := h.d.Access.CreateDisplayKey(c.Request.Context(), p.CompetitionID, body.Label, models.ActorHost, &hid)
	if err != nil {
		Fail(c, err)
		return
	}
	scheme := "https"
	if strings.EqualFold(c.GetHeader("X-Forwarded-Proto"), "http") {
		scheme = "http"
	}
	Respond(c, http.StatusCreated, displayKeyResponse{ID: res.ID, Key: res.Key,
		DisplayURL: fmt.Sprintf("%s://%s/display#k=%s", scheme, c.Request.Host, res.Key)})
}

type displayKeyDTO struct {
	ID         uuid.UUID  `json:"id"`
	Label      *string    `json:"label"`
	CreatedAt  time.Time  `json:"created_at"`
	LastSeenAt *time.Time `json:"last_seen_at"`
}

// listDisplayKeys GET /host/display-keys.
func (h *hostController) listDisplayKeys(c *gin.Context) {
	ks, err := h.d.Access.ListDisplayKeys(c.Request.Context(), middleware.HostFrom(c).CompetitionID)
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]displayKeyDTO, 0, len(ks))
	for _, k := range ks {
		out = append(out, displayKeyDTO{ID: k.ID, Label: k.Label, CreatedAt: k.CreatedAt, LastSeenAt: k.LastSeenAt})
	}
	Respond(c, http.StatusOK, out)
}

// revokeDisplayKey DELETE /host/display-keys/:keyId.
func (h *hostController) revokeDisplayKey(c *gin.Context) {
	keyID, ok := pathUUID(c, "keyId")
	if !ok {
		return
	}
	if err := h.d.Access.RevokeDisplayKey(c.Request.Context(), middleware.HostFrom(c).CompetitionID, keyID); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

// publicInfo GET /host/competitions/:id/public → {title, host_pin_set, theme} (PIN ekranı; tema sesleri hariç).
func (h *hostController) publicInfo(c *gin.Context) {
	id, err := uuid.Parse(c.Param("id"))
	if err != nil {
		Fail(c, services.ErrNotFound)
		return
	}
	info, err := h.d.Access.HostPublic(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	ctx := c.Request.Context()
	dir, err := h.d.Game.Directory(ctx, id, uuid.Nil)
	if err != nil {
		Fail(c, err)
		return
	}
	media, err := h.d.Game.MediaURLs(ctx, dir.MediaIDs(false))
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{"title": dto.ResolveText(info.Title, info.DefaultLocale, info.DefaultLocale),
		"host_pin_set": info.HostPINSet, "theme": dto.NewTheme(dir, media)})
}
