package services

import (
	"context"
	"fmt"
	"os"
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

var testStore *repository.Store

// testOwner fikstür quiz'lerinin sahibidir.
var testOwner uuid.UUID

func TestMain(m *testing.M) {
	db, err := repository.OpenIsolatedTestDB("test_services")
	if err != nil {
		fmt.Fprintln(os.Stderr, "test db:", err)
		os.Exit(1)
	}
	testStore = repository.New(db)
	if testOwner, err = repository.CreateTestOwner(db); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	os.Exit(m.Run())
}

const testGrace = 250 * time.Millisecond

var t0 = time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)

type recorder struct {
	mu    sync.Mutex
	got   []int64
	teams []uuid.UUID // TeamAnswered ile bildirilen gruplar
}

func (r *recorder) SessionChanged(_ uuid.UUID, v int64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.got = append(r.got, v)
}

func (r *recorder) TeamAnswered(sessionID, teamID uuid.UUID, v int64) {
	r.SessionChanged(sessionID, v)
	r.mu.Lock()
	defer r.mu.Unlock()
	r.teams = append(r.teams, teamID)
}

func (r *recorder) len() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.got)
}

func (r *recorder) last() int64 {
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.got) == 0 {
		return 0
	}
	return r.got[len(r.got)-1]
}

func (r *recorder) since(i int) []int64 {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]int64(nil), r.got[i:]...)
}

type envOpts struct {
	stages    int
	teams     int
	questions int
	mode      string
	advance   *int16
	carry     bool
	timeLimit int16
	clock     Clock
	// slides: ilk etaba bir baş slaytı ve ilk sorunun arkasına iki ara slayt eklenir.
	slides bool
	// pool: oyuna bu kadar eşitlik havuzu sorusu (stage_id NULL) eklenir; [0] doğru şık.
	pool int
}

type env struct {
	t      *testing.T
	ctx    context.Context
	db     *gorm.DB
	clock  *FakeClock
	g      *Game
	notes  *recorder
	quiz   models.Quiz
	game   models.Game
	stages []models.GameStage
	teams  []models.GameTeam
	qs     [][]models.GameQuestion
	pool   []models.GameQuestion
	slides []models.GameSlide
	opts   map[uuid.UUID][]models.GameOption // [0] doğru şık
	host   uuid.UUID
	sid    uuid.UUID
}

func ptr[T any](v T) *T { return &v }

