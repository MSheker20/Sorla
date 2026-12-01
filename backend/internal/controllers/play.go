package controllers

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/dto"
	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Kod girişi hız sınırı sabitleri (PC §9.4).
const (
	joinFailWindow    = 10 * time.Minute
	joinFailMax       = 20
	joinBlockDuration = 30 * time.Minute
	joinGlobalWindow  = time.Minute
	joinGlobalWarnAt  = 500
)

type playController struct {
	d  Deps
	st *stateBuilder
}

func registerPlay(api *gin.RouterGroup, reg *registrar, d Deps, st *stateBuilder) {
	p := &playController{d: d, st: st}
	g := api.Group("/play")
	// IP başına dakikada 60 istek; başarısız deneme engeli handler'da (p.join).
	reg.add(g, http.MethodPost, "/join", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("join"), 1, 60), p.join)

	auth := g.Group("", middleware.NoStore(), middleware.RequirePlayer(d.Access))
	reg.add(auth, http.MethodGet, "/state", AuthPlayer,
		middleware.RateLimit(d.Limiter, middleware.ByPrincipal("state"), 20, 20), p.state)
	reg.add(auth, http.MethodPost, "/answers", AuthPlayer,
		middleware.RateLimit(d.Limiter, middleware.ByPrincipal("ans-s"), 5, 5),
		middleware.RateLimit(d.Limiter, middleware.ByPrincipal("ans-m"), 1, 60), p.answer)
	reg.add(auth, http.MethodDelete, "/session", AuthPlayer, p.leave)
}

type joinBody struct {
	Code  string `json:"code"`
	Label string `json:"label"`
}

type joinTeam struct {
	ID      uuid.UUID `json:"id"`
	Name    dto.Text  `json:"name"`
	Color   string    `json:"color"`
	Shape   string    `json:"shape"`
	Fill    string    `json:"fill"`
	LogoURL string    `json:"logo_url,omitempty"`
}

type joinCompetition struct {
	ID    uuid.UUID `json:"id"`
	Title dto.Text  `json:"title"`
}

type joinResponse struct {
	PlayerToken string          `json:"player_token"`
	Team        joinTeam        `json:"team"`
	Competition joinCompetition `json:"competition"`
}

// join POST /play/join: biçimsiz, bilinmeyen ve döndürülmüş kodlar aynı 404 invalid_code yanıtını verir.
func (p *playController) join(c *gin.Context) {
	failKey := "joinfail:ip:" + middleware.ClientKey(c)
	if wait, blocked := p.d.Limiter.Blocked(failKey); blocked {
		middleware.RespondRateLimited(c, wait)
		return
	}
	var body joinBody
	if !bindJSON(c, &body, false) {
		return
	}
	if len(body.Code) > 32 || len(body.Label) > 200 {
		invalid(c)
		return
	}
	res, err := p.d.Access.Join(c.Request.Context(), body.Code, body.Label)
	if err != nil {
		if services.Code(err) == services.ErrInvalidCode.Code {
			if p.d.Limiter.Failure(failKey, joinFailWindow, joinFailMax, joinBlockDuration) {
				slog.WarnContext(c.Request.Context(), "join code attempts blocked", "ip", c.ClientIP())
			}
			if p.d.Limiter.Failure("joinfail:global", joinGlobalWindow, joinGlobalWarnAt, 0) {
				slog.WarnContext(c.Request.Context(), "join code failures above threshold", "per_minute", joinGlobalWarnAt)
			}
		}
		Fail(c, err)
		return
	}
	media, err := p.st.media(c.Request.Context(), logoIDs(res.Team))
	if err != nil {
		Fail(c, err)
		return
	}
	var logo string
	if res.Team.LogoAssetID != nil {
		logo = media[*res.Team.LogoAssetID]
	}
	Respond(c, http.StatusCreated, joinResponse{
		PlayerToken: res.Token,
		Team: joinTeam{ID: res.Team.ID, Name: dto.ResolveText(res.Team.Name, res.DefaultLocale, res.DefaultLocale),
			Color: res.Team.Color, Shape: res.Team.Shape, Fill: res.Team.Fill, LogoURL: logo},
		Competition: joinCompetition{ID: res.CompetitionID, Title: dto.ResolveText(res.CompetitionTitle, res.DefaultLocale, res.DefaultLocale)},
	})
}

func logoIDs(t models.Team) []uuid.UUID {
	if t.LogoAssetID == nil {
		return nil
	}
	return []uuid.UUID{*t.LogoAssetID}
}

// state GET /play/state?lang=tr|en.
func (p *playController) state(c *gin.Context) {
	lang := c.Query("lang")
	if lang != "" && !models.IsSupportedLocale(lang) {
		RespondError(c, http.StatusBadRequest, "unsupported_locale")
		return
	}
	state, err := p.st.play(c.Request.Context(), middleware.PlayerFrom(c), lang)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, state)
}

type answerBody struct {
	SQID      uuid.UUID `json:"sq_id"`
	OptionID  uuid.UUID `json:"option_id"`
	RequestID string    `json:"request_id"`
}

// answer POST /play/answers: grup kimlikten türetilir; gövdede team_id yoktur (bilinmeyen alan reddedilir).
func (p *playController) answer(c *gin.Context) {
	var body answerBody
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
	pr := middleware.PlayerFrom(c)
	s, err := p.d.Game.OpenSession(c.Request.Context(), pr.CompetitionID)
	if err != nil {
		Fail(c, err)
		return
	}
	if s == nil {
		RespondError(c, http.StatusConflict, "question_not_current")
		return
	}
	res, err := p.d.Game.SubmitPlayerAnswer(c.Request.Context(), services.PlayerAnswerRequest{SessionID: s.ID,
		TeamID: pr.TeamID, DeviceID: pr.DeviceID, SQID: body.SQID, OptionID: body.OptionID, RequestID: rid})
	if err != nil {
		Fail(c, err)
		return
	}
	status := http.StatusCreated
	if res.Replayed {
		status = http.StatusOK
	}
	Respond(c, status, dto.PlayAnswerResponse{OptionID: res.Answer.OptionID, AcceptedAt: res.Answer.AcceptedAt})
}

// leave DELETE /play/session: cihazı iptal eder.
func (p *playController) leave(c *gin.Context) {
	if err := p.d.Access.RevokePlayerDevice(c.Request.Context(), middleware.PlayerFrom(c)); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}
