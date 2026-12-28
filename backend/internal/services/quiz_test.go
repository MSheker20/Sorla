package services

import (
	"context"
	"errors"
	"fmt"
	"go/parser"
	"go/token"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

// revRecorder Revoker çağrılarını kaydeder.
type revRecorder struct {
	mu                                                 sync.Mutex
	hosts, devices, displays, teams, content, presence []uuid.UUID
}

func (r *revRecorder) add(dst *[]uuid.UUID, id uuid.UUID) {
	r.mu.Lock()
	defer r.mu.Unlock()
	*dst = append(*dst, id)
}
func (r *revRecorder) RevokeHostSession(id uuid.UUID)    { r.add(&r.hosts, id) }
func (r *revRecorder) RevokeDevice(id uuid.UUID)         { r.add(&r.devices, id) }
func (r *revRecorder) RevokeDisplaySession(id uuid.UUID) { r.add(&r.displays, id) }
func (r *revRecorder) RevokeTeam(id uuid.UUID)           { r.add(&r.teams, id) }
func (r *revRecorder) ContentChanged(id uuid.UUID)       { r.add(&r.content, id) }
func (r *revRecorder) PresenceChanged(id uuid.UUID)      { r.add(&r.presence, id) }

func (r *revRecorder) snapshot(dst *[]uuid.UUID) []uuid.UUID {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]uuid.UUID(nil), (*dst)...)
}

// studioEnv stüdyo servisleri ve hazır bir quiz'dir.
type studioEnv struct {
	t           *testing.T
	ctx         context.Context
	clock       *FakeClock
	rev         *revRecorder
	notes       *recorder
	game        *Game
	access      *Access
	studio      *Studio
	quiz        uuid.UUID
	competition uuid.UUID
	qs          []QuestionView
	teams       []models.CompetitionTeam
}

func tx(tr, en string) models.LocalizedText {
	out := models.LocalizedText{"tr": tr}
	if en != "" {
		out["en"] = en
	}
	return out
}

func mcq(text string, correct int, n int) QuestionInput {
	in := QuestionInput{Text: tx(text, text+" EN"), Explanation: tx("AÇIKLAMA-"+text, "")}
	for i := 0; i < n; i++ {
		in.Options = append(in.Options, OptionInput{Text: tx(string(rune('a'+i))+"-"+text, ""), IsCorrect: i == correct})
	}
	return in
}

func newStudioEnv(t *testing.T, questions, teams int) *studioEnv {
	t.Helper()
	se := &studioEnv{t: t, ctx: context.Background(), clock: NewFakeClock(t0), rev: &revRecorder{}, notes: &recorder{}}
	se.game = NewGame(GameOptions{Store: testStore, Clock: se.clock, AnswerGrace: testGrace, Notifier: se.notes})
	t.Cleanup(se.game.Close)
	se.access = NewAccess(testStore, se.clock).WithRevoker(se.rev)
	se.studio = NewStudio(StudioOptions{Store: testStore, Clock: se.clock, Access: se.access, Game: se.game, Revoker: se.rev})
	q, err := se.studio.CreateQuiz(se.ctx, testOwner, QuizInput{Title: tx("Quiz "+randHex(6), "Quiz EN"), ContentLocales: []string{"tr", "en"},
		DefaultLocale: "tr"})
	require.NoError(t, err)
	se.quiz = q.Row.ID
	for i := 0; i < questions; i++ {
		v, err := se.studio.CreateQuestion(se.ctx, se.quiz, mcq("S"+string(rune('0'+i)), i%3, 3))
		require.NoError(t, err)
		se.qs = append(se.qs, *v)
	}
	if teams > 0 {
		locales := []string{"tr", "en"}
		c, err := se.studio.CreateCompetition(se.ctx, testOwner, CompetitionInput{Title: &q.Row.Title, ContentLocales: &locales, DefaultLocale: &q.Row.DefaultLocale})
		require.NoError(t, err)
		se.competition = c.ID
	}
	for i := 0; i < teams; i++ {
		tm, err := se.studio.CreateCompetitionTeam(se.ctx, se.competition, TeamInput{Name: tx("Grup "+string(rune('A'+i)), "Team "+string(rune('A'+i)))})
		require.NoError(t, err)
		se.teams = append(se.teams, *tm)
	}
	return se
}

func (se *studioEnv) open(in OpenGameInput) *OpenGameResult {
	se.t.Helper()
	if in.RequestID == uuid.Nil {
		in.RequestID = uuid.New()
	}
	stages, err := se.studio.CompetitionStages(se.ctx, se.competition)
	require.NoError(se.t, err)
	if len(stages) == 0 {
		_, err = se.studio.ReplaceCompetitionStages(se.ctx, se.competition, []CompetitionStageInput{{QuizID: se.quiz}})
		require.NoError(se.t, err)
	}
	in.Competition = true
	res, err := se.studio.OpenGame(se.ctx, se.competition, in, Client{IP: "203.0.113.1", UserAgent: "test"})
	require.NoError(se.t, err)
	return res
}

func (se *studioEnv) quick() *OpenGameResult {
	se.t.Helper()
	res, err := se.studio.OpenGame(se.ctx, se.quiz, OpenGameInput{RequestID: uuid.New()}, Client{})
	require.NoError(se.t, err)
	return res
}

func (se *studioEnv) hostPrincipal(token string) *HostPrincipal {
	se.t.Helper()
	p, err := se.access.AuthenticateHost(se.ctx, token)
	require.NoError(se.t, err)
	return p
}

func TestQuizCRUDAndList(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	ctx := se.ctx
	s := se.studio

	_, err := s.CreateQuiz(ctx, testOwner, QuizInput{Title: tx("", ""), ContentLocales: []string{"tr"}, DefaultLocale: "tr"})
	require.ErrorIs(t, err, ErrMissingDefaultLocale)
	_, err = s.CreateQuiz(ctx, testOwner, QuizInput{Title: tx("X", ""), ContentLocales: []string{"tr"}, DefaultLocale: "tr", AnswerMode: "bogus"})
	require.ErrorIs(t, err, ErrValidation)
	missing := uuid.New()
	_, err = s.CreateQuiz(ctx, testOwner, QuizInput{Title: tx("X", ""), ContentLocales: []string{"tr"}, DefaultLocale: "tr", ThemeID: &missing})
	require.Error(t, err)

	got, err := s.GetQuiz(ctx, se.quiz)
	require.NoError(t, err)
	assert.Equal(t, 1, got.Row.QuestionCount)
	assert.Equal(t, 0, got.MissingDefaultCount)

	title := tx("Yeni başlık "+randHex(4), "")
	off := false
	mode := models.ModeBoth
	p, err := s.PatchQuiz(ctx, se.quiz, QuizPatch{Title: &title, PlayersEnabled: &off, AnswerMode: &mode})
	require.NoError(t, err)
	assert.Equal(t, title["tr"], p.Row.Title["tr"])
	assert.False(t, p.Row.PlayersEnabled)
	assert.Equal(t, models.ModeBoth, p.Row.AnswerMode)
	bad := "x"
	_, err = s.PatchQuiz(ctx, se.quiz, QuizPatch{AnswerMode: &bad})
	require.ErrorIs(t, err, ErrValidation)
	_, err = s.PatchQuiz(ctx, missing, QuizPatch{Title: &title})
	require.ErrorIs(t, err, ErrNotFound)

	// Arama ve sayfalama.
	page, err := s.ListQuizzes(ctx, testOwner, title["tr"], 0, "")
	require.NoError(t, err)
	require.Len(t, page.Items, 1)
	assert.Equal(t, se.quiz, page.Items[0].ID)
	_, err = s.ListQuizzes(ctx, testOwner, "", 500, "")
	require.ErrorIs(t, err, ErrValidation)
	_, err = s.ListQuizzes(ctx, testOwner, strings.Repeat("a", 81), 10, "")
	require.ErrorIs(t, err, ErrValidation)
	_, err = s.ListQuizzes(ctx, testOwner, "", 10, "bozuk-imlec")
	require.ErrorIs(t, err, ErrValidation)
	for i := 0; i < 2; i++ {
		_, err := s.CreateQuiz(ctx, testOwner, QuizInput{Title: tx("sayfa-"+randHex(4), ""), ContentLocales: []string{"tr"}, DefaultLocale: "tr"})
		require.NoError(t, err)
	}
	p1, err := s.ListQuizzes(ctx, testOwner, "", 1, "")
	require.NoError(t, err)
	require.Len(t, p1.Items, 1)
	require.NotEmpty(t, p1.NextCursor)
	p2, err := s.ListQuizzes(ctx, testOwner, "", 1, p1.NextCursor)
	require.NoError(t, err)
	require.Len(t, p2.Items, 1)
	assert.NotEqual(t, p1.Items[0].ID, p2.Items[0].ID)

	// Silme: onay başlığı gerekir.
	require.ErrorIs(t, s.DeleteQuiz(ctx, se.quiz, "yanlış"), ErrConfirmationMismatch)
	require.NoError(t, s.DeleteQuiz(ctx, se.quiz, " "+title["tr"]+" "))
	_, err = s.GetQuiz(ctx, se.quiz)
	require.ErrorIs(t, err, ErrNotFound)
	require.ErrorIs(t, s.DeleteQuiz(ctx, se.quiz, ""), ErrNotFound)
}