func newEnv(t *testing.T, o envOpts) *env {
	t.Helper()
	if o.stages == 0 {
		o.stages = 1
	}
	if o.teams == 0 {
		o.teams = 3
	}
	if o.questions == 0 {
		o.questions = 3
	}
	if o.mode == "" {
		o.mode = models.ModeBoth
	}
	if o.timeLimit == 0 {
		o.timeLimit = 20
	}
	e := &env{t: t, ctx: context.Background(), db: testStore.DB(), clock: NewFakeClock(t0), notes: &recorder{},
		opts: map[uuid.UUID][]models.GameOption{}}
	clk := o.clock
	if clk == nil {
		clk = e.clock
	}
	e.g = NewGame(GameOptions{Store: testStore, Clock: clk, AnswerGrace: testGrace, Notifier: e.notes})
	t.Cleanup(e.g.Close)

	e.quiz = models.Quiz{OwnerID: testOwner, Title: models.LocalizedText{"tr": "Yarışma", "en": "Contest"}, ContentLocales: models.StringArray{"tr", "en"},
		DefaultLocale: "tr", AnswerMode: o.mode, PlayersEnabled: true}
	e.create(&e.quiz)
	c := models.Competition{OwnerID: testOwner, Title: e.quiz.Title, ContentLocales: e.quiz.ContentLocales}
	e.create(&c)
	e.game = models.Game{CompetitionID: &c.ID, JoinMode: models.JoinTeams, Status: models.GameOpen, Title: e.quiz.Title,
		ContentLocales: e.quiz.ContentLocales, DefaultLocale: "tr", AnswerMode: o.mode, PlayersEnabled: true, StartedAt: t0}
	e.create(&e.game)
	hs := models.HostSession{GameID: e.game.ID, TokenHash: randHex(64), Origin: models.OriginAdmin, ExpiresAt: t0.Add(12 * time.Hour), LastSeenAt: t0}
	e.create(&hs)
	e.host = hs.ID
	for i := 0; i < o.stages; i++ {
		st := models.GameStage{GameID: e.game.ID, Position: int16(i), Title: models.LocalizedText{"tr": fmt.Sprintf("Etap %d", i)}}
		if i == 0 && o.stages > 1 {
			st.AdvanceCount = o.advance
			st.CarryPoints = o.carry
		}
		e.create(&st)
		e.stages = append(e.stages, st)
		var qs []models.GameQuestion
		for j := 0; j < o.questions; j++ {
			q := models.GameQuestion{GameID: e.game.ID, StageID: &st.ID, Position: int16(j), TimeLimitSec: o.timeLimit, Points: 10,
				Text:        models.LocalizedText{"tr": fmt.Sprintf("Soru %d-%d", i, j), "en": fmt.Sprintf("Question %d-%d", i, j)},
				Explanation: models.LocalizedText{"tr": "GIZLI-ACIKLAMA-" + randHex(8)}}
			e.create(&q)
			qs = append(qs, q)
			for k := 0; k < 3; k++ {
				op := models.GameOption{GameQuestionID: q.ID, Position: int16(k), Text: models.LocalizedText{"tr": fmt.Sprintf("Şık %d", k)}, IsCorrect: k == 0}
				e.create(&op)
				e.opts[q.ID] = append(e.opts[q.ID], op)
			}
		}
		e.qs = append(e.qs, qs)
		if o.slides && i == 0 {
			first := qs[0].ID
			for k, after := range []*uuid.UUID{nil, &first, &first} {
				sl := models.GameSlide{GameID: e.game.ID, StageID: st.ID, AfterGameQuestionID: after, Position: int16(k),
					SlideContent: models.SlideContent{Title: models.LocalizedText{"tr": fmt.Sprintf("Slayt %d", k)}}}
				e.create(&sl)
				e.slides = append(e.slides, sl)
			}
		}
	}
	for j := 0; j < o.pool; j++ {
		q := models.GameQuestion{GameID: e.game.ID, Position: int16(j), TimeLimitSec: o.timeLimit, Points: 10,
			Text: models.LocalizedText{"tr": fmt.Sprintf("Eşitlik %d", j)}}
		e.create(&q)
		e.pool = append(e.pool, q)
		for k := 0; k < 3; k++ {
			op := models.GameOption{GameQuestionID: q.ID, Position: int16(k), Text: models.LocalizedText{"tr": fmt.Sprintf("E-şık %d", k)}, IsCorrect: k == 0}
			e.create(&op)
			e.opts[q.ID] = append(e.opts[q.ID], op)
		}
	}
	if o.advance != nil && o.stages == 1 {
		require.NoError(t, e.db.Model(&models.GameStage{}).Where("id = ?", e.stages[0].ID).Update("advance_count", *o.advance).Error)
		e.stages[0].AdvanceCount = o.advance
	}
	shapes := []string{"circle", "square", "triangle", "diamond", "plus", "star", "triangle_down", "cross", "pentagon", "half_disc"}
	for i := 0; i < o.teams; i++ {
		tm := models.GameTeam{GameID: e.game.ID, Name: models.LocalizedText{"tr": fmt.Sprintf("Grup %d", i+1)},
			Color: fmt.Sprintf("team-%d", i+1), Shape: shapes[i%10]}
		e.create(&tm)
		e.teams = append(e.teams, tm)
		e.create(&models.StageTeam{StageID: e.stages[0].ID, TeamID: tm.ID, Position: int16(i)})
	}
	return e
}

func randHex(n int) string {
	s := ""
	for len(s) < n {
		s += uuid.New().String()[:8]
	}
	return s[:n]
}

func (e *env) create(v any) {
	e.t.Helper()
	require.NoError(e.t, e.db.Create(v).Error)
}

// open etap i için oturum açar.
func (e *env) open(stage int) *models.GameSession {
	e.t.Helper()
	s, replayed, err := e.g.CreateSession(e.ctx, CreateSessionRequest{GameID: e.game.ID, StageID: e.stages[stage].ID,
		RequestID: uuid.New(), HostSessionID: &e.host})
	require.NoError(e.t, err)
	require.False(e.t, replayed)
	e.sid = s.ID
	return s
}

