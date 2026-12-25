package services

import (
	"errors"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

var allStatuses = []string{models.StatusLobby, models.StatusQuestionShown, models.StatusSlideShown, models.StatusAnswering, models.StatusPaused,
	models.StatusLocked, models.StatusRevealed, models.StatusScoreboard, models.StatusStageResults, models.StatusFinished, models.StatusAborted}

// PC §4.3 geçiş tablosu, testte bağımsız olarak yazılmıştır (kaynak durumlar → hedef; "" = aynı).
var expectedTable = map[string]struct {
	from   []string
	target string
}{
	ActionShowQuestion:   {[]string{"lobby", "revealed", "scoreboard", "slide_shown"}, "question_shown"},
	ActionShowSlide:      {[]string{"lobby", "revealed", "scoreboard", "slide_shown"}, "slide_shown"},
	ActionStartTimer:     {[]string{"question_shown"}, "answering"},
	ActionPause:          {[]string{"answering"}, "paused"},
	ActionResume:         {[]string{"paused"}, "answering"},
	ActionAddTime:        {[]string{"answering", "paused"}, ""},
	ActionClose:          {[]string{"answering", "paused"}, "locked"},
	ActionReopen:         {[]string{"locked"}, "answering"},
	ActionReveal:         {[]string{"answering", "paused", "locked"}, "revealed"},
	ActionShowScoreboard: {[]string{"revealed"}, "scoreboard"},
	// revealed'dan skip yalnız yarıdaki oylamada geçerlidir: versus_flow_test.go.
	ActionSkip:                {[]string{"question_shown", "answering", "paused", "locked"}, "scoreboard"},
	ActionVoidQuestion:        {[]string{"revealed", "scoreboard", "stage_results"}, ""},
	ActionRekey:               {[]string{"revealed", "scoreboard", "stage_results"}, ""},
	ActionSetLocale:           {[]string{"lobby", "question_shown", "slide_shown", "revealed", "scoreboard", "stage_results"}, ""},
	ActionSetPlayersEnabled:   {[]string{"lobby", "slide_shown", "revealed", "scoreboard"}, ""},
	ActionSetVideoPlaying:     {[]string{"question_shown", "slide_shown", "answering", "paused", "locked", "revealed"}, ""},
	ActionSetAudioPlaying:     {[]string{"question_shown", "answering", "paused", "locked", "revealed"}, ""},
	ActionSetOptionsWithTimer: {nonTerminal, ""},
	ActionSetZoom:             {[]string{"question_shown", "slide_shown", "answering", "paused", "locked", "revealed"}, ""},
	ActionSetFinalView:        {[]string{"finished"}, ""},
	ActionSetGrandFinal:       {nonTerminal, ""},
	ActionEndStage:            {[]string{"revealed", "scoreboard", "slide_shown"}, "stage_results"},
	ActionReopenStage:         {[]string{"stage_results"}, "scoreboard"},
	ActionFinalize:            {[]string{"stage_results"}, "finished"},
	ActionStartTiebreak:       {[]string{"stage_results"}, "question_shown"},
	ActionAbort:               {[]string{"lobby", "question_shown", "slide_shown", "answering", "paused", "locked", "revealed", "scoreboard", "stage_results"}, "aborted"},
	// Hedef seçeneğe bağlıdır; sonuçlu bitiş finish_test.go'dadır.
	ActionFinishGame: {[]string{"lobby", "question_shown", "slide_shown", "answering", "paused", "locked", "revealed", "scoreboard", "stage_results"}, "aborted"},
}

func TestTransitionTableComplete(t *testing.T) {
	// "O mu bu mu" eylemleri kendi ortamını ister: versus_flow_test.go.
	require.ElementsMatch(t, Actions(), append(keys(expectedTable), ActionNextMatch, ActionResolveTie))
}

func keys[V any](m map[string]V) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}