func TestReadiness(t *testing.T) {
	se := newStudioEnv(t, 0, 1)
	ctx := se.ctx
	r, err := se.studio.Readiness(ctx, se.quiz)
	require.NoError(t, err)
	assert.False(t, r.Ready)
	codes := map[string]bool{}
	for _, p := range r.Problems {
		codes[p.Code] = true
	}
	assert.True(t, codes[ProblemNoQuestions])
	assert.False(t, codes[ProblemNotEnoughTeams])

	// Açık girişte grup gerekmez; soru eklenince hazır olur. Eksik çeviri uyarıdır.
	in := mcq("tek", 0, 2)
	in.Text = tx("Yalnız TR", "")
	_, err = se.studio.CreateQuestion(ctx, se.quiz, in)
	require.NoError(t, err)
	r, err = se.studio.Readiness(ctx, se.quiz)
	require.NoError(t, err)
	assert.True(t, r.Ready, "%+v", r.Problems)
	require.NotEmpty(t, r.Warnings)
	assert.Equal(t, WarningMissingTranslation, r.Warnings[0].Code)
	assert.Equal(t, "en", r.Warnings[0].Locale)

	_, err = se.studio.Readiness(ctx, uuid.New())
	require.ErrorIs(t, err, ErrNotFound)

	// Varsayılan dilde boş zorunlu metin (doğrudan DB) sorun olur ve oyun açılamaz.
	require.NoError(t, testStore.DB().Model(&models.Quiz{}).Where("id = ?", se.quiz).Update("title", models.LocalizedText{"en": "only en"}).Error)
	r, err = se.studio.Readiness(ctx, se.quiz)
	require.NoError(t, err)
	require.False(t, r.Ready)
	assert.Equal(t, ProblemMissingDefaultText, r.Problems[0].Code)
	_, err = se.studio.OpenGame(ctx, se.quiz, OpenGameInput{RequestID: uuid.New()}, Client{})
	require.ErrorIs(t, err, ErrQuizNotReady)
}

// TestOpenGameSnapshot: oyun açılışı soru/şık/grup kopyalarını yeni kimliklerle yazar; quiz sonradan
// değişse de oyun içeriği değişmez (PC §3.3).
func TestOpenGameSnapshot(t *testing.T) {
	se := newStudioEnv(t, 3, 3)
	ctx := se.ctx
	res := se.open(OpenGameInput{HostLabel: "PC"})
	require.NotNil(t, res.HostToken)
	require.NotNil(t, res.HostExpiresAt)
	require.False(t, res.Replayed)
	g := res.Game
	assert.Equal(t, models.GameOpen, g.Status)
	assert.Nil(t, g.PIN, "teams modunda PIN yok")
	assert.Equal(t, &se.competition, g.CompetitionID)
	require.NotEmpty(t, se.notes.got, "ilk oturum açılışı bildirilir")

	r := testStore.Repo(ctx)
	stages, err := r.ListStages(g.ID)
	require.NoError(t, err)
	require.Len(t, stages, 1)
	gqs, err := r.ListGameQuestions(stages[0].ID)
	require.NoError(t, err)
	require.Len(t, gqs, 3)
	for i, gq := range gqs {
		src := se.qs[i]
		assert.NotEqual(t, src.Question.ID, gq.ID, "yeni kimlik")
		require.NotNil(t, gq.SourceQuestionID)
		assert.Equal(t, src.Question.ID, *gq.SourceQuestionID)
		assert.Equal(t, src.Question.Text, gq.Text)
		opts, err := r.ListGameOptions(gq.ID)
		require.NoError(t, err)
		require.Len(t, opts, len(src.Options))
		for j, o := range opts {
			assert.NotEqual(t, src.Options[j].ID, o.ID)
			assert.Equal(t, src.Options[j].IsCorrect, o.IsCorrect)
			assert.Equal(t, src.Options[j].Text["tr"], o.Text["tr"])
			assert.Equal(t, o.Text["tr"], o.Text["en"])
		}
	}
	teams, err := r.ListGameTeams(g.ID)
	require.NoError(t, err)
	require.Len(t, teams, 3)
	src := map[uuid.UUID]bool{}
	for _, tm := range teams {
		require.NotNil(t, tm.CompetitionTeamID)
		src[*tm.CompetitionTeamID] = true
	}
	for _, qt := range se.teams {
		assert.True(t, src[qt.ID])
	}
	sess, err := r.FindOpenSession(g.ID)
	require.NoError(t, err)
	assert.Equal(t, models.StatusLobby, sess.Status)

	// Quiz düzenlenir: oyun kopyası değişmez.
	in := mcq("değişti", 1, 4)
	_, err = se.studio.UpdateQuestion(ctx, se.qs[0].Question.ID, in)
	require.NoError(t, err)
	require.NoError(t, se.studio.DeleteQuestion(ctx, se.qs[1].Question.ID))
	gqs2, err := r.ListGameQuestions(stages[0].ID)
	require.NoError(t, err)
	require.Len(t, gqs2, 3)
	assert.Equal(t, gqs[0].Text, gqs2[0].Text)
	opts, err := r.ListGameOptions(gqs2[0].ID)
	require.NoError(t, err)
	assert.Len(t, opts, 3)

	// Aynı request_id tekrarında aynı oyun, token yok.
	again, err := se.studio.OpenGame(ctx, se.competition, OpenGameInput{Competition: true, RequestID: mustReq(t, r, sess.ID)}, Client{})
	require.NoError(t, err)
	assert.True(t, again.Replayed)
	assert.Nil(t, again.HostToken)
	assert.Equal(t, g.ID, again.Game.ID)

	// İkinci açık oyun: 409 game_open (oyun kimliğiyle).
	_, err = se.studio.OpenGame(ctx, se.competition, OpenGameInput{Competition: true, RequestID: uuid.New()}, Client{})
	var gop *GameOpenError
	require.ErrorAs(t, err, &gop)
	assert.Equal(t, g.ID, gop.GameID)
	assert.Equal(t, "game_open", Code(err))
	// Açık oyunu olan yarışma silinemez.
	require.ErrorAs(t, se.studio.DeleteCompetition(ctx, se.competition, g.Title["tr"]), &gop)
}

func mustReq(t *testing.T, r *repository.Repo, sessionID uuid.UUID) uuid.UUID {
	t.Helper()
	var tr models.SessionTransition
	require.NoError(t, testStore.DB().Where("session_id = ? AND action = ?", sessionID, "create_session").First(&tr).Error)
	require.NotNil(t, tr.RequestID)
	return *tr.RequestID
}

func TestOpenGameValidation(t *testing.T) {
	se := newStudioEnv(t, 4, 3)
	ctx := se.ctx
	_, err := se.studio.OpenGame(ctx, se.competition, OpenGameInput{Competition: true}, Client{})
	require.ErrorIs(t, err, ErrInvalidRequestID)
	two, zero, badMode := int16(2), int16(0), "x"
	count := func(n int) *int { return &n }
	set := func(stages ...CompetitionStageInput) error {
		for i := range stages {
			stages[i].QuizID = se.quiz
		}
		_, err := se.studio.ReplaceCompetitionStages(ctx, se.competition, stages)
		return err
	}
	require.ErrorIs(t, set(CompetitionStageInput{AdvanceCount: &two}), ErrAdvanceWithoutNext)
	require.ErrorIs(t, set(make([]CompetitionStageInput, 11)...), ErrStageLimit)
	for _, bad := range []CompetitionStageInput{{QuestionCount: count(0)}, {QuestionCount: count(5)}, {ScoringRule: "nope"}, {AnswerMode: &badMode}, {AdvanceCount: &zero, QuestionCount: count(1)}} {
		require.ErrorIs(t, set(bad, CompetitionStageInput{}), ErrValidation)
	}
	require.NoError(t, set(CompetitionStageInput{Title: tx("Bir", ""), QuestionCount: count(3), AdvanceCount: &two, CarryPoints: true}, CompetitionStageInput{Title: tx("İki", "")}))
	for _, ids := range [][]uuid.UUID{{se.teams[0].ID}, {se.teams[0].ID, se.teams[0].ID}, {se.teams[0].ID, uuid.New()}} {
		_, err := se.studio.OpenGame(ctx, se.competition, OpenGameInput{Competition: true, TeamIDs: ids, RequestID: uuid.New()}, Client{})
		require.ErrorIs(t, err, ErrValidation)
	}
	_, err = se.studio.OpenGame(ctx, uuid.New(), OpenGameInput{Competition: true, RequestID: uuid.New()}, Client{})
	require.ErrorIs(t, err, ErrNotFound)
	res := se.open(OpenGameInput{TeamIDs: []uuid.UUID{se.teams[2].ID, se.teams[0].ID}})
	r := testStore.Repo(ctx)
	stages, err := r.ListStages(res.Game.ID)
	require.NoError(t, err)
	require.Len(t, stages, 2)
	require.NotNil(t, stages[0].AdvanceCount)
	assert.EqualValues(t, 2, *stages[0].AdvanceCount)
	assert.True(t, stages[0].CarryPoints)
	n0, err := r.CountGameQuestions(stages[0].ID)
	require.NoError(t, err)
	n1, err := r.CountGameQuestions(stages[1].ID)
	require.NoError(t, err)
	assert.EqualValues(t, 3, n0)
	assert.EqualValues(t, 1, n1)
	finalQuestions, err := r.ListGameQuestions(stages[1].ID)
	require.NoError(t, err)
	require.Len(t, finalQuestions, 1)
	assert.Equal(t, &se.qs[3].Question.ID, finalQuestions[0].SourceQuestionID)
	assert.Zero(t, finalQuestions[0].Position)
	sts, err := r.ListStageTeams(stages[0].ID)
	require.NoError(t, err)
	require.Len(t, sts, 2)
	first, err := r.FindTeam(sts[0].TeamID)
	require.NoError(t, err)
	assert.Equal(t, se.teams[2].ID, *first.CompetitionTeamID)
}

