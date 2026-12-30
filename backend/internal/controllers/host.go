package controllers

import (
	"net/http"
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

	// Telefon eşleştirme: bileti host token'ına çevirir (IP başına 10/dk, PC §9.5).
	reg.add(g, http.MethodPost, "/pair", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("pair"), 10.0/60.0, 10), h.pair)

	auth := g.Group("", middleware.NoStore(), middleware.RequireHost(d.Access))
	act := middleware.RateLimit(d.Limiter, middleware.ByPrincipal("hostact"), 20, 20)
	state := middleware.RateLimit(d.Limiter, middleware.ByPrincipal("state"), 20, 20)
	tickets := middleware.RateLimit(d.Limiter, middleware.ByPrincipal("ticket"), 10.0/60.0, 10)

	reg.add(auth, http.MethodGet, "/sessions", AuthHost, state, h.listSessions)
	reg.add(auth, http.MethodDelete, "/sessions/current", AuthHost, h.logout)
	reg.add(auth, http.MethodDelete, "/sessions/:hsId", AuthHost, act, h.revokeSession)
	reg.add(auth, http.MethodPost, "/pairing-tickets", AuthHost, tickets, h.pairingTicket)
	reg.add(auth, http.MethodPost, "/display-tickets", AuthHost, tickets, h.displayTicket)
	reg.add(auth, http.MethodGet, "/display-sessions", AuthHost, state, h.listDisplays)
	reg.add(auth, http.MethodDelete, "/display-sessions/:id", AuthHost, act, h.revokeDisplay)

	if d.Accounts != nil {
		reg.add(auth, http.MethodPost, "/feedback", AuthHost, feedbackLimit(d), h.sendFeedback)
	}

	reg.add(auth, http.MethodGet, "/game", AuthHost, state, h.game)
	reg.add(auth, http.MethodGet, "/game/state", AuthHost, state, h.state)
	reg.add(auth, http.MethodPost, "/game/sessions", AuthHost, act, h.createSession)

	reg.add(auth, http.MethodPut, "/game/join", AuthHost, act, h.setJoin)
	reg.add(auth, http.MethodPost, "/game/rejoins/:id", AuthHost, act, h.decideRejoin)
	reg.add(auth, http.MethodPost, "/game/finish", AuthHost, act, h.finishGame)
	reg.add(auth, http.MethodPost, "/game/teams", AuthHost, act, h.addTeam)
	reg.add(auth, http.MethodPost, "/game/teams/remove", AuthHost, act, h.removeTeams)
	reg.add(auth, http.MethodDelete, "/game/teams/:teamId", AuthHost, act, h.removeTeam)
	reg.add(auth, http.MethodGet, "/game/teams/:teamId/devices", AuthHost, state, h.listDevices)
	reg.add(auth, http.MethodDelete, "/game/teams/:teamId/devices/:deviceId", AuthHost, act, h.revokeDevice)
	reg.add(auth, http.MethodGet, "/game/stages/:stageId/teams", AuthHost, state, h.listStageTeams)
	reg.add(auth, http.MethodPut, "/game/stages/:stageId/teams", AuthHost, act, h.setStageTeams)
	reg.add(auth, http.MethodPost, "/game/stages/:stageId/teams/:teamId/withdraw", AuthHost, act, h.withdraw)

	game := auth.Group("/game/:sid", h.scope)
	reg.add(game, http.MethodPost, "/actions/:action", AuthHost, act, h.action)
	reg.add(game, http.MethodPost, "/answers", AuthHost, act, h.submitAnswer)
	reg.add(game, http.MethodPut, "/answers/:teamId", AuthHost, act, h.overrideAnswer)
	reg.add(game, http.MethodDelete, "/answers/:teamId", AuthHost, act, h.deleteAnswer)
	reg.add(game, http.MethodPost, "/votes", AuthHost, act, h.submitVote)
	reg.add(game, http.MethodPost, "/score-adjustments", AuthHost, act, h.scoreAdjust)
	reg.add(game, http.MethodPost, "/score-events/:eventId/reverse", AuthHost, act, h.reverse)
	reg.add(game, http.MethodGet, "/score-events", AuthHost, state, h.scoreEvents)
}

