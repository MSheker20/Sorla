package controllers

import (
	"hash/maphash"
	"log/slog"
	"net/http"
	"sync"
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
	joinFailMax       = 100
	joinBlockDuration = 2 * time.Minute
	joinGlobalWindow  = time.Minute
	joinGlobalWarnAt  = 500

	pinFailWindow    = 10 * time.Minute
	pinFailMax       = 50
	pinBlockDuration = 2 * time.Minute // tek cihazın hatası bütün okul ağını durdurur: kısa tutulur
	pinGlobalWindow  = time.Minute
	pinGlobalWarnAt  = 301 // PC: dakikada 300 hatanın "üstü"; limiter `>=` ile sayar

	// IP başına /play/pin ve /play/join kovaları (ayrı): 300 isteklik ani katılım, sonra saniyede 5.
	joinRate  = 5
	joinBurst = 300
)

type playController struct {
	d       Deps
	st      *stateBuilder
	seed    maphash.Seed
	guessMu [64]sync.Mutex // adres anahtarının özetine göre
}

func registerPlay(api *gin.RouterGroup, reg *registrar, d Deps, st *stateBuilder) {
	p := &playController{d: d, st: st, seed: maphash.MakeSeed()}
	g := api.Group("/play")
	// Okul ağında tüm telefonlar tek dış IP'den gelir: 100 grupluk açık oyunda her cihaz bir PIN ve bir
	// katılım isteği atar. Bu kovalar yalnız sel korumasıdır; PIN/kod tahminini başarısızlık engeli
	// (handler'da, failGuard) sınırlar.
	reg.add(g, http.MethodPost, "/pin", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("pin"), joinRate, joinBurst), p.pin)
	reg.add(g, http.MethodPost, "/join", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("join"), joinRate, joinBurst), p.join)

	// Başka telefondan gruba dönüş (PC §3.16a): istek PIN sayacını paylaşır; sonuç 2 sn'de bir sorulur.
	reg.add(g, http.MethodPost, "/rejoin", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("join"), joinRate, joinBurst), p.rejoin)
	reg.add(g, http.MethodPost, "/rejoin/claim", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("rejoin"), 10, joinBurst), p.claimRejoin)

	auth := g.Group("", middleware.NoStore(), middleware.RequirePlayer(d.Access))
	reg.add(auth, http.MethodPost, "/ping", AuthPlayer,
		middleware.RateLimit(d.Limiter, middleware.ByPrincipal("ping"), 1, 5), p.ping)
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

// guess adres engelli değilse lookup'ı çalıştırır; g'nin koduyla dönen hata başarısız tahmin sayılır. Denetim ve
// sayma adres başına sıraya girer: eşzamanlı istekler sınırdan fazla tahmin yapamaz. Biçimsiz girdi tahmin
// değildir, sayılmaz. false dönerse yanıt yazılmıştır. Eşikler loga yalnızca sayı olarak yazılır.
func (p *playController) guess(c *gin.Context, g failGuard, wellFormed bool, lookup func() error) bool {
	key := g.prefix + ":ip:" + middleware.ClientKey(c)
	mu := &p.guessMu[maphash.String(p.seed, key)%uint64(len(p.guessMu))]
	mu.Lock()
	defer mu.Unlock()
	if wait, blocked := p.d.Limiter.Blocked(key); blocked {
		middleware.RespondRateLimited(c, wait)
		return false
	}
	err := lookup()
	if err == nil {
		return true
	}
	if wellFormed && services.Code(err) == g.code {
		if p.d.Limiter.Failure(key, g.window, g.max, g.block) {
			slog.WarnContext(c.Request.Context(), "join attempts blocked", "kind", g.prefix)
		}
		if p.d.Limiter.Failure(g.prefix+":global", g.gWindow, g.globalAt, 0) {
			slog.WarnContext(c.Request.Context(), "join failures above threshold", "kind", g.prefix, "per_minute", g.globalAt)
		}
	}
	Fail(c, err)
	return false
}

// checkPIN PIN'i guess ile doğrular; false dönerse yanıt yazılmıştır.
func (p *playController) checkPIN(c *gin.Context, pin string) (*models.Game, bool) {
	var g *models.Game
	_, wellFormed := services.NormalizePIN(pin)
	ok := p.guess(c, pinGuard, wellFormed, func() (err error) {
		g, err = p.d.Access.CheckPIN(c.Request.Context(), pin)
		return err
	})
	return g, ok
}

// pin POST /play/pin {pin} → {game_id, title, theme}. Biçimsiz, bilinmeyen ve bitmiş oyunun PIN'i
// aynı 404 invalid_pin yanıtını verir.
func (p *playController) pin(c *gin.Context) {
	var body struct {
		PIN string `json:"pin"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	ctx := c.Request.Context()
	g, ok := p.checkPIN(c, body.PIN)
	if !ok {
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
	ctx := c.Request.Context()
	var res *services.JoinResult
	if byPIN {
		if _, ok := p.checkPIN(c, body.PIN); !ok {
			return
		}
		var err error
		if res, err = p.d.Access.JoinOpen(ctx, body.PIN, body.TeamName, body.Label); err != nil {
			Fail(c, err)
			return
		}
	} else {
		_, wellFormed := services.NormalizeJoinCode(body.Code)
		if !p.guess(c, codeGuard, wellFormed, func() (err error) {
			res, err = p.d.Access.Join(ctx, body.Code, body.Label)
			return err
		}) {
			return
		}
	}
	p.respondJoin(c, res)
}

func (p *playController) respondJoin(c *gin.Context, res *services.JoinResult) {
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

// ping POST /play/ping: telefon açık olduğunu bildirir (PC §3.16a).
func (p *playController) ping(c *gin.Context) {
	p.d.Access.PlayerPing(middleware.PlayerFrom(c))
	Respond(c, http.StatusOK, gin.H{})
}

// rejoin POST /play/rejoin {pin, team_name} → {rejoin_token}: host onayı bekleyen dönüş isteği açar.
func (p *playController) rejoin(c *gin.Context) {
	var body struct {
		PIN      string `json:"pin"`
		TeamName string `json:"team_name"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if len(body.PIN) > 32 || len(body.TeamName) > 256 {
		invalid(c)
		return
	}
	var token string
	_, wellFormed := services.NormalizePIN(body.PIN)
	if !p.guess(c, pinGuard, wellFormed, func() (err error) {
		token, err = p.d.Access.RequestRejoin(c.Request.Context(), body.PIN, body.TeamName)
		return err
	}) {
		return
	}
	Respond(c, http.StatusCreated, gin.H{"rejoin_token": token})
}

// claimRejoin POST /play/rejoin/claim {rejoin_token}: bekliyorsa 200 {pending:true}, onaylandıysa 201 katılım yanıtı.
func (p *playController) claimRejoin(c *gin.Context) {
	var body struct {
		Token string `json:"rejoin_token"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if len(body.Token) > 128 {
		invalid(c)
		return
	}
	res, err := p.d.Access.ClaimRejoin(c.Request.Context(), body.Token)
	if err != nil {
		Fail(c, err)
		return
	}
	if res == nil {
		Respond(c, http.StatusOK, gin.H{"pending": true})
		return
	}
	p.respondJoin(c, res)
}