// TestOpenGamePINUniqueAndReleased: açık giriş oyunu 6 haneli benzersiz PIN alır; oyun bitince PIN
// çözülmez (invalid_pin) ve yeniden kullanılabilir.
func TestOpenGamePINUniqueAndReleased(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	res := se.quick()
	require.NotNil(t, res.Game.PIN)
	pin := *res.Game.PIN
	p, ok := NormalizePIN(pin)
	require.True(t, ok)
	assert.Equal(t, pin, p)
	g, err := se.access.CheckPIN(se.ctx, " "+pin[:3]+"-"+pin[3:]+" ")
	require.NoError(t, err)
	assert.Equal(t, res.Game.ID, g.ID)

	// Aynı PIN'le ikinci açık oyun eklenemez (kısmi benzersiz indeks); OpenGame bunu yeniden dener.
	se2 := newStudioEnv(t, 1, 0)
	res2 := se2.quick()
	require.NotNil(t, res2.Game.PIN)
	assert.NotEqual(t, pin, *res2.Game.PIN)

	// Oturumu kapatıp oyunu bitir: PIN çözülmez.
	_, err = se.studio.FinishGame(se.ctx, res.Game.ID)
	require.ErrorIs(t, err, ErrSessionOpen)
	require.NoError(t, se.game.AbortOpenSession(se.ctx, res.Game.ID, uuid.New(), "ABORT"))
	fin, err := se.studio.FinishGame(se.ctx, res.Game.ID)
	require.NoError(t, err)
	assert.Equal(t, models.GameFinished, fin.Status)
	_, err = se.studio.FinishGame(se.ctx, res.Game.ID)
	require.ErrorIs(t, err, ErrInvalidStatus)
	_, err = se.access.CheckPIN(se.ctx, pin)
	require.ErrorIs(t, err, ErrInvalidPIN)
	_, err = se.access.CheckPIN(se.ctx, "012345")
	require.ErrorIs(t, err, ErrInvalidPIN)

	// PIN serbest: aynı PIN'le yeni açık oyun yazılabilir.
	q := models.Quiz{OwnerID: testOwner, Title: tx("Q", ""), PlayersEnabled: true}
	require.NoError(t, testStore.DB().Create(&q).Error)
	reuse := models.Game{QuizID: &q.ID, JoinMode: models.JoinOpen, PIN: &pin, Title: q.Title, ContentLocales: models.StringArray{"tr"},
		DefaultLocale: "tr", AnswerMode: models.ModePlayers, PlayersEnabled: true, StartedAt: t0}
	require.NoError(t, testStore.DB().Create(&reuse).Error)
}

func TestGeneratePINRange(t *testing.T) {
	for i := 0; i < 200; i++ {
		p, err := GeneratePIN()
		require.NoError(t, err)
		require.Len(t, p, 6)
		require.NotEqual(t, byte('0'), p[0])
	}
	for _, bad := range []string{"", "12345", "1234567", "012345", strings.Repeat("1", 40)} {
		_, ok := NormalizePIN(bad)
		assert.False(t, ok, bad)
	}
}

// PC §9.3–§9.4: PIN, grup kodu, belirteç ve biletler crypto/rand ile üretilir; servis paketinde
// math/rand içe aktarılırsa test kırılır.
func TestSecretsUseCryptoRand(t *testing.T) {
	files, err := filepath.Glob("*.go")
	require.NoError(t, err)
	for _, f := range files {
		if strings.HasSuffix(f, "_test.go") {
			continue
		}
		af, err := parser.ParseFile(token.NewFileSet(), f, nil, parser.ImportsOnly)
		require.NoError(t, err)
		for _, imp := range af.Imports {
			assert.NotContains(t, imp.Path.Value, "math/rand", f)
		}
	}
}

func TestGameAdminLifecycle(t *testing.T) {
	se := newStudioEnv(t, 2, 2)
	ctx := se.ctx
	res := se.open(OpenGameInput{})
	gid := res.Game.ID

	games, err := se.studio.ListCompetitionGames(ctx, se.competition)
	require.NoError(t, err)
	require.Len(t, games, 1)
	assert.Equal(t, 2, games[0].TeamCount)
	_, err = se.studio.ListGames(ctx, uuid.New())
	require.ErrorIs(t, err, ErrNotFound)
	ov, err := se.studio.GetGame(ctx, gid)
	require.NoError(t, err)
	require.NotNil(t, ov.OpenSessionID)
	sessions, err := se.studio.ListSessions(ctx, gid)
	require.NoError(t, err)
	require.Len(t, sessions, 1)
	_, err = se.studio.ListSessions(ctx, uuid.New())
	require.ErrorIs(t, err, ErrNotFound)

	// Ek host oturumu: oyun başına en çok 3; dördüncüsü en eskisini düşürür.
	for i := 0; i < 3; i++ {
		se.clock.Advance(time.Minute)
		_, err := se.studio.CreateHostSession(ctx, gid, "ek", Client{})
		require.NoError(t, err)
	}
	hs, err := se.access.ListHostSessions(ctx, gid)
	require.NoError(t, err)
	assert.Len(t, hs, 3)
	assert.Len(t, se.rev.snapshot(&se.rev.hosts), 1, "en eski host oturumu revoked")
	_, err = se.access.AuthenticateHost(ctx, *res.HostToken)
	require.ErrorIs(t, err, ErrUnauthorized, "ilk host oturumu düşürüldü")

	// Silme: açık oturum varken 409; onay "DELETE".
	require.ErrorIs(t, se.studio.DeleteGame(ctx, gid, "DELETE"), ErrSessionOpen)
	require.NoError(t, se.game.AbortOpenSession(ctx, gid, uuid.New(), "ABORT"))
	require.ErrorIs(t, se.studio.DeleteGame(ctx, gid, "delete"), ErrConfirmationMismatch)
	before := len(se.rev.snapshot(&se.rev.hosts))
	require.NoError(t, se.studio.DeleteGame(ctx, gid, "DELETE"))
	assert.Len(t, se.rev.snapshot(&se.rev.hosts), before+3, "geçerli host oturumlarına revoked")
	assert.Len(t, se.rev.snapshot(&se.rev.teams), 2)
	_, err = se.studio.GetGame(ctx, gid)
	require.ErrorIs(t, err, ErrNotFound)
	require.ErrorIs(t, se.studio.DeleteGame(ctx, gid, "DELETE"), ErrNotFound)
	_, err = se.studio.CreateHostSession(ctx, gid, "", Client{})
	require.ErrorIs(t, err, ErrNotFound)
}

func TestQuestionCRUD(t *testing.T) {
	se := newStudioEnv(t, 2, 0)
	ctx := se.ctx
	s := se.studio
	list, err := s.ListQuestions(ctx, se.quiz)
	require.NoError(t, err)
	require.Len(t, list, 2)
	_, err = s.ListQuestions(ctx, uuid.New())
	require.ErrorIs(t, err, ErrNotFound)

	// Araya ekleme.
	in := mcq("ara", 2, 4)
	in.AfterQuestionID = &list[0].Question.ID
	mid, err := s.CreateQuestion(ctx, se.quiz, in)
	require.NoError(t, err)
	list, err = s.ListQuestions(ctx, se.quiz)
	require.NoError(t, err)
	require.Len(t, list, 3)
	assert.Equal(t, mid.Question.ID, list[1].Question.ID)

	// Doğrulama hataları.
	bad := mcq("x", 0, 1)
	_, err = s.CreateQuestion(ctx, se.quiz, bad)
	require.ErrorIs(t, err, ErrOptionCount)
	bad = mcq("x", 0, 3)
	bad.Options[0].IsCorrect = false
	_, err = s.CreateQuestion(ctx, se.quiz, bad)
	require.ErrorIs(t, err, ErrNoCorrect)
	tl := 2
	bad = mcq("x", 0, 2)
	bad.TimeLimitSec = &tl
	_, err = s.CreateQuestion(ctx, se.quiz, bad)
	require.ErrorIs(t, err, ErrValidation)
	bad = mcq("x", 0, 2)
	bad.Text = nil
	_, err = s.CreateQuestion(ctx, se.quiz, bad)
	require.ErrorIs(t, err, ErrMissingDefaultLocale)
	img := uuid.New()
	bad = mcq("x", 0, 2)
	bad.ImageAssetID = &img
	_, err = s.CreateQuestion(ctx, se.quiz, bad)
	require.Error(t, err)

	// Güncelleme şık kimliklerini korur.
	got, err := s.GetQuestion(ctx, mid.Question.ID)
	require.NoError(t, err)
	up := mcq("güncel", 0, 4)
	for i := range up.Options {
		id := got.Options[i].ID
		up.Options[i].ID = &id
	}
	pts := 25
	up.Points = &pts
	v, err := s.UpdateQuestion(ctx, mid.Question.ID, up)
	require.NoError(t, err)
	assert.Equal(t, 25, v.Question.Points)
	assert.Equal(t, got.Options[0].ID, v.Options[0].ID)
	assert.True(t, v.Options[0].IsCorrect)
	_, err = s.UpdateQuestion(ctx, uuid.New(), up)
	require.ErrorIs(t, err, ErrNotFound)

	// Kopya sonda değil hemen arkada.
	dup, err := s.DuplicateQuestion(ctx, mid.Question.ID)
	require.NoError(t, err)
	assert.Equal(t, v.Question.Text, dup.Question.Text)
	list, err = s.ListQuestions(ctx, se.quiz)
	require.NoError(t, err)
	require.Len(t, list, 4)
	assert.Equal(t, dup.Question.ID, list[2].Question.ID)

	// Sıralama: tam permütasyon gerekir.
	ids := []uuid.UUID{list[3].Question.ID, list[2].Question.ID, list[1].Question.ID, list[0].Question.ID}
	re, err := s.ReorderQuestions(ctx, se.quiz, ids)
	require.NoError(t, err)
	assert.Equal(t, ids[0], re[0].Question.ID)
	_, err = s.ReorderQuestions(ctx, se.quiz, ids[:3])
	require.ErrorIs(t, err, ErrOrderMismatch)

	require.NoError(t, s.DeleteQuestion(ctx, dup.Question.ID))
	require.ErrorIs(t, s.DeleteQuestion(ctx, dup.Question.ID), ErrNotFound)
	_, err = s.GetQuestion(ctx, dup.Question.ID)
	require.ErrorIs(t, err, ErrNotFound)
}