// TestTransitionTable her (durum, eylem) çiftini dener: geçerli olanlar uygulanır, hedef duruma
// gider, sürüm artar ve request_id'li SessionTransition yazılır; geçersizler 409 invalid_transition.
func TestTransitionTable(t *testing.T) {
	for action, exp := range expectedTable {
		for _, status := range allStatuses {
			t.Run(action+"/from_"+status, func(t *testing.T) {
				e := newEnv(t, envOpts{slides: true})
				e.driveTo(status)
				if action == ActionSetVideoPlaying {
					require.NoError(t, e.db.Exec(`UPDATE game_questions SET video_id = 'dQw4w9WgXcQ' WHERE game_id = ?`, e.game.ID).Error)
					require.NoError(t, e.db.Exec(`UPDATE game_slides SET video_id = 'dQw4w9WgXcQ' WHERE game_id = ?`, e.game.ID).Error)
				}
				if action == ActionSetAudioPlaying {
					e.addAudio(t)
				}
				before := e.session()
				req := e.request(action)
				res, err := e.g.Act(e.ctx, req)
				if !contains(exp.from, status) {
					want := ErrInvalidTransition
					if action == ActionSetLocale && (status == "answering" || status == "paused" || status == "locked") {
						want = ErrNotAllowedDuringAnswer
					}
					require.ErrorIs(t, err, want)
					after := e.session()
					require.Equal(t, before.Version, after.Version, "geçersiz geçiş sürümü değiştirmemeli")
					require.Equal(t, before.Status, after.Status)
					return
				}
				if action == ActionStartTiebreak {
					require.ErrorIs(t, err, ErrNoTiebreakQuestions, "bu ortamda eşitlik havuzu yok; geçerli yol tiebreak_test.go'da")
					return
				}
				require.NoError(t, err)
				require.True(t, res.Applied)
				target := exp.target
				if target == "" {
					target = status
				}
				after := e.session()
				require.Equal(t, target, after.Status)
				require.Greater(t, after.Version, before.Version)
				require.Equal(t, after.Version, res.Session.Version)
				tr, err := testStore.Repo(e.ctx).FindTransitionByRequest(e.sid, req.RequestID)
				require.NoError(t, err)
				require.Equal(t, action, tr.Action)
				require.Equal(t, target, tr.ToStatus)
				require.Equal(t, after.Version, tr.VersionAfter)
			})
		}
	}
}

func TestIdempotentReplay(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	e.must(ActionShowQuestion)
	req := e.request(ActionStartTimer)
	first, err := e.g.Act(e.ctx, req)
	require.NoError(t, err)
	require.False(t, first.Replayed)
	e.clock.Advance(2 * time.Second)
	second, err := e.g.Act(e.ctx, req) // aynı request_id, artık eski from_version
	require.NoError(t, err)
	require.True(t, second.Replayed)
	require.Equal(t, first.Session.Version, second.Session.Version)
	require.True(t, first.Session.DeadlineAt.Equal(*second.Session.DeadlineAt), "eylem yeniden uygulanmamalı")
	var n int64
	require.NoError(t, e.db.Model(&models.SessionTransition{}).Where("session_id = ? AND action = ?", e.sid, ActionStartTimer).Count(&n).Error)
	require.EqualValues(t, 1, n)

	// Aynı request_id başka eylemle: request_id_reused.
	req.Action = ActionPause
	_, err = e.g.Act(e.ctx, req)
	require.ErrorIs(t, err, ErrRequestIDReused)

	// Biçimsiz request_id ve bilinmeyen eylem.
	_, err = e.act(ActionPause, func(r *ActionRequest) { r.RequestID = uuid.Nil })
	require.ErrorIs(t, err, ErrInvalidRequestID)
	_, err = e.act("dance")
	require.ErrorIs(t, err, ErrUnknownAction)
}

func TestVersionConflict(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	stale := e.session().Version

	// İki host cihazı aynı anda reveal (E8): ikincisi 200 applied=false.
	e.must(ActionReveal)
	res, err := e.act(ActionReveal, func(r *ActionRequest) { r.FromVersion = stale })
	require.NoError(t, err)
	require.False(t, res.Applied)
	require.Equal(t, models.StatusRevealed, res.Session.Status)
	var reveals int64
	require.NoError(t, e.db.Model(&models.SessionTransition{}).Where("session_id = ? AND action = ?", e.sid, ActionReveal).Count(&reveals).Error)
	require.EqualValues(t, 1, reveals, "ikinci reveal yeni geçiş yazmaz")

	// Farklı eylem eski sürümle: version_conflict (reveal sonrası skip).
	_, err = e.act(ActionSkip, func(r *ActionRequest) { r.FromVersion = stale })
	require.ErrorIs(t, err, ErrVersionConflict)

	// Durum değiştirmeyen eylem (set_locale) eski sürümle: version_conflict.
	_, err = e.act(ActionSetLocale, func(r *ActionRequest) { r.FromVersion = stale })
	require.ErrorIs(t, err, ErrVersionConflict)
}

func TestAdminOnlyAbort(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	admin := AdminActor(uuid.New())
	_, err := e.act(ActionShowQuestion, func(r *ActionRequest) { r.Actor = admin })
	require.ErrorIs(t, err, ErrForbidden)
	_, err = e.act(ActionAbort, func(r *ActionRequest) { r.Actor = admin; r.Confirm = "nope" })
	require.ErrorIs(t, err, ErrValidation)
	res, err := e.act(ActionAbort, func(r *ActionRequest) { r.Actor = admin })
	require.NoError(t, err)
	require.Equal(t, models.StatusAborted, res.Session.Status)
	st, err := testStore.Repo(e.ctx).FindStage(e.stages[0].ID)
	require.NoError(t, err)
	require.Equal(t, models.StagePending, st.Status, "abort etabı pending'e döndürür")
	// Etap yeniden açılabilir (E32).
	e.open(0)
}