// scope :sid oturumunun host token'ının oyununa ait olduğunu doğrular; değilse 404 (varlık sızdırılmaz).
func (h *hostController) scope(c *gin.Context) {
	sid, err := uuid.Parse(c.Param("sid"))
	if err != nil {
		c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"success": false, "error": "not_found"})
		return
	}
	gameID, err := h.d.Game.SessionGameID(c.Request.Context(), sid)
	if err != nil {
		if services.Code(err) == "not_found" {
			c.AbortWithStatusJSON(http.StatusNotFound, gin.H{"success": false, "error": "not_found"})
			return
		}
		Fail(c, err)
		c.Abort()
		return
	}
	if gameID != middleware.HostFrom(c).GameID {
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

// ---- host oturumları, eşleştirme ve display biletleri (PC §8.8)

type pairBody struct {
	Ticket string `json:"ticket"`
	Label  string `json:"label"`
}

// pair POST /host/pair → {host_token, expires_at, game_id}. Bilet hiçbir yerde loglanmaz.
func (h *hostController) pair(c *gin.Context) {
	var body pairBody
	if !bindJSON(c, &body, false) {
		return
	}
	if len(body.Ticket) > 128 || len(body.Label) > 200 {
		invalid(c)
		return
	}
	res, err := h.d.Access.PairHost(c.Request.Context(), body.Ticket, body.Label, clientOf(c))
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, gin.H{"host_token": res.Token, "expires_at": res.ExpiresAt, "game_id": res.GameID})
}

// logout DELETE /host/sessions/current.
func (h *hostController) logout(c *gin.Context) {
	if err := h.d.Access.RevokeHostSession(c.Request.Context(), middleware.HostFrom(c)); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

type hostDeviceDTO struct {
	ID         uuid.UUID `json:"id"`
	Label      string    `json:"label"`
	Origin     string    `json:"origin"`
	Connected  bool      `json:"connected"`
	IsSelf     bool      `json:"is_self"`
	LastSeenAt time.Time `json:"last_seen_at"`
}

// listSessions GET /host/sessions: oyunun geçerli host cihazları.
func (h *hostController) listSessions(c *gin.Context) {
	p := middleware.HostFrom(c)
	hs, err := h.d.Access.ListHostSessions(c.Request.Context(), p.GameID)
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]hostDeviceDTO, 0, len(hs))
	for _, s := range hs {
		out = append(out, hostDeviceDTO{ID: s.ID, Label: deref(s.Label), Origin: s.Origin,
			Connected: h.d.Presence.HostSessionConnected(s.ID), IsSelf: s.ID == p.SessionID, LastSeenAt: s.LastSeenAt})
	}
	Respond(c, http.StatusOK, out)
}

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// revokeSession DELETE /host/sessions/:hsId: aynı oyunun başka bir host cihazını çıkarır.
func (h *hostController) revokeSession(c *gin.Context) {
	id, ok := pathUUID(c, "hsId")
	if !ok {
		return
	}
	p := middleware.HostFrom(c)
	if err := h.d.Access.RevokeGameHostSession(c.Request.Context(), p.GameID, id, p.SessionID); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

// pairingTicket POST /host/pairing-tickets → {ticket, pair_url, expires_at}.
func (h *hostController) pairingTicket(c *gin.Context) {
	if !bindJSON(c, &struct{}{}, true) {
		return
	}
	res, err := h.d.Access.CreateTicket(c.Request.Context(), middleware.HostFrom(c), models.TicketHostPair, "")
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, gin.H{"ticket": res.Ticket, "expires_at": res.ExpiresAt,
		"pair_url": publicOrigin(c, h.d) + "/host/pair#t=" + res.Ticket})
}

// displayTicket POST /host/display-tickets {label?} → {ticket, display_url, expires_at}.
func (h *hostController) displayTicket(c *gin.Context) {
	var body labelBody
	if !bindJSON(c, &body, true) {
		return
	}
	if len(body.Label) > 200 {
		invalid(c)
		return
	}
	res, err := h.d.Access.CreateTicket(c.Request.Context(), middleware.HostFrom(c), models.TicketDisplay, body.Label)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, gin.H{"ticket": res.Ticket, "expires_at": res.ExpiresAt,
		"display_url": publicOrigin(c, h.d) + "/display#t=" + res.Ticket})
}

type displaySessionDTO struct {
	ID         uuid.UUID  `json:"id"`
	Label      *string    `json:"label"`
	Connected  bool       `json:"connected"`
	LastSeenAt *time.Time `json:"last_seen_at"`
}