func (e *env) session() *models.GameSession {
	e.t.Helper()
	s, err := testStore.Repo(e.ctx).FindSession(e.sid)
	require.NoError(e.t, err)
	return s
}

func (e *env) currentSQ() *models.SessionQuestion {
	e.t.Helper()
	s := e.session()
	require.NotNil(e.t, s.CurrentSQID)
	sq, err := testStore.Repo(e.ctx).FindSQ(*s.CurrentSQID)
	require.NoError(e.t, err)
	return sq
}

func (e *env) request(action string, mods ...func(*ActionRequest)) ActionRequest {
	s := e.session()
	req := ActionRequest{SessionID: e.sid, Action: action, FromVersion: s.Version, RequestID: uuid.New(),
		Actor: HostActor(e.host), Seconds: 10, Reason: "test", Locale: "en", Enabled: ptr(false), Playing: ptr(true), Zoom: models.ZoomNone, View: models.FinalPodium, Confirm: "ABORT"}
	if s.CurrentSQID != nil {
		sqID := *s.CurrentSQID
		req.SQID = &sqID
		sq, err := testStore.Repo(e.ctx).FindSQ(sqID)
		require.NoError(e.t, err)
		req.CorrectOptionID = &e.opts[sq.GameQuestionID][1].ID
	}
	if action == ActionFinalize { // son etapta birincilik eşitse varsayılan karar ortak birincilik
		res, err := e.g.Results(e.ctx, e.sid)
		require.NoError(e.t, err)
		if res.Tie != nil && res.Tie.Final {
			req.TieResolution = res.Tie.TeamIDs
		}
	}
	for _, m := range mods {
		m(&req)
	}
	return req
}

func (e *env) act(action string, mods ...func(*ActionRequest)) (*ActionResult, error) {
	return e.g.Act(e.ctx, e.request(action, mods...))
}

func (e *env) must(action string, mods ...func(*ActionRequest)) *ActionResult {
	e.t.Helper()
	res, err := e.act(action, mods...)
	require.NoError(e.t, err, action)
	require.True(e.t, res.Applied, action)
	return res
}

func (e *env) answer(team int, option int) (*AnswerResult, error) {
	sq := e.currentSQ()
	return e.g.SubmitPlayerAnswer(e.ctx, PlayerAnswerRequest{SessionID: e.sid, TeamID: e.teams[team].ID, DeviceID: uuid.New(),
		SQID: sq.ID, OptionID: e.opts[sq.GameQuestionID][option].ID, RequestID: uuid.New()})
}

var statusPaths = map[string][]string{
	models.StatusLobby:         {},
	models.StatusQuestionShown: {ActionShowQuestion},
	models.StatusAnswering:     {ActionShowQuestion, ActionStartTimer},
	models.StatusPaused:        {ActionShowQuestion, ActionStartTimer, ActionPause},
	models.StatusLocked:        {ActionShowQuestion, ActionStartTimer, ActionClose},
	models.StatusRevealed:      {ActionShowQuestion, ActionStartTimer, ActionClose, ActionReveal},
	models.StatusScoreboard:    {ActionShowQuestion, ActionStartTimer, ActionClose, ActionReveal, ActionShowScoreboard},
	models.StatusStageResults:  {ActionShowQuestion, ActionStartTimer, ActionClose, ActionReveal, ActionEndStage},
	models.StatusFinished:      {ActionShowQuestion, ActionStartTimer, ActionClose, ActionReveal, ActionEndStage, ActionFinalize},
	models.StatusAborted:       {ActionAbort},
	models.StatusSlideShown:    {ActionShowQuestion, ActionStartTimer, ActionClose, ActionReveal, ActionShowSlide},
}

// driveTo yeni açılmış oturumu verilen duruma getirir.
func (e *env) driveTo(status string) {
	e.t.Helper()
	e.open(0)
	for _, a := range statusPaths[status] {
		e.must(a)
	}
	require.Equal(e.t, status, e.session().Status)
}

func (e *env) countEvents(where string, args ...any) int64 {
	e.t.Helper()
	var n int64
	require.NoError(e.t, e.db.Model(&models.ScoreEvent{}).Where(where, args...).Count(&n).Error)
	return n
}