func TestCompetitionTeamCRUD(t *testing.T) {
	se := newStudioEnv(t, 1, 2)
	ctx := se.ctx
	s := se.studio
	assert.Equal(t, "team-1", se.teams[0].Color)
	assert.Equal(t, "team-2", se.teams[1].Color)
	require.Len(t, se.teams[0].JoinCode, 8)

	// Renk tek başına tekrar edebilir; aynı (renk, şekil, dolgu) üçlüsü reddedilir.
	taken, circle, solid := "team-1", "circle", "solid"
	_, err := s.CreateCompetitionTeam(ctx, se.competition, TeamInput{Name: tx("C", ""), Color: &taken, Shape: &circle, Fill: &solid})
	require.ErrorIs(t, err, ErrTeamIdentityTaken)
	sameColor, err := s.CreateCompetitionTeam(ctx, se.competition, TeamInput{Name: tx("D", ""), Color: &taken})
	require.NoError(t, err)
	assert.Equal(t, "team-1", sameColor.Color)
	require.NoError(t, s.DeleteCompetitionTeam(ctx, sameColor.ID))
	badColor := "red"
	_, err = s.CreateCompetitionTeam(ctx, se.competition, TeamInput{Name: tx("C", ""), Color: &badColor})
	require.ErrorIs(t, err, ErrValidation)
	_, err = s.CreateCompetitionTeam(ctx, se.competition, TeamInput{Name: tx("", "")})
	require.ErrorIs(t, err, ErrMissingDefaultLocale)
	_, err = s.CreateCompetitionTeam(ctx, uuid.New(), TeamInput{Name: tx("C", "")})
	require.ErrorIs(t, err, ErrNotFound)

	name := tx("Yeni ad", "New name")
	ring := "ring"
	p, err := s.PatchCompetitionTeam(ctx, se.teams[0].ID, TeamPatch{Name: &name, Fill: &ring})
	require.NoError(t, err)
	assert.Equal(t, "Yeni ad", p.Name["tr"])
	assert.Equal(t, "ring", p.Fill)
	c2, square, solid2 := "team-2", "square", "solid"
	_, err = s.PatchCompetitionTeam(ctx, se.teams[0].ID, TeamPatch{Color: &c2, Shape: &square, Fill: &solid2})
	require.ErrorIs(t, err, ErrTeamIdentityTaken)
	_, err = s.PatchCompetitionTeam(ctx, uuid.New(), TeamPatch{Name: &name})
	require.ErrorIs(t, err, ErrNotFound)
	got, err := s.GetCompetitionTeam(ctx, se.teams[0].ID)
	require.NoError(t, err)
	assert.Equal(t, "ring", got.Fill)

	list, err := s.ListCompetitionTeams(ctx, se.competition)
	require.NoError(t, err)
	require.Len(t, list, 2)
	re, err := s.ReorderCompetitionTeams(ctx, se.competition, []uuid.UUID{list[1].ID, list[0].ID})
	require.NoError(t, err)
	assert.Equal(t, list[1].ID, re[0].ID)
	_, err = s.ReorderCompetitionTeams(ctx, se.competition, []uuid.UUID{list[1].ID})
	require.ErrorIs(t, err, ErrOrderMismatch)

	// Kod döndürme: eski kod geçersizleşir.
	old := se.teams[1].JoinCode
	code, err := s.RotateCode(ctx, se.teams[1].ID)
	require.NoError(t, err)
	assert.NotEqual(t, old, code)
	_, err = se.access.Join(ctx, old, "")
	require.ErrorIs(t, err, ErrInvalidCode)
	_, err = s.RotateCode(ctx, uuid.New())
	require.ErrorIs(t, err, ErrNotFound)

	require.NoError(t, s.DeleteCompetitionTeam(ctx, se.teams[1].ID))
	require.ErrorIs(t, s.DeleteCompetitionTeam(ctx, se.teams[1].ID), ErrNotFound)
}

// TestGameTeamOps: host'un açık hazır grup oyununa grup eklemesi/çıkarması ve etap grup listesi.
func TestGameTeamOps(t *testing.T) {
	se := newStudioEnv(t, 2, 3)
	ctx := se.ctx
	res := se.open(OpenGameInput{TeamIDs: []uuid.UUID{se.teams[0].ID, se.teams[1].ID}})
	gid := res.Game.ID
	r := testStore.Repo(ctx)
	stages, err := r.ListStages(gid)
	require.NoError(t, err)
	sid := stages[0].ID

	added, err := se.studio.AddGameTeam(ctx, gid, se.teams[2].ID)
	require.NoError(t, err)
	assert.Equal(t, se.teams[2].ID, *added.CompetitionTeamID)
	_, err = se.studio.AddGameTeam(ctx, gid, se.teams[2].ID)
	require.ErrorIs(t, err, ErrTeamAlreadyInGame)
	_, err = se.studio.AddGameTeam(ctx, gid, uuid.New())
	require.ErrorIs(t, err, ErrValidation)

	views, err := se.studio.ListStageTeams(ctx, gid, sid)
	require.NoError(t, err)
	require.Len(t, views, 3)
	_, err = se.studio.ListStageTeams(ctx, uuid.New(), sid)
	require.ErrorIs(t, err, ErrNotFound)

	// Lobby'de etap listesi yalnızca ekleme yönünde değişir; sıra uygulanır.
	ids := []uuid.UUID{views[2].Team.ID, views[0].Team.ID, views[1].Team.ID}
	set, err := se.studio.SetStageTeams(ctx, gid, sid, ids)
	require.NoError(t, err)
	require.Len(t, set, 3)
	_, err = se.studio.SetStageTeams(ctx, gid, sid, ids[:2])
	require.ErrorIs(t, err, ErrStageNotEditable)
	_, err = se.studio.SetStageTeams(ctx, gid, sid, []uuid.UUID{ids[0], ids[0]})
	require.ErrorIs(t, err, ErrValidation)

	// Geçmişi olmayan grup silinir.
	deleted, err := se.studio.RemoveGameTeam(ctx, gid, views[1].Team.ID, "")
	require.NoError(t, err)
	assert.True(t, deleted)
	_, err = se.studio.RemoveGameTeam(ctx, gid, uuid.New(), "")
	require.ErrorIs(t, err, ErrNotFound)

	// Açık giriş oyununa hazır grup eklenemez.
	so := newStudioEnv(t, 1, 2)
	ro := so.quick()
	_, err = so.studio.AddGameTeam(ctx, ro.Game.ID, so.teams[0].ID)
	require.ErrorIs(t, err, ErrValidation)
}

// TestJoinByCode: hazır grup koduyla katılım (PC §8.10).
func TestJoinByCode(t *testing.T) {
	se := newStudioEnv(t, 1, 3)
	ctx := se.ctx
	code := se.teams[0].JoinCode

	_, err := se.access.Join(ctx, code, "tel")
	require.ErrorIs(t, err, ErrNoOpenGame, "açık oyun yok")
	_, err = se.access.Join(ctx, "kısa", "")
	require.ErrorIs(t, err, ErrInvalidCode)
	_, err = se.access.Join(ctx, "ZZZZZZZZ", "")
	require.ErrorIs(t, err, ErrInvalidCode)

	res := se.open(OpenGameInput{TeamIDs: []uuid.UUID{se.teams[0].ID, se.teams[1].ID}})
	_, err = se.access.Join(ctx, se.teams[2].JoinCode, "")
	require.ErrorIs(t, err, ErrTeamNotInGame)

	disp := strings.ToLower(code[:4] + "-" + code[4:])
	j, err := se.access.Join(ctx, disp, "Ali'nin telefonu")
	require.NoError(t, err)
	assert.Equal(t, res.Game.ID, j.GameID)
	assert.True(t, strings.HasPrefix(j.Token, PrefixPlayer))
	p, err := se.access.AuthenticatePlayer(ctx, j.Token)
	require.NoError(t, err)
	assert.Equal(t, j.Team.ID, p.TeamID)

	// Cihaz sınırı 5.
	for i := 0; i < 4; i++ {
		_, err := se.access.Join(ctx, code, "")
		require.NoError(t, err)
	}
	_, err = se.access.Join(ctx, code, "")
	require.ErrorIs(t, err, ErrTeamDeviceLimit)

	devs, err := se.access.ListDevices(ctx, res.Game.ID, j.Team.ID)
	require.NoError(t, err)
	require.Len(t, devs, 5)
	_, err = se.access.ListDevices(ctx, uuid.New(), j.Team.ID)
	require.ErrorIs(t, err, ErrNotFound)
	require.NoError(t, se.access.RevokeDevice(ctx, res.Game.ID, j.Team.ID, j.DeviceID))
	require.ErrorIs(t, se.access.RevokeDevice(ctx, res.Game.ID, j.Team.ID, j.DeviceID), ErrNotFound)
	_, err = se.access.AuthenticatePlayer(ctx, j.Token)
	require.ErrorIs(t, err, ErrUnauthorized)
	assert.Contains(t, se.rev.snapshot(&se.rev.devices), j.DeviceID)

	// Kod döndürme oyundaki kopyanın tüm cihazlarını düşürür.
	_, err = se.studio.RotateCode(ctx, se.teams[0].ID)
	require.NoError(t, err)
	devs, err = se.access.ListDevices(ctx, res.Game.ID, j.Team.ID)
	require.NoError(t, err)
	assert.Empty(t, devs)
	assert.Contains(t, se.rev.snapshot(&se.rev.teams), j.Team.ID)

	// Oyuncu kendi oturumunu kapatır (teams modunda grup silinmez).
	j2, err := se.access.Join(ctx, se.teams[1].JoinCode, "")
	require.NoError(t, err)
	p2, err := se.access.AuthenticatePlayer(ctx, j2.Token)
	require.NoError(t, err)
	require.NoError(t, se.access.RevokePlayerDevice(ctx, p2))
	_, err = testStore.Repo(ctx).FindTeam(j2.Team.ID)
	require.NoError(t, err)

	for _, bad := range []string{"", "spk_yok", "shk_x"} {
		_, err := se.access.AuthenticatePlayer(ctx, bad)
		require.ErrorIs(t, err, ErrUnauthorized, bad)
	}
	c, ok := NormalizeJoinCode("abcd efgo")
	require.True(t, ok)
	assert.Equal(t, "ABCDEFG0", c)
	_, ok = NormalizeJoinCode("ABCDEFGU")
	assert.False(t, ok, "U alfabede yok")
}