// listDisplays GET /host/display-sessions.
func (h *hostController) listDisplays(c *gin.Context) {
	ds, err := h.d.Access.ListDisplaySessions(c.Request.Context(), middleware.HostFrom(c).GameID)
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]displaySessionDTO, 0, len(ds))
	for _, d := range ds {
		out = append(out, displaySessionDTO{ID: d.ID, Label: d.Label, Connected: h.d.Presence.DisplaySessionConnected(d.ID),
			LastSeenAt: d.LastSeenAt})
	}
	Respond(c, http.StatusOK, out)
}

// revokeDisplay DELETE /host/display-sessions/:id.
func (h *hostController) revokeDisplay(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	if err := h.d.Access.RevokeDisplaySession(c.Request.Context(), middleware.HostFrom(c).GameID, id); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

// ---- durum

// state GET /host/game/state: açık ya da (oyun bittiyse) son oturum; ikisi de yoksa session null (oyun ve cihaz bilgisi yine döner).
func (h *hostController) state(c *gin.Context) {
	p := middleware.HostFrom(c)
	s, err := h.d.Game.OpenSession(c.Request.Context(), p.GameID)
	if err != nil {
		Fail(c, err)
		return
	}
	if s == nil {
		// Oyun bittiyse host özeti yönetebilsin diye son etabın oturumu döner.
		if s, err = h.d.Game.FinalSession(c.Request.Context(), p.GameID); err != nil {
			Fail(c, err)
			return
		}
	}
	sid := uuid.Nil
	if s != nil {
		sid = s.ID
	}
	state, err := h.st.host(c.Request.Context(), p, sid, publicOrigin(c, h.d))
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, state)
}

// game GET /host/game → {game, stages, teams, open_session_id} (PC §8.9).
func (h *hostController) game(c *gin.Context) {
	ctx := c.Request.Context()
	o, err := h.d.Game.GameOverview(ctx, middleware.HostFrom(c).GameID)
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
	loc := o.Game.DefaultLocale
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
	g := gin.H{"id": o.Game.ID, "title": dto.ResolveText(o.Game.Title, loc, loc), "join_mode": o.Game.JoinMode,
		"status": o.Game.Status, "default_locale": loc, "content_locales": o.Game.ContentLocales, "answer_mode": o.Game.AnswerMode}
	if o.Game.PIN != nil {
		g["pin"] = *o.Game.PIN
		g["join_url"] = dto.JoinURL(publicOrigin(c, h.d), *o.Game.PIN)
	}
	Respond(c, http.StatusOK, gin.H{"game": g, "stages": stages, "teams": teams, "open_session_id": o.OpenSessionID})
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
	s, replayed, err := h.d.Game.CreateSession(c.Request.Context(), services.CreateSessionRequest{GameID: p.GameID,
		StageID: body.StageID, RequestID: rid, HostSessionID: &hid})
	if err != nil {
		Fail(c, err)
		return
	}
	state, err := h.st.host(c.Request.Context(), p, s.ID, publicOrigin(c, h.d))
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
	SlideID         *uuid.UUID `json:"slide_id"`
	Seconds         int        `json:"seconds"`
	SQID            *uuid.UUID `json:"sq_id"`
	CorrectOptionID *uuid.UUID `json:"correct_option_id"`
	Reason          string     `json:"reason"`
	Locale          string     `json:"locale"`
	Enabled         *bool      `json:"enabled"`
	Playing         *bool      `json:"playing"`
	Track           *int16     `json:"track"`
	Zoom            string     `json:"zoom"`
	View            string     `json:"view"`
	Mode            string     `json:"mode"`
	EntryID         *uuid.UUID `json:"entry_id"`
	Confirm         string     `json:"confirm"`
	Discard         bool       `json:"discard"`
	Finalize        bool       `json:"finalize"`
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
		QuestionID: body.QuestionID, SlideID: body.SlideID, Seconds: body.Seconds, SQID: body.SQID, CorrectOptionID: body.CorrectOptionID,
		Reason: body.Reason, Locale: body.Locale, Enabled: body.Enabled, Playing: body.Playing, Track: body.Track, Zoom: body.Zoom, View: body.View, Mode: body.Mode, EntryID: body.EntryID, Confirm: body.Confirm, Discard: body.Discard, Finalize: body.Finalize, TieResolution: body.tieIDs()})
	if err != nil {
		Fail(c, err)
		return
	}
	state, err := h.st.host(c.Request.Context(), middleware.HostFrom(c), sid, publicOrigin(c, h.d))
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, dto.NewActionResponse(res.Applied, state))
}