func TestCreateSessionRules(t *testing.T) {
	e := newEnv(t, envOpts{stages: 2})
	ctx := e.ctx
	req := func(stage int) CreateSessionRequest {
		return CreateSessionRequest{GameID: e.game.ID, StageID: e.stages[stage].ID, RequestID: uuid.New(), HostSessionID: &e.host}
	}
	_, _, err := e.g.CreateSession(ctx, req(1))
	require.ErrorIs(t, err, ErrPreviousStageIncomplete)

	r0 := req(0)
	s, replayed, err := e.g.CreateSession(ctx, r0)
	require.NoError(t, err)
	require.False(t, replayed)
	require.Equal(t, models.StatusLobby, s.Status)
	require.Equal(t, "tr", s.ContentLocale)
	again, replayed, err := e.g.CreateSession(ctx, r0)
	require.NoError(t, err)
	require.True(t, replayed)
	require.Equal(t, s.ID, again.ID)

	_, _, err = e.g.CreateSession(ctx, req(0))
	require.ErrorIs(t, err, ErrSessionOpen)
	// Yetersiz grup ve bitmiş oyun.
	e2 := newEnv(t, envOpts{teams: 1})
	_, _, err = e2.g.CreateSession(ctx, CreateSessionRequest{GameID: e2.game.ID, StageID: e2.stages[0].ID, RequestID: uuid.New()})
	require.ErrorIs(t, err, ErrNotEnoughTeams)
	e3 := newEnv(t, envOpts{})
	require.NoError(t, e3.db.Model(&models.Game{}).Where("id = ?", e3.game.ID).Updates(map[string]any{"status": models.GameFinished, "finished_at": t0}).Error)
	_, _, err = e3.g.CreateSession(ctx, CreateSessionRequest{GameID: e3.game.ID, StageID: e3.stages[0].ID, RequestID: uuid.New()})
	require.ErrorIs(t, err, ErrGameFinished)
	// Etap başka oyunun: not_found (varlık sızdırılmaz).
	_, _, err = e3.g.CreateSession(ctx, CreateSessionRequest{GameID: e2.game.ID, StageID: e3.stages[0].ID, RequestID: uuid.New()})
	require.ErrorIs(t, err, ErrNotFound)
}

func TestShowQuestionSelection(t *testing.T) {
	e := newEnv(t, envOpts{questions: 2})
	e.open(0)
	e.must(ActionShowQuestion)
	q1 := e.currentSQ()
	require.Equal(t, e.qs[0][0].ID, q1.GameQuestionID)
	require.EqualValues(t, 1, q1.Ordinal)
	require.Equal(t, models.ModeBoth, q1.AnswerMode)
	e.must(ActionSkip) // q1 skipped
	e.must(ActionShowQuestion)
	q2 := e.currentSQ()
	require.Equal(t, e.qs[0][1].ID, q2.GameQuestionID)
	e.must(ActionStartTimer)
	e.must(ActionReveal)
	// Gösterilmemiş soru kalmadı → ilk skipped soru aynı satırla yeniden (E40).
	e.must(ActionShowQuestion)
	again := e.currentSQ()
	require.Equal(t, q1.ID, again.ID)
	require.Equal(t, models.SQShown, again.Status)
	require.EqualValues(t, 1, again.Ordinal)
	// Oynanmış soruyu açıkça istemek: question_already_played.
	e.must(ActionStartTimer)
	e.must(ActionReveal)
	_, err := e.act(ActionShowQuestion, func(r *ActionRequest) { r.QuestionID = &e.qs[0][1].ID })
	require.ErrorIs(t, err, ErrQuestionAlreadyPlayed)
	_, err = e.act(ActionShowQuestion)
	require.ErrorIs(t, err, ErrNoQuestionsLeft)
	// players_enabled=false → sonraki soru host modunda.
	e2 := newEnv(t, envOpts{mode: models.ModePlayers})
	e2.open(0)
	e2.must(ActionSetPlayersEnabled, func(r *ActionRequest) { r.Enabled = ptr(false) })
	e2.must(ActionShowQuestion)
	require.Equal(t, models.ModeHost, e2.currentSQ().AnswerMode)
}

func TestEndStageRequiresScoredQuestion(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	e.must(ActionShowQuestion)
	e.must(ActionSkip)
	_, err := e.act(ActionEndStage)
	require.ErrorIs(t, err, ErrNoScoredQuestions)
}

func TestSetLocaleValidation(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	_, err := e.act(ActionSetLocale, func(r *ActionRequest) { r.Locale = "de" })
	require.ErrorIs(t, err, ErrUnsupportedLocale)
	e.must(ActionSetLocale, func(r *ActionRequest) { r.Locale = "en" })
	require.Equal(t, "en", e.session().ContentLocale)
}

func TestErrorCodes(t *testing.T) {
	require.Equal(t, "invalid_transition", Code(ErrInvalidTransition))
	err := error(&AlreadyAnsweredError{OptionID: new(uuid.New())})
	require.True(t, errors.Is(err, ErrAlreadyAnswered))
	require.Equal(t, "already_answered", Code(err))
	require.Equal(t, "", Code(errors.New("x")))
}