// TestJoinOpen: PIN + grup adıyla açık giriş (PC §3.6, E44–E47).
func TestJoinOpen(t *testing.T) {
	se := newStudioEnv(t, 2, 0)
	ctx := se.ctx
	res := se.quick()
	pin := *res.Game.PIN

	_, err := se.access.JoinOpen(ctx, "999999", "A", "")
	require.ErrorIs(t, err, ErrInvalidPIN)
	_, err = se.access.JoinOpen(ctx, "12", "A", "")
	require.ErrorIs(t, err, ErrInvalidPIN)
	for _, bad := range []string{"", "   ", "satır\nsonu", strings.Repeat("x", 25), "gizli​karakter"} {
		_, err := se.access.JoinOpen(ctx, pin, bad, "")
		require.ErrorIs(t, err, ErrValidation, "%q", bad)
	}
	j, err := se.access.JoinOpen(ctx, pin, "  Kırmızı   Takım ", "tel")
	require.NoError(t, err)
	assert.Equal(t, "Kırmızı Takım", j.Team.Name["tr"])
	assert.Equal(t, "team-1", j.Team.Color)
	_, err = se.access.JoinOpen(ctx, pin, "KIRMIZI TAKIM", "")
	require.ErrorIs(t, err, ErrTeamNameTaken, "Türkçe kurallı büyük/küçük harf eşleşir")
	j2, err := se.access.JoinOpen(ctx, pin, "Mavi", "")
	require.NoError(t, err)
	assert.Equal(t, "team-2", j2.Team.Color)
	assert.Len(t, se.rev.snapshot(&se.rev.presence), 2, "katılım host ve display'e duyurulur")
	assert.Empty(t, se.rev.snapshot(&se.rev.content), "öteki telefonlar tazelenmez")

	// Cihaz kapanınca geçmişi olmayan grup silinir ve ad serbest kalır.
	p, err := se.access.AuthenticatePlayer(ctx, j.Token)
	require.NoError(t, err)
	require.NoError(t, se.access.RevokePlayerDevice(ctx, p))
	_, err = testStore.Repo(ctx).FindTeam(j.Team.ID)
	require.ErrorIs(t, err, repository.ErrNotFound)
	_, err = se.access.JoinOpen(ctx, pin, "Kırmızı Takım", "")
	require.NoError(t, err)

	// Açık giriş grup sınırı (maxOpenTeams); şu an 2 grup var.
	for i := 0; i < maxOpenTeams-2; i++ {
		_, err := se.access.JoinOpen(ctx, pin, "G"+randHex(6), "")
		require.NoError(t, err)
	}
	_, err = se.access.JoinOpen(ctx, pin, "Fazla", "")
	require.ErrorIs(t, err, ErrGameFull)

	// Oturum yoksa (iptal) katılım yok.
	require.NoError(t, se.game.AbortOpenSession(ctx, res.Game.ID, uuid.New(), "ABORT"))
	_, err = se.access.JoinOpen(ctx, pin, "Geç", "")
	require.ErrorIs(t, err, ErrGameNotJoinable)
}

// Çekilmiş gruplar etkin grupları listelerden düşürmez, sınırdan yer kaplamaz; toplam satır yine sınırlıdır.
func TestJoinOpenWithdrawnRows(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	ctx := se.ctx
	res := se.quick()
	pin := *res.Game.PIN
	r := testStore.Repo(ctx)
	s, err := r.FindOpenSession(res.Game.ID)
	require.NoError(t, err)
	fill := func(prefix string, n int) {
		t.Helper()
		now := se.clock.Now()
		require.NoError(t, testStore.InTx(ctx, func(r *repository.Repo) error {
			for i := range n {
				key := fmt.Sprintf("%s%d", prefix, i)
				gt := &models.GameTeam{GameID: res.Game.ID, Name: models.LocalizedText{"tr": key}, NameKey: &key, Color: "team-1", Shape: "circle", Fill: "solid", CreatedAt: now, UpdatedAt: now}
				if err := r.CreateGameTeam(gt); err != nil {
					return err
				}
				if _, err := r.AddStageTeamIfAbsent(s.StageID, gt.ID, models.EntryManual, now); err != nil {
					return err
				}
				st, err := r.FindStageTeam(s.StageID, gt.ID)
				if err != nil {
					return err
				}
				if err := r.UpdateStageTeam(st.ID, map[string]any{"status": models.StageTeamWithdrawn}); err != nil {
					return err
				}
			}
			return nil
		}))
	}
	fill("a", 150)
	j, err := se.access.JoinOpen(ctx, pin, "Yeni", "")
	require.NoError(t, err)
	d, err := se.game.Directory(ctx, res.Game.ID, s.StageID, false, nil)
	require.NoError(t, err)
	assert.True(t, slices.ContainsFunc(d.Teams, func(ti TeamInfo) bool { return ti.ID == j.Team.ID }), "etkin grup listede olmalı")

	fill("b", maxOpenStageRows-151)
	_, err = se.access.JoinOpen(ctx, pin, "Fazla", "")
	require.ErrorIs(t, err, ErrGameFull)
}

// Host katılımı kapatınca PIN ve katılım reddedilir, var olan gruplar kalır; toplu çıkarma geçmişi olmayan
// grubu siler, olanı çeker ve başka oyunun grubunu atlar.
func TestJoinClosedAndBulkRemove(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	ctx := se.ctx
	res := se.quick()
	pin := *res.Game.PIN
	join := func(name string) *JoinResult {
		t.Helper()
		j, err := se.access.JoinOpen(ctx, pin, name, "")
		require.NoError(t, err)
		return j
	}
	a, b, c := join("A"), join("B"), join("C")

	require.NoError(t, se.access.SetJoinClosed(ctx, res.Game.ID, true))
	_, err := se.access.CheckPIN(ctx, pin)
	require.ErrorIs(t, err, ErrJoinClosed)
	_, err = se.access.JoinOpen(ctx, pin, "D", "")
	require.ErrorIs(t, err, ErrJoinClosed)
	_, err = se.access.AuthenticatePlayer(ctx, a.Token)
	require.NoError(t, err, "katılmış grup etkilenmez")

	n, err := se.studio.RemoveGameTeams(ctx, res.Game.ID, []uuid.UUID{a.Team.ID, b.Team.ID, a.Team.ID, uuid.New()})
	require.NoError(t, err)
	assert.Equal(t, 2, n)
	_, err = se.access.AuthenticatePlayer(ctx, a.Token)
	require.ErrorIs(t, err, ErrUnauthorized)
	_, err = se.access.AuthenticatePlayer(ctx, c.Token)
	require.NoError(t, err)
	_, err = se.studio.RemoveGameTeams(ctx, res.Game.ID, nil)
	require.ErrorIs(t, err, ErrValidation)

	se2 := newStudioEnv(t, 1, 0)
	other := se2.quick()
	n, err = se2.studio.RemoveGameTeams(ctx, other.Game.ID, []uuid.UUID{c.Team.ID})
	require.NoError(t, err)
	assert.Zero(t, n, "başka oyunun grubu çıkarılamaz")

	require.NoError(t, se.access.SetJoinClosed(ctx, res.Game.ID, false))
	join("D")
}

// Oyun sürerken çıkan grup sıralamadan düşer, eski adına dönemez ama yeni adla girer; oyun bitince çıkış sıralamayı bozmaz.
func TestLeaveOpenGame(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	ctx := se.ctx
	res := se.quick()
	pin := *res.Game.PIN
	hp := se.hostPrincipal(*res.HostToken)
	r := testStore.Repo(ctx)
	sess, err := r.FindOpenSession(res.Game.ID)
	require.NoError(t, err)
	act := func(action string) {
		t.Helper()
		s, err := r.FindSession(sess.ID)
		require.NoError(t, err)
		_, err = se.game.Act(ctx, ActionRequest{SessionID: sess.ID, Action: action, FromVersion: s.Version, RequestID: uuid.New(),
			Actor: HostActor(hp.SessionID)})
		require.NoError(t, err, action)
	}
	leave := func(j *JoinResult) {
		t.Helper()
		p, err := se.access.AuthenticatePlayer(ctx, j.Token)
		require.NoError(t, err)
		require.NoError(t, se.access.RevokePlayerDevice(ctx, p))
		_, err = se.access.AuthenticatePlayer(ctx, j.Token)
		require.ErrorIs(t, err, ErrUnauthorized)
	}
	ranked := func() []uuid.UUID {
		t.Helper()
		gr, err := se.studio.GameResults(ctx, res.Game.ID)
		require.NoError(t, err)
		var ids []uuid.UUID
		for _, row := range gr.Stages[0].Ranking {
			if row.Status != models.StageTeamWithdrawn {
				ids = append(ids, row.TeamID)
			}
		}
		return ids
	}
	a, err := se.access.JoinOpen(ctx, pin, "A", "")
	require.NoError(t, err)
	b, err := se.access.JoinOpen(ctx, pin, "B", "")
	require.NoError(t, err)
	act(ActionShowQuestion)
	act(ActionStartTimer)
	s, err := r.FindSession(sess.ID)
	require.NoError(t, err)
	sq, err := r.FindSQ(*s.CurrentSQID)
	require.NoError(t, err)
	for _, j := range []*JoinResult{a, b} {
		_, err = se.game.SubmitPlayerAnswer(ctx, PlayerAnswerRequest{SessionID: sess.ID, TeamID: j.Team.ID, DeviceID: j.DeviceID,
			SQID: sq.ID, OptionID: *sq.CorrectOptionID, RequestID: uuid.New()})
		require.NoError(t, err)
	}
	act(ActionReveal)

	leave(a)
	assert.Equal(t, []uuid.UUID{b.Team.ID}, ranked())
	st, err := r.FindStageTeam(sess.StageID, a.Team.ID)
	require.NoError(t, err)
	assert.Equal(t, models.StageTeamWithdrawn, st.Status)
	assert.Nil(t, st.WithdrawnBy, "host çıkarmadı")
	_, err = se.access.JoinOpen(ctx, pin, "a", "")
	require.ErrorIs(t, err, ErrTeamNameTaken)
	_, err = se.access.JoinOpen(ctx, pin, "A2", "")
	require.NoError(t, err)

	act(ActionEndStage)
	act(ActionFinalize)
	leave(b)
	assert.Contains(t, ranked(), b.Team.ID)
}