// ---- cevaplar

type hostAnswerBody struct {
	SQID      uuid.UUID `json:"sq_id"`
	TeamID    uuid.UUID `json:"team_id"`
	OptionID  uuid.UUID `json:"option_id"`
	Value     *float64  `json:"value"`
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
	if body.SQID == uuid.Nil || body.TeamID == uuid.Nil || (body.OptionID == uuid.Nil) == (body.Value == nil) {
		invalid(c)
		return
	}
	rid, ok := parseRequestID(c, body.RequestID)
	if !ok {
		return
	}
	res, err := h.d.Game.SubmitHostAnswer(c.Request.Context(), services.HostAnswerRequest{SessionID: sessionID(c),
		SQID: body.SQID, TeamID: body.TeamID, OptionID: body.OptionID, Value: body.Value, RequestID: rid, HostSessionID: middleware.HostFrom(c).SessionID})
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, answerStatus(res.Replayed), dto.NewHostAnswer(res.Answer))
}

type hostVoteBody struct {
	MatchID   uuid.UUID `json:"match_id"`
	TeamID    uuid.UUID `json:"team_id"`
	EntryID   uuid.UUID `json:"entry_id"`
	RequestID string    `json:"request_id"`
}

// submitVote POST /host/game/:sid/votes: host'un bir grup adına oyu.
func (h *hostController) submitVote(c *gin.Context) {
	var body hostVoteBody
	if !bindJSON(c, &body, false) {
		return
	}
	if body.MatchID == uuid.Nil || body.TeamID == uuid.Nil || body.EntryID == uuid.Nil {
		invalid(c)
		return
	}
	rid, ok := parseRequestID(c, body.RequestID)
	if !ok {
		return
	}
	res, err := h.d.Game.SubmitVote(c.Request.Context(), services.VoteRequest{SessionID: sessionID(c), TeamID: body.TeamID,
		MatchID: body.MatchID, EntryID: body.EntryID, RequestID: rid, Source: models.SourceHost})
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, answerStatus(res.Replayed), dto.HostVote{TeamID: res.Vote.TeamID, EntryID: res.Vote.EntryID, Source: res.Vote.Source, AcceptedAt: res.Vote.AcceptedAt})
}

