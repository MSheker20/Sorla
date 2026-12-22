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

// Kod ve PIN girişi hız sınırı sabitleri (PC §9.4). Kod ve PIN ayrı başarısızlık sayacı kullanır;
// /play/pin ve PIN'li /play/join PIN sayacını paylaşır.
const (
	joinFailWindow    = 10 * time.Minute
	joinFailMax       = 20
	joinBlockDuration = 30 * time.Minute
	joinGlobalWindow  = time.Minute
	joinGlobalWarnAt  = 500

	pinFailWindow    = 10 * time.Minute
	pinFailMax       = 50
	pinBlockDuration = 10 * time.Minute
	pinGlobalWindow  = time.Minute
	pinGlobalWarnAt  = 301 // PC: dakikada 300 hatanın "üstü"; limiter `>=` ile sayar

	// IP başına /play/pin ve /play/join kovaları (ayrı): 300 isteklik ani katılım, sonra saniyede 5.
	joinRate  = 5
	joinBurst = 300
)

type playController struct {
	d  Deps
	st *stateBuilder
}

func registerPlay(api *gin.RouterGroup, reg *registrar, d Deps, st *stateBuilder) {
	p := &playController{d: d, st: st}
	g := api.Group("/play")
	// Okul ağında tüm telefonlar tek dış IP'den gelir: 100 grupluk açık oyunda her cihaz bir PIN ve bir
	// katılım isteği atar. Bu kovalar yalnız sel korumasıdır; PIN/kod tahminini başarısızlık engeli
	// (handler'da, failGuard) sınırlar.
	reg.add(g, http.MethodPost, "/pin", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("pin"), joinRate, joinBurst), p.pin)
	reg.add(g, http.MethodPost, "/join", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("join"), joinRate, joinBurst), p.join)

	auth := g.Group("", middleware.NoStore(), middleware.RequirePlayer(d.Access))
	reg.add(auth, http.MethodGet, "/state", AuthPlayer,
		middleware.RateLimit(d.Limiter, middleware.ByPrincipal("state"), 20, 20), p.state)
	perSecond := middleware.RateLimit(d.Limiter, middleware.ByPrincipal("ans-s"), 5, 5)
	perMinute := middleware.RateLimit(d.Limiter, middleware.ByPrincipal("ans-m"), 1, 60)
	reg.add(auth, http.MethodPost, "/answers", AuthPlayer, perSecond, perMinute, p.answer)
	reg.add(auth, http.MethodPost, "/vote", AuthPlayer, perSecond, perMinute, p.vote)
	reg.add(auth, http.MethodDelete, "/session", AuthPlayer, p.leave)
}

// failGuard bir giriş türünün (kod ya da PIN) başarısızlık sayacıdır.
type failGuard struct {
	prefix   string
	window   time.Duration
	max      int
	block    time.Duration
	globalAt int
	gWindow  time.Duration
	code     string // sayılan hata kodu
}

var (
	codeGuard = failGuard{prefix: "joinfail", window: joinFailWindow, max: joinFailMax, block: joinBlockDuration,
		globalAt: joinGlobalWarnAt, gWindow: joinGlobalWindow, code: "invalid_code"}
	pinGuard = failGuard{prefix: "pinfail", window: pinFailWindow, max: pinFailMax, block: pinBlockDuration,
		globalAt: pinGlobalWarnAt, gWindow: pinGlobalWindow, code: "invalid_pin"}
)

// blocked IP engelliyse 429 yazar ve true döner.
func (p *playController) blocked(c *gin.Context, g failGuard) bool {
	if wait, blocked := p.d.Limiter.Blocked(g.prefix + ":ip:" + middleware.ClientKey(c)); blocked {
		middleware.RespondRateLimited(c, wait)
		return true
	}
	return false
}

// count hatayı g'nin koduysa sayar; eşikler loga yalnızca sayı olarak yazılır.
func (p *playController) count(c *gin.Context, g failGuard, err error) {
	if services.Code(err) != g.code {
		return
	}
	if p.d.Limiter.Failure(g.prefix+":ip:"+middleware.ClientKey(c), g.window, g.max, g.block) {
		slog.WarnContext(c.Request.Context(), "join attempts blocked", "kind", g.prefix)
	}
	if p.d.Limiter.Failure(g.prefix+":global", g.gWindow, g.globalAt, 0) {
		slog.WarnContext(c.Request.Context(), "join failures above threshold", "kind", g.prefix, "per_minute", g.globalAt)
	}
}