// TestJoinOpenConcurrentSameName: aynı adla eşzamanlı iki katılımdan yalnızca biri kazanır.
func TestJoinOpenConcurrentSameName(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	res := se.quick()
	errs := make([]error, 4)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, errs[i] = se.access.JoinOpen(se.ctx, *res.Game.PIN, "Aynı Ad", "")
		}(i)
	}
	wg.Wait()
	ok := 0
	for _, err := range errs {
		if err == nil {
			ok++
			continue
		}
		require.ErrorIs(t, err, ErrTeamNameTaken)
	}
	assert.Equal(t, 1, ok)
}

// TestTicketsAndPairing: biletler tek kullanımlık, süreli ve türüne bağlıdır (PC §3.17).
func TestTicketsAndPairing(t *testing.T) {
	se := newStudioEnv(t, 1, 2)
	ctx := se.ctx
	res := se.open(OpenGameInput{})
	hp := se.hostPrincipal(*res.HostToken)
	assert.Equal(t, res.Game.ID, hp.GameID)

	_, err := se.access.CreateTicket(ctx, hp, "bogus", "")
	require.ErrorIs(t, err, ErrValidation)

	// Eşleştirme: tek kullanımlık.
	pt, err := se.access.CreateTicket(ctx, hp, models.TicketHostPair, "yok sayılır")
	require.NoError(t, err)
	assert.True(t, strings.HasPrefix(pt.Ticket, PrefixTicket))
	assert.Equal(t, t0.Add(2*time.Minute), pt.ExpiresAt)
	_, err = se.access.ClaimDisplay(ctx, pt.Ticket)
	require.ErrorIs(t, err, ErrInvalidTicket, "tür uyuşmaz")
	phone, err := se.access.PairHost(ctx, pt.Ticket, "Telefon", Client{IP: "198.51.100.2"})
	require.NoError(t, err)
	_, err = se.access.PairHost(ctx, pt.Ticket, "Telefon", Client{})
	require.ErrorIs(t, err, ErrInvalidTicket, "ikinci kullanım")
	pp := se.hostPrincipal(phone.Token)
	assert.Equal(t, "Telefon", pp.Label)
	hs, err := se.access.ListHostSessions(ctx, res.Game.ID)
	require.NoError(t, err)
	require.Len(t, hs, 2)
	origins := map[string]bool{}
	for _, h := range hs {
		origins[h.Origin] = true
	}
	assert.True(t, origins[models.OriginPairing])

	// Süre dolumu.
	old, err := se.access.CreateTicket(ctx, hp, models.TicketHostPair, "")
	require.NoError(t, err)
	se.clock.Advance(2*time.Minute + time.Second)
	_, err = se.access.PairHost(ctx, old.Ticket, "", Client{})
	require.ErrorIs(t, err, ErrInvalidTicket)
	for _, bad := range []string{"", "stk_yok", "shk_" + randHex(10), "stk_" + strings.Repeat("a", 80)} {
		_, err := se.access.PairHost(ctx, bad, "", Client{})
		require.ErrorIs(t, err, ErrInvalidTicket, bad)
	}

	// Display bileti 5 dk yaşar.
	late, err := se.access.CreateTicket(ctx, hp, models.TicketDisplay, "")
	require.NoError(t, err)
	se.clock.Advance(5*time.Minute + time.Second)
	_, err = se.access.ClaimDisplay(ctx, late.Ticket)
	require.ErrorIs(t, err, ErrInvalidTicket)

	// Display bileti: etiket taşınır; oturum doğrulanır ve iptal edilir.
	dt, err := se.access.CreateTicket(ctx, hp, models.TicketDisplay, "Salon")
	require.NoError(t, err)
	assert.Equal(t, se.clock.Now().Add(5*time.Minute), dt.ExpiresAt)
	d, err := se.access.ClaimDisplay(ctx, dt.Ticket)
	require.NoError(t, err)
	dp, err := se.access.AuthenticateDisplay(ctx, d.Token)
	require.NoError(t, err)
	assert.Equal(t, res.Game.ID, dp.GameID)
	ds, err := se.access.ListDisplaySessions(ctx, res.Game.ID)
	require.NoError(t, err)
	require.Len(t, ds, 1)
	require.NotNil(t, ds[0].Label)
	assert.Equal(t, "Salon", *ds[0].Label)
	_, err = se.access.ClaimDisplay(ctx, dt.Ticket)
	require.ErrorIs(t, err, ErrInvalidTicket)
	require.NoError(t, se.access.RevokeDisplaySession(ctx, res.Game.ID, d.SessionID))
	require.ErrorIs(t, se.access.RevokeDisplaySession(ctx, res.Game.ID, d.SessionID), ErrNotFound)
	_, err = se.access.AuthenticateDisplay(ctx, d.Token)
	require.ErrorIs(t, err, ErrUnauthorized)

	// En çok 5 display: altıncısı en eskisini düşürür.
	for i := 0; i < 6; i++ {
		se.clock.Advance(time.Second)
		tk, err := se.access.CreateTicket(ctx, hp, models.TicketDisplay, "")
		require.NoError(t, err)
		_, err = se.access.ClaimDisplay(ctx, tk.Ticket)
		require.NoError(t, err)
	}
	ds, err = se.access.ListDisplaySessions(ctx, res.Game.ID)
	require.NoError(t, err)
	assert.Len(t, ds, 5)

	// Üreten host oturumu iptal edilince kullanılmamış bilet geçersizleşir.
	tk, err := se.access.CreateTicket(ctx, pp, models.TicketDisplay, "")
	require.NoError(t, err)
	require.NoError(t, se.access.RevokeHostSession(ctx, pp))
	_, err = se.access.ClaimDisplay(ctx, tk.Ticket)
	require.ErrorIs(t, err, ErrInvalidTicket)
	_, err = se.access.AuthenticateHost(ctx, phone.Token)
	require.ErrorIs(t, err, ErrUnauthorized)

	// Admin başka bir host oturumunu kapatır.
	extra, err := se.access.CreateHostSession(ctx, res.Game.ID, "ek", Client{})
	require.NoError(t, err)
	require.NoError(t, se.access.RevokeGameHostSession(ctx, res.Game.ID, extra.SessionID, uuid.Nil))
	require.ErrorIs(t, se.access.RevokeGameHostSession(ctx, res.Game.ID, extra.SessionID, uuid.Nil), ErrNotFound)

	// Oyun bitince telefon bileti üretilmez ve kalanlar geçersizdir; projeksiyon sonucu yine açabilir.
	tk2, err := se.access.CreateTicket(ctx, hp, models.TicketHostPair, "")
	require.NoError(t, err)
	require.NoError(t, se.game.AbortOpenSession(ctx, res.Game.ID, uuid.New(), "ABORT"))
	_, err = se.studio.FinishGame(ctx, res.Game.ID)
	require.NoError(t, err)
	_, err = se.access.CreateTicket(ctx, hp, models.TicketHostPair, "")
	require.ErrorIs(t, err, ErrGameFinished)
	tk, err = se.access.CreateTicket(ctx, hp, models.TicketDisplay, "")
	require.NoError(t, err)
	_, err = se.access.ClaimDisplay(ctx, tk.Ticket)
	require.NoError(t, err)
	_, err = se.access.PairHost(ctx, tk2.Ticket, "", Client{})
	require.ErrorIs(t, err, ErrInvalidTicket)
	_, err = se.access.CreateHostSession(ctx, res.Game.ID, "", Client{})
	require.ErrorIs(t, err, ErrGameFinished)

	// Bitmiş oyunda belirteçler 24 saat daha geçerli, sonra değil.
	_, err = se.access.AuthenticateHost(ctx, *res.HostToken)
	require.NoError(t, err)
	se.clock.Advance(24*time.Hour - time.Minute)
	tk3, err := se.access.CreateTicket(ctx, hp, models.TicketDisplay, "")
	require.NoError(t, err)
	se.clock.Advance(time.Minute + time.Second)
	_, err = se.access.AuthenticateHost(ctx, *res.HostToken)
	require.ErrorIs(t, err, ErrUnauthorized)
	_, err = se.access.CreateTicket(ctx, hp, models.TicketDisplay, "")
	require.ErrorIs(t, err, ErrGameFinished)
	_, err = se.access.ClaimDisplay(ctx, tk3.Ticket)
	require.ErrorIs(t, err, ErrInvalidTicket)
}

// TestHostSessionSliding: 12 saatlik oturum son 1 saatte kayar; mutlak üst sınır 48 saat.
func TestHostSessionSliding(t *testing.T) {
	se := newStudioEnv(t, 1, 2)
	res := se.open(OpenGameInput{})
	tok := *res.HostToken
	for i := 0; i < 4; i++ {
		se.clock.Advance(11*time.Hour + 30*time.Minute)
		_, err := se.access.AuthenticateHost(se.ctx, tok)
		require.NoError(t, err, "kaydırma %d", i)
	}
	// 46. saatte süre 48. saate kayar (mutlak üst sınır); sonrası geçersiz.
	se.clock.Advance(2*time.Hour + time.Second)
	_, err := se.access.AuthenticateHost(se.ctx, tok)
	require.ErrorIs(t, err, ErrUnauthorized)
	for _, bad := range []string{"", "shk_yok", "spk_x"} {
		_, err := se.access.AuthenticateHost(se.ctx, bad)
		require.ErrorIs(t, err, ErrUnauthorized, bad)
		_, err = se.access.AuthenticateDisplay(se.ctx, bad)
		require.ErrorIs(t, err, ErrUnauthorized, bad)
	}
	assert.Equal(t, "host", TokenKind("shk_a"))
	assert.Equal(t, "player", TokenKind("spk_a"))
	assert.Equal(t, "display", TokenKind("sdk_a"))
	assert.Equal(t, "", TokenKind("xyz"))
}