type overrideBody struct {
	SQID      uuid.UUID `json:"sq_id"`
	OptionID  uuid.UUID `json:"option_id"`
	Value     *float64  `json:"value"`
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
	if body.SQID == uuid.Nil || (body.OptionID == uuid.Nil) == (body.Value == nil) {
		invalid(c)
		return
	}
	rid, ok := parseRequestID(c, body.RequestID)
	if !ok {
		return
	}
	res, err := h.d.Game.OverrideAnswer(c.Request.Context(), services.OverrideAnswerRequest{SessionID: sessionID(c), TeamID: teamID,
		SQID: body.SQID, OptionID: body.OptionID, Value: body.Value, Reason: body.Reason, RequestID: rid, HostSessionID: middleware.HostFrom(c).SessionID})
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

// ---- oyun grupları ve etap grupları (PC §8.4)

// addTeam POST /host/game/teams {competition_team_id} → game_team, 201.
func (h *hostController) addTeam(c *gin.Context) {
	var body struct {
		CompetitionTeamID uuid.UUID `json:"competition_team_id"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if body.CompetitionTeamID == uuid.Nil {
		invalid(c)
		return
	}
	t, err := h.d.Studio.AddGameTeam(c.Request.Context(), middleware.HostFrom(c).GameID, body.CompetitionTeamID)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, toGameTeamDTO(*t))
}

// removeTeam DELETE /host/game/teams/:teamId {reason?} → {deleted}.
func (h *hostController) removeTeam(c *gin.Context) {
	teamID, ok := pathUUID(c, "teamId")
	if !ok {
		return
	}
	var body struct {
		Reason string `json:"reason"`
	}
	if !bindJSON(c, &body, true) {
		return
	}
	deleted, err := h.d.Studio.RemoveGameTeam(c.Request.Context(), middleware.HostFrom(c).GameID, teamID, body.Reason)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{"deleted": deleted})
}

// removeTeams POST /host/game/teams/remove {team_ids}: açık girişte toplu çıkarma.
func (h *hostController) removeTeams(c *gin.Context) {
	var body struct {
		TeamIDs []uuid.UUID `json:"team_ids"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	n, err := h.d.Studio.RemoveGameTeams(c.Request.Context(), middleware.HostFrom(c).GameID, body.TeamIDs)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{"removed": n})
}

// setJoin PUT /host/game/join {closed}: açık girişte yeni grup katılımını kapatır ya da açar.
func (h *hostController) setJoin(c *gin.Context) {
	var body struct {
		Closed *bool `json:"closed"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if body.Closed == nil {
		invalid(c)
		return
	}
	if err := h.d.Access.SetJoinClosed(c.Request.Context(), middleware.HostFrom(c).GameID, *body.Closed); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{"closed": *body.Closed})
}

// finishGame POST /host/game/finish {results}: oyunu bitirir; results doğruysa ekranda son sıralama kalır.
func (h *hostController) finishGame(c *gin.Context) {
	var body struct {
		Results *bool `json:"results"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if body.Results == nil {
		invalid(c)
		return
	}
	p := middleware.HostFrom(c)
	if err := h.d.Studio.EndGame(c.Request.Context(), p.GameID, services.HostActor(p.SessionID), *body.Results); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

// decideRejoin POST /host/game/rejoins/:id {approve}: başka telefondan dönüş isteğini onaylar ya da reddeder.
func (h *hostController) decideRejoin(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body struct {
		Approve *bool `json:"approve"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if body.Approve == nil {
		invalid(c)
		return
	}
	if err := h.d.Access.DecideRejoin(middleware.HostFrom(c).GameID, id, *body.Approve); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{"approved": *body.Approve})
}

type deviceDTO struct {
	ID         uuid.UUID `json:"id"`
	Label      *string   `json:"label"`
	LastSeenAt time.Time `json:"last_seen_at"`
}

// listDevices GET /host/game/teams/:teamId/devices.
func (h *hostController) listDevices(c *gin.Context) {
	teamID, ok := pathUUID(c, "teamId")
	if !ok {
		return
	}
	ds, err := h.d.Access.ListDevices(c.Request.Context(), middleware.HostFrom(c).GameID, teamID)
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

// revokeDevice DELETE /host/game/teams/:teamId/devices/:deviceId.
func (h *hostController) revokeDevice(c *gin.Context) {
	teamID, ok := pathUUID(c, "teamId")
	if !ok {
		return
	}
	deviceID, ok := pathUUID(c, "deviceId")
	if !ok {
		return
	}
	if err := h.d.Access.RevokeDevice(c.Request.Context(), middleware.HostFrom(c).GameID, teamID, deviceID); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

// listStageTeams GET /host/game/stages/:stageId/teams.
func (h *hostController) listStageTeams(c *gin.Context) {
	stageID, ok := pathUUID(c, "stageId")
	if !ok {
		return
	}
	vs, err := h.d.Studio.ListStageTeams(c.Request.Context(), middleware.HostFrom(c).GameID, stageID)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toStageTeamDTOs(vs))
}

// setStageTeams PUT /host/game/stages/:stageId/teams {team_ids}.
func (h *hostController) setStageTeams(c *gin.Context) {
	stageID, ok := pathUUID(c, "stageId")
	if !ok {
		return
	}
	var body struct {
		TeamIDs []uuid.UUID `json:"team_ids"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	vs, err := h.d.Studio.SetStageTeams(c.Request.Context(), middleware.HostFrom(c).GameID, stageID, body.TeamIDs)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toStageTeamDTOs(vs))
}

// withdraw POST /host/game/stages/:stageId/teams/:teamId/withdraw {reason}.
func (h *hostController) withdraw(c *gin.Context) {
	stageID, ok := pathUUID(c, "stageId")
	if !ok {
		return
	}
	teamID, ok := pathUUID(c, "teamId")
	if !ok {
		return
	}
	var body struct {
		Reason string `json:"reason"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	row, err := h.d.Studio.WithdrawTeam(c.Request.Context(), middleware.HostFrom(c).GameID, stageID, teamID, body.Reason)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toWithdrawnDTO(*row))
}