// pin POST /play/pin {pin} → {game_id, title, theme}. Biçimsiz, bilinmeyen ve bitmiş oyunun PIN'i
// aynı 404 invalid_pin yanıtını verir.
func (p *playController) pin(c *gin.Context) {
	if p.blocked(c, pinGuard) {
		return
	}
	var body struct {
		PIN string `json:"pin"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	ctx := c.Request.Context()
	g, err := p.d.Access.CheckPIN(ctx, body.PIN)
	if err != nil {
		p.count(c, pinGuard, err)
		Fail(c, err)
		return
	}
	dir, err := p.d.Game.Directory(ctx, g.ID, uuid.Nil, false, nil)
	if err != nil {
		Fail(c, err)
		return
	}
	media, err := p.d.Game.MediaURLs(ctx, dir.MediaIDs(false))
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{"game_id": g.ID, "title": dto.ResolveText(g.Title, g.DefaultLocale, g.DefaultLocale),
		"theme": dto.NewTheme(dir, media)})
}

type joinBody struct {
	Code     string `json:"code"`
	PIN      string `json:"pin"`
	TeamName string `json:"team_name"`
	Label    string `json:"label"`
}

type joinTeam struct {
	ID      uuid.UUID `json:"id"`
	Name    dto.Text  `json:"name"`
	Color   string    `json:"color"`
	Shape   string    `json:"shape"`
	Fill    string    `json:"fill"`
	LogoURL string    `json:"logo_url,omitempty"`
}

type joinGame struct {
	ID    uuid.UUID `json:"id"`
	Title dto.Text  `json:"title"`
}

type joinResponse struct {
	PlayerToken string   `json:"player_token"`
	Team        joinTeam `json:"team"`
	Game        joinGame `json:"game"`
}

// join POST /play/join: hazır grup `{code, label?}` ya da açık giriş `{pin, team_name, label?}`.
// Kod için biçimsiz/bilinmeyen/döndürülmüş kodlar aynı 404 invalid_code; PIN için aynı 404 invalid_pin.
func (p *playController) join(c *gin.Context) {
	var body joinBody
	if !bindJSON(c, &body, false) {
		return
	}
	byPIN := body.PIN != "" || body.TeamName != ""
	if (byPIN && body.Code != "") || len(body.Code) > 32 || len(body.PIN) > 32 || len(body.TeamName) > 256 || len(body.Label) > 200 {
		invalid(c)
		return
	}
	guard := codeGuard
	if byPIN {
		guard = pinGuard
	}
	if p.blocked(c, guard) {
		return
	}
	var res *services.JoinResult
	var err error
	if byPIN {
		res, err = p.d.Access.JoinOpen(c.Request.Context(), body.PIN, body.TeamName, body.Label)
	} else {
		res, err = p.d.Access.Join(c.Request.Context(), body.Code, body.Label)
	}
	if err != nil {
		p.count(c, guard, err)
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
		Game: joinGame{ID: res.GameID, Title: dto.ResolveText(res.GameTitle, res.DefaultLocale, res.DefaultLocale)},
	})
}

func logoIDs(t models.GameTeam) []uuid.UUID {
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
	Value     *float64  `json:"value"` // değer tahmini (option_id yerine)
	RequestID string    `json:"request_id"`
}

// answer POST /play/answers: grup kimlikten türetilir; gövdede team_id yoktur (bilinmeyen alan reddedilir).
func (p *playController) answer(c *gin.Context) {
	var body answerBody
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
	pr := middleware.PlayerFrom(c)
	s, err := p.d.Game.OpenSession(c.Request.Context(), pr.GameID)
	if err != nil {
		Fail(c, err)
		return
	}
	if s == nil {
		RespondError(c, http.StatusConflict, "question_not_current")
		return
	}
	res, err := p.d.Game.SubmitPlayerAnswer(c.Request.Context(), services.PlayerAnswerRequest{SessionID: s.ID,
		TeamID: pr.TeamID, DeviceID: pr.DeviceID, SQID: body.SQID, OptionID: body.OptionID, Value: body.Value, RequestID: rid})
	if err != nil {
		Fail(c, err)
		return
	}
	status := http.StatusCreated
	if res.Replayed {
		status = http.StatusOK
	}
	Respond(c, status, dto.PlayAnswerResponse{OptionID: res.Answer.OptionID, Value: res.Answer.NumericValue, AcceptedAt: res.Answer.AcceptedAt})
}

type voteBody struct {
	MatchID   uuid.UUID `json:"match_id"`
	EntryID   uuid.UUID `json:"entry_id"`
	RequestID string    `json:"request_id"`
}

// vote POST /play/vote: "O mu bu mu" oyu; grup kimlikten türetilir.
func (p *playController) vote(c *gin.Context) {
	var body voteBody
	if !bindJSON(c, &body, false) {
		return
	}
	if body.MatchID == uuid.Nil || body.EntryID == uuid.Nil {
		invalid(c)
		return
	}
	rid, ok := parseRequestID(c, body.RequestID)
	if !ok {
		return
	}
	pr := middleware.PlayerFrom(c)
	s, err := p.d.Game.OpenSession(c.Request.Context(), pr.GameID)
	if err != nil {
		Fail(c, err)
		return
	}
	if s == nil {
		RespondError(c, http.StatusConflict, "match_not_current")
		return
	}
	res, err := p.d.Game.SubmitVote(c.Request.Context(), services.VoteRequest{SessionID: s.ID, TeamID: pr.TeamID,
		MatchID: body.MatchID, EntryID: body.EntryID, RequestID: rid, Source: models.SourcePlayer})
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, answerStatus(res.Replayed), dto.PlayVoteResponse{EntryID: res.Vote.EntryID, AcceptedAt: res.Vote.AcceptedAt})
}

// leave DELETE /play/session: cihazı iptal eder.
func (p *playController) leave(c *gin.Context) {
	if err := p.d.Access.RevokePlayerDevice(c.Request.Context(), middleware.PlayerFrom(c)); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}