// TestRevokeAllRevokesOpenGameHosts: "tüm oturumları kapat" açık oyunların host oturumlarını da düşürür.
func TestRevokeAllRevokesOpenGameHosts(t *testing.T) {
	se := newStudioEnv(t, 1, 2)
	res := se.open(OpenGameInput{})
	rev := &revRecorder{}
	auth, err := NewAuth(AuthOptions{Store: testStore, Clock: se.clock, Secret: strings.Repeat("s", 32), BcryptCost: 4, Revoker: rev})
	require.NoError(t, err)
	// Başka hesabın "tüm oturumları kapat"ı bu oyunun host'una dokunmaz (S42).
	hash, err := bcrypt.GenerateFromPassword([]byte("parola-2026"), 4)
	require.NoError(t, err)
	other := models.User{Email: "rev-" + randHex(6) + "@x.test", Name: "a", PasswordHash: string(hash), TokenVersion: 1}
	require.NoError(t, testStore.DB().Create(&other).Error)
	require.NoError(t, testStore.DB().Model(&models.User{}).Where("id = ?", testOwner).Update("password_hash", string(hash)).Error)
	_, err = auth.RevokeAll(se.ctx, other.ID, uuid.Nil, "parola-2026")
	require.NoError(t, err)
	_, err = se.access.AuthenticateHost(se.ctx, *res.HostToken)
	require.NoError(t, err)

	tk, err := se.access.CreateTicket(se.ctx, se.hostPrincipal(*res.HostToken), models.TicketDisplay, "")
	require.NoError(t, err)
	screen, err := se.access.ClaimDisplay(se.ctx, tk.Ticket)
	require.NoError(t, err)

	// Yanlış şifre hiçbir şeyi iptal etmez.
	_, err = auth.RevokeAll(se.ctx, testOwner, uuid.Nil, "yanlis")
	require.ErrorIs(t, err, ErrWrongPassword)
	_, err = se.access.AuthenticateHost(se.ctx, *res.HostToken)
	require.NoError(t, err)

	tok, err := auth.RevokeAll(se.ctx, testOwner, uuid.Nil, "parola-2026") // quiz'in sahibi
	require.NoError(t, err)
	assert.NotEmpty(t, tok.Token)
	_, err = se.access.AuthenticateHost(se.ctx, *res.HostToken)
	require.ErrorIs(t, err, ErrUnauthorized)
	hosts := rev.snapshot(&rev.hosts)
	assert.NotEmpty(t, hosts)
	_, err = se.access.AuthenticateDisplay(se.ctx, screen.Token)
	require.ErrorIs(t, err, ErrUnauthorized)
	assert.Contains(t, rev.snapshot(&rev.displays), screen.SessionID)
}

// TestPairedHostFollowsParent: telefon, onu bağlayan bilgisayarla birlikte iptal edilir ve 48 saatlik mutlak
// süreyi yeniden başlatmaz.
func TestPairedHostFollowsParent(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	res := se.quick()
	pair := func(tok string) string {
		tk, err := se.access.CreateTicket(se.ctx, se.hostPrincipal(tok), models.TicketHostPair, "")
		require.NoError(t, err)
		p, err := se.access.PairHost(se.ctx, tk.Ticket, "", Client{})
		require.NoError(t, err)
		return p.Token
	}
	pc := *res.HostToken
	phone := pair(pc)
	second := pair(phone)
	pcID, phoneID, secondID := se.hostPrincipal(pc).SessionID, se.hostPrincipal(phone).SessionID, se.hostPrincipal(second).SessionID

	// Kendisini bağlayan bilgisayarı çıkaran telefon düşmez.
	require.NoError(t, se.access.RevokeGameHostSession(se.ctx, res.Game.ID, pcID, phoneID))
	_, err := se.access.AuthenticateHost(se.ctx, pc)
	require.ErrorIs(t, err, ErrUnauthorized)
	se.hostPrincipal(phone)
	se.hostPrincipal(second)

	require.NoError(t, se.access.RevokeGameHostSession(se.ctx, res.Game.ID, phoneID, uuid.Nil))
	_, err = se.access.AuthenticateHost(se.ctx, second)
	require.ErrorIs(t, err, ErrUnauthorized)
	assert.Subset(t, se.rev.snapshot(&se.rev.hosts), []uuid.UUID{pcID, phoneID, secondID})

	// Zincir 47 saat boyunca her 11 saatte bir yenilense de 48. saatte biter.
	fresh, err := se.access.CreateHostSession(se.ctx, res.Game.ID, "", Client{})
	require.NoError(t, err)
	tok := fresh.Token
	for range 4 {
		se.clock.Advance(11*time.Hour + 30*time.Minute)
		tok = pair(tok)
	}
	se.clock.Advance(2*time.Hour + time.Second)
	_, err = se.access.AuthenticateHost(se.ctx, tok)
	require.ErrorIs(t, err, ErrUnauthorized)
}

// TestPasswordChangeRevokesAllHosts: şifre değişince hesabın bütün host oturumları düşer, biten oyununkiler de.
func TestPasswordChangeRevokesAllHosts(t *testing.T) {
	se := newStudioEnv(t, 1, 2)
	hash, err := bcrypt.GenerateFromPassword([]byte("eski-parola-2026"), 4)
	require.NoError(t, err)
	owner := models.User{Email: "pw-" + randHex(6) + "@x.test", Name: "a", PasswordHash: string(hash), TokenVersion: 1}
	require.NoError(t, testStore.DB().Create(&owner).Error)
	live, done := se.quick(), se.open(OpenGameInput{})
	require.NoError(t, testStore.DB().Model(&models.Quiz{}).Where("id = ?", se.quiz).Update("owner_id", owner.ID).Error)
	require.NoError(t, testStore.DB().Model(&models.Competition{}).Where("id = ?", se.competition).Update("owner_id", owner.ID).Error)
	require.NoError(t, testStore.Repo(se.ctx).FinishGame(done.Game.ID, se.clock.Now()))
	auth, err := NewAuth(AuthOptions{Store: testStore, Clock: se.clock, Secret: strings.Repeat("s", 32), BcryptCost: 4, Revoker: se.rev})
	require.NoError(t, err)

	_, err = auth.ChangePassword(se.ctx, owner.ID, uuid.Nil, "yanlis-parola", "yeni-parola-2026")
	require.ErrorIs(t, err, ErrWrongPassword)
	hosts := []uuid.UUID{se.hostPrincipal(*live.HostToken).SessionID, se.hostPrincipal(*done.HostToken).SessionID}

	_, err = auth.ChangePassword(se.ctx, owner.ID, uuid.Nil, "eski-parola-2026", "yeni-parola-2026")
	require.NoError(t, err)
	for _, tok := range []string{*live.HostToken, *done.HostToken} {
		_, err = se.access.AuthenticateHost(se.ctx, tok)
		require.ErrorIs(t, err, ErrUnauthorized)
	}
	assert.ElementsMatch(t, hosts, se.rev.snapshot(&se.rev.hosts))
}

// TestRevokeAllVsPairHost: iptal ile aynı anda yapılan telefon eşleştirmesi ve display açılışı açık oturum bırakmaz.
func TestRevokeAllVsPairHost(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	auth, err := NewAuth(AuthOptions{Store: testStore, Clock: se.clock, Secret: strings.Repeat("s", 32), BcryptCost: 4})
	require.NoError(t, err)
	hash, err := bcrypt.GenerateFromPassword([]byte("parola-2026"), 4)
	require.NoError(t, err)
	owner := models.User{Email: "race-" + randHex(6) + "@x.test", Name: "a", PasswordHash: string(hash), TokenVersion: 1}
	require.NoError(t, testStore.DB().Create(&owner).Error)
	require.NoError(t, testStore.DB().Model(&models.Quiz{}).Where("id = ?", se.quiz).Update("owner_id", owner.ID).Error)
	for range lockRaceRounds {
		res := se.quick()
		tk, err := se.access.CreateTicket(se.ctx, se.hostPrincipal(*res.HostToken), models.TicketHostPair, "")
		require.NoError(t, err)
		dt, err := se.access.CreateTicket(se.ctx, se.hostPrincipal(*res.HostToken), models.TicketDisplay, "")
		require.NoError(t, err)
		var wg sync.WaitGroup
		var pairErr, claimErr, revErr error
		wg.Go(func() { _, claimErr = se.access.ClaimDisplay(se.ctx, dt.Ticket) })
		wg.Go(func() { _, pairErr = se.access.PairHost(se.ctx, tk.Ticket, "", Client{}) })
		wg.Go(func() { _, revErr = auth.RevokeAll(se.ctx, owner.ID, uuid.Nil, "parola-2026") })
		wg.Wait()
		require.NoError(t, revErr)
		require.True(t, allowedCode(pairErr, ErrInvalidTicket.Code), "%v", pairErr)
		active, err := testStore.Repo(se.ctx).ListActiveHostSessions(res.Game.ID, se.clock.Now())
		require.NoError(t, err)
		require.Empty(t, active)
		require.True(t, allowedCode(claimErr, ErrInvalidTicket.Code), "%v", claimErr)
		screens, err := testStore.Repo(se.ctx).ListActiveDisplaySessions(res.Game.ID)
		require.NoError(t, err)
		require.Empty(t, screens)
		require.NoError(t, testStore.Repo(se.ctx).FinishGame(res.Game.ID, se.clock.Now()))
	}
}

func TestImportExportResults(t *testing.T) {
	se := newStudioEnv(t, 0, 2)
	ctx := se.ctx
	tmpl := []byte("text_tr,option1_tr,option2_tr,correct\nS1,A,B,1\nS2,A,B,B\n")
	prev, err := se.studio.ImportQuestions(ctx, se.quiz, tmpl, false)
	require.NoError(t, err)
	assert.Equal(t, 2, prev.ValidCount)
	assert.Zero(t, prev.ErrorCount)
	assert.Empty(t, prev.Imported)
	n, err := testStore.Repo(ctx).CountQuizQuestions(se.quiz)
	require.NoError(t, err)
	assert.Zero(t, n, "önizleme yazmaz")

	done, err := se.studio.ImportQuestions(ctx, se.quiz, tmpl, true)
	require.NoError(t, err)
	require.Len(t, done.Imported, 2)
	bad := []byte("text_tr,correct\n,Z\n")
	br, err := se.studio.ImportQuestions(ctx, se.quiz, bad, true)
	require.NoError(t, err)
	assert.Positive(t, br.ErrorCount)
	_, err = se.studio.ImportQuestions(ctx, uuid.New(), tmpl, false)
	require.ErrorIs(t, err, ErrNotFound)

	// Bir soru oynanır; sonuçlar.
	res := se.open(OpenGameInput{})
	hp := se.hostPrincipal(*res.HostToken)
	sess, err := testStore.Repo(ctx).FindOpenSession(res.Game.ID)
	require.NoError(t, err)
	act := func(action string) {
		t.Helper()
		s, err := testStore.Repo(ctx).FindSession(sess.ID)
		require.NoError(t, err)
		ar, err := se.game.Act(ctx, ActionRequest{SessionID: sess.ID, Action: action, FromVersion: s.Version, RequestID: uuid.New(),
			Actor: HostActor(hp.SessionID)})
		require.NoError(t, err, action)
		require.True(t, ar.Applied)
	}
	act(ActionShowQuestion)
	act(ActionStartTimer)
	j, err := se.access.Join(ctx, se.teams[0].JoinCode, "")
	require.NoError(t, err)
	s, err := testStore.Repo(ctx).FindSession(sess.ID)
	require.NoError(t, err)
	sq, err := testStore.Repo(ctx).FindSQ(*s.CurrentSQID)
	require.NoError(t, err)
	_, err = se.game.SubmitPlayerAnswer(ctx, PlayerAnswerRequest{SessionID: sess.ID, TeamID: j.Team.ID, DeviceID: j.DeviceID,
		SQID: sq.ID, OptionID: *sq.CorrectOptionID, RequestID: uuid.New()})
	require.NoError(t, err)
	act(ActionReveal)

	gr, err := se.studio.GameResults(ctx, res.Game.ID)
	require.NoError(t, err)
	require.Len(t, gr.Stages, 1)
	require.NotEmpty(t, gr.Stages[0].Ranking)
	assert.Equal(t, 10, gr.Stages[0].Ranking[0].Total)
	_, err = se.studio.GameResults(ctx, uuid.New())
	require.ErrorIs(t, err, ErrNotFound)
}

func TestGameOpenErrorMessage(t *testing.T) {
	e := &GameOpenError{GameID: uuid.New()}
	assert.Equal(t, "game_open", Code(e))
	assert.True(t, errors.Is(e, ErrGameOpen))
}

// TestTwoControllersRace: PC ve eşleştirilmiş telefon aynı sürümle aynı anda eylem gönderir; tam biri
// uygulanır, diğeri applied=false ya da version_conflict alır (PC §3.15, E8).
func TestTwoControllersRace(t *testing.T) {
	se := newStudioEnv(t, 2, 2)
	res := se.open(OpenGameInput{})
	pc := se.hostPrincipal(*res.HostToken)
	tk, err := se.access.CreateTicket(se.ctx, pc, models.TicketHostPair, "")
	require.NoError(t, err)
	ph, err := se.access.PairHost(se.ctx, tk.Ticket, "Telefon", Client{})
	require.NoError(t, err)
	phone := se.hostPrincipal(ph.Token)
	sess, err := testStore.Repo(se.ctx).FindOpenSession(res.Game.ID)
	require.NoError(t, err)

	for _, action := range []string{ActionShowQuestion, ActionStartTimer} {
		s, err := testStore.Repo(se.ctx).FindSession(sess.ID)
		require.NoError(t, err)
		results := make([]*ActionResult, 2)
		errs := make([]error, 2)
		var wg sync.WaitGroup
		for i, p := range []*HostPrincipal{pc, phone} {
			wg.Add(1)
			go func(i int, p *HostPrincipal) {
				defer wg.Done()
				results[i], errs[i] = se.game.Act(se.ctx, ActionRequest{SessionID: sess.ID, Action: action, FromVersion: s.Version,
					RequestID: uuid.New(), Actor: HostActor(p.SessionID)})
			}(i, p)
		}
		wg.Wait()
		applied := 0
		for i := range errs {
			if errs[i] != nil {
				require.ErrorIs(t, errs[i], ErrVersionConflict, action)
				continue
			}
			if results[i].Applied {
				applied++
			}
		}
		assert.Equal(t, 1, applied, action)
	}
	hv, err := se.game.HostState(se.ctx, sess.ID)
	require.NoError(t, err)
	assert.Equal(t, models.StatusAnswering, hv.Session.Status)
}

// Eşitlik havuzu (PC §3.8): yarışmanın eşitlik quiz'i oyun açılışında etapsız kopyalanır; etap
// soruları ve slayt bağları etkilenmez. Quiz hem etapta hem havuzda kullanılabilir.
func TestOpenGameCopiesTiebreakPool(t *testing.T) {
	se := newStudioEnv(t, 3, 3)
	ctx := se.ctx
	r := testStore.Repo(ctx)
	tb := se.quiz
	_, err := se.studio.PatchCompetition(ctx, se.competition, CompetitionInput{TiebreakQuizID: Opt[*uuid.UUID]{Set: true, Val: &tb}})
	require.NoError(t, err)
	res := se.open(OpenGameInput{})
	stages, err := r.ListStages(res.Game.ID)
	require.NoError(t, err)
	staged, err := r.ListGameQuestions(stages[0].ID)
	require.NoError(t, err)
	assert.Len(t, staged, 3, "havuz etap sorusu sayılmaz")

	var pool []models.GameQuestion
	require.NoError(t, testStore.DB().Where("game_id = ? AND stage_id IS NULL", res.Game.ID).Order("position").Find(&pool).Error)
	require.Len(t, pool, len(se.qs))
	for i, gq := range pool {
		assert.Equal(t, int16(i), gq.Position)
		require.NotNil(t, gq.SourceQuestionID)
		assert.Equal(t, se.qs[i].Question.ID, *gq.SourceQuestionID)
		assert.NotEqual(t, staged[i].ID, gq.ID)
		opts, err := r.ListGameOptions(gq.ID)
		require.NoError(t, err)
		assert.Len(t, opts, len(se.qs[i].Options))
	}
}

// TestQuizCards: liste kartı ilk soruyu, tema ve eksik sayısını, ilk sayfa da son açık oyunu taşır.
func TestQuizCards(t *testing.T) {
	se := newStudioEnv(t, 3, 0)
	ctx := se.ctx
	th := se.newTheme()
	err := se.setThemes([]uuid.UUID{se.qs[1].Question.ID, se.qs[2].Question.ID}, &th)
	require.NoError(t, err)
	q, err := se.studio.GetQuiz(ctx, se.quiz)
	require.NoError(t, err)
	title := q.Row.Title["tr"]
	card := func(search string) (*QuizPage, QuizCard) {
		p, err := se.studio.ListQuizzes(ctx, testOwner, search, 0, "")
		require.NoError(t, err)
		for _, c := range p.Items {
			if c.ID == se.quiz {
				return p, c
			}
		}
		t.Fatal("quiz listede yok")
		return nil, QuizCard{}
	}
	_, c := card(title)
	require.NotNil(t, c.First)
	assert.Equal(t, se.qs[0].Question.Text, c.First.Text)
	assert.NotEmpty(t, c.First.Options)
	assert.Equal(t, 2, c.ThemeCount)
	assert.Zero(t, c.IncompleteCount)

	// Aynı sorunun metni ve şıkkı birlikte boşsa tek eksik soru sayılır.
	db := testStore.DB()
	qid := se.qs[1].Question.ID
	require.NoError(t, db.Model(&models.Question{}).Where("id = ?", qid).Update("text", models.LocalizedText{"en": "x"}).Error)
	require.NoError(t, db.Model(&models.Option{}).Where("question_id = ?", qid).Update("text", models.LocalizedText{"en": "x"}).Error)
	_, c = card(title)
	assert.Equal(t, 1, c.IncompleteCount)

	require.NoError(t, db.Model(&models.Question{}).Where("id = ?", qid).Update("text", tx("x", "x")).Error)
	require.NoError(t, db.Model(&models.Option{}).Where("question_id = ?", qid).Update("text", tx("x", "x")).Error)
	se.clock.Advance(1000 * time.Hour) // testOwner'ın öteki testlerde açık kalan oyunlarından yeni olsun
	se.quick()
	p, err := se.studio.ListQuizzes(ctx, testOwner, "", 1, "")
	require.NoError(t, err)
	require.NotNil(t, p.Resume)
	assert.Equal(t, se.quiz, p.Resume.Card.ID)
	assert.Zero(t, p.Resume.Game.Question)
	p, _ = card(title)
	assert.Nil(t, p.Resume, "aramada şerit gelmez")
}

// TestQuizCardsMatchReadiness: listedeki eksik sayısı SQL'de sayılır; readiness'in kuralıyla aynı kalmalıdır.
func TestQuizCardsMatchReadiness(t *testing.T) {
	se := newStudioEnv(t, 7, 0)
	db := testStore.DB()
	set := func(i int, col string, v any) {
		t.Helper()
		require.NoError(t, db.Model(&models.Question{}).Where("id = ?", se.qs[i].Question.ID).Update(col, v).Error)
	}
	onlyEN := models.LocalizedText{"en": "x"}
	set(1, "text", gorm.Expr("?::jsonb", `{"tr":" \t"}`))
	set(2, "passage", onlyEN)
	set(3, "explanation", onlyEN)
	set(4, "passage", gorm.Expr("'{}'::jsonb")) // boş metin eksik sayılmaz
	require.NoError(t, db.Model(&models.Option{}).Where("question_id = ? AND position = 1", se.qs[5].Question.ID).Update("text", onlyEN).Error)
	require.NoError(t, db.Create(&models.QuestionEntry{QuestionID: se.qs[6].Question.ID, EntryContent: models.EntryContent{Text: onlyEN}}).Error)

	rd, err := se.studio.Readiness(se.ctx, se.quiz)
	require.NoError(t, err)
	assert.Len(t, rd.Problems, 5)
	row, err := testStore.Repo(se.ctx).FindQuizRow(se.quiz)
	require.NoError(t, err)
	cards, err := quizCards(testStore.Repo(se.ctx), []repository.QuizListRow{*row})
	require.NoError(t, err)
	assert.Equal(t, 5, cards[0].IncompleteCount)
	assert.Equal(t, 1, cards[0].ThemeCount)
}
