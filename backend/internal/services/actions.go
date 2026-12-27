package services

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/MSheker20/Sorla/backend/internal/services/scoring"
	"github.com/google/uuid"
)

// Host eylem adları (PC §4.3).
const (
	ActionShowQuestion        = "show_question"
	ActionShowSlide           = "show_slide"
	ActionStartTimer          = "start_timer"
	ActionPause               = "pause"
	ActionResume              = "resume"
	ActionAddTime             = "add_time"
	ActionClose               = "close"
	ActionReopen              = "reopen"
	ActionReveal              = "reveal"
	ActionShowScoreboard      = "show_scoreboard"
	ActionSkip                = "skip"
	ActionVoidQuestion        = "void_question"
	ActionRekey               = "rekey"
	ActionSetLocale           = "set_locale"
	ActionSetPlayersEnabled   = "set_players_enabled"
	ActionSetOptionsWithTimer = "set_options_with_timer"
	ActionSetVideoPlaying     = "set_video_playing"
	ActionSetAudioPlaying     = "set_audio_playing"
	ActionSetZoom             = "set_zoom"
	ActionSetFinalView        = "set_final_view"
	ActionSetGrandFinal       = "set_grand_final"
	ActionEndStage            = "end_stage"
	ActionReopenStage         = "reopen_stage"
	ActionFinalize            = "finalize"
	ActionAbort               = "abort"
	ActionFinishGame          = "finish_game"
	ActionStartTiebreak       = "start_tiebreak"
	ActionNextMatch           = "next_match"
	ActionResolveTie          = "resolve_tie"
)

const (
	minExtraSeconds      = 5
	maxExtraSeconds      = 120
	maxExtensionTotalSec = 300
	minPauseRemaining    = 500 * time.Millisecond
	maxReasonRunes       = 200
)

// ActionRequest POST /host/game/:sid/actions/:action gövdesinin servis karşılığı.
type ActionRequest struct {
	SessionID   uuid.UUID
	Action      string
	FromVersion int64
	RequestID   uuid.UUID
	Actor       Actor

	QuestionID      *uuid.UUID // show_question
	SlideID         *uuid.UUID // show_slide (nil: sıradaki)
	Seconds         int        // add_time, reopen
	SQID            *uuid.UUID // void_question, rekey
	CorrectOptionID *uuid.UUID // rekey
	Reason          string     // void_question, rekey
	Locale          string     // set_locale
	Enabled         *bool      // set_players_enabled, set_options_with_timer, set_grand_final
	Playing         *bool      // set_video_playing, set_audio_playing
	Track           *int16     // set_audio_playing: nil hepsi sırayla, 0 soru, 1-6 şık (konum + 1)
	Zoom            string     // set_zoom: none | text | media
	View            string     // set_final_view: curtain | race | third | second | first | podium | hardest | fastest | streak
	Mode            string     // resolve_tie: coin | host | revote
	EntryID         *uuid.UUID // resolve_tie host: kazanan giriş
	Confirm         string     // abort: "ABORT"
	Results         bool       // finish_game: sonuçlar gösterilsin mi
	Discard         bool       // skip: soru yeniden önerilmesin
	Finalize        bool       // end_stage: karar bekleyen eşitlik yoksa aynı işlemde kesinleştir
	// TieResolution finalize'da elle eşitlik kararıdır: ilerleyen gruplar, son etapta birinci(ler); nil = verilmedi.
	TieResolution []uuid.UUID
}

// ActionResult eylem sonucu. Applied=false: sürüm eskiydi ama hedef durum zaten güncel
// (PC §4.4) ya da aynı reveal iki kez puanlanmaya çalışıldı. Replayed: aynı request_id tekrarı.
type ActionResult struct {
	Applied  bool
	Replayed bool
	Session  models.GameSession
	Results  *StageResults // end_stage, finalize
}

type actionSpec struct {
	from   []string
	target string // durum değiştiren eylemlerde hedef; değiştirmeyenlerde boş
	run    func(t *txn) error
	// lockParents: eylem etap/yarışma satırlarını yazar; kilit sırası yarışma → etap → oturum
	// (PC §4.4) için oturumdan ÖNCE yarışma ve etap kilitlenir.
	lockParents bool
}

var nonTerminal = []string{models.StatusLobby, models.StatusQuestionShown, models.StatusSlideShown, models.StatusAnswering, models.StatusPaused,
	models.StatusLocked, models.StatusRevealed, models.StatusScoreboard, models.StatusStageResults}

// actionSpecs PC §4.3 geçiş tablosudur.
var actionSpecs = map[string]actionSpec{
	ActionShowQuestion:        {from: []string{models.StatusLobby, models.StatusRevealed, models.StatusScoreboard, models.StatusSlideShown}, target: models.StatusQuestionShown, run: runShowQuestion},
	ActionShowSlide:           {from: []string{models.StatusLobby, models.StatusRevealed, models.StatusScoreboard, models.StatusSlideShown}, target: models.StatusSlideShown, run: runShowSlide},
	ActionStartTimer:          {from: []string{models.StatusQuestionShown}, target: models.StatusAnswering, run: runStartTimer},
	ActionPause:               {from: []string{models.StatusAnswering}, target: models.StatusPaused, run: runPause},
	ActionResume:              {from: []string{models.StatusPaused}, target: models.StatusAnswering, run: runResume},
	ActionAddTime:             {from: []string{models.StatusAnswering, models.StatusPaused}, run: runAddTime},
	ActionClose:               {from: []string{models.StatusAnswering, models.StatusPaused}, target: models.StatusLocked, run: runClose},
	ActionReopen:              {from: []string{models.StatusLocked}, target: models.StatusAnswering, run: runReopen},
	ActionReveal:              {from: []string{models.StatusAnswering, models.StatusPaused, models.StatusLocked}, target: models.StatusRevealed, run: runReveal},
	ActionShowScoreboard:      {from: []string{models.StatusRevealed}, target: models.StatusScoreboard, run: runShowScoreboard},
	ActionSkip:                {from: []string{models.StatusQuestionShown, models.StatusAnswering, models.StatusPaused, models.StatusLocked, models.StatusRevealed}, target: models.StatusScoreboard, run: runSkip},
	ActionVoidQuestion:        {from: []string{models.StatusRevealed, models.StatusScoreboard, models.StatusStageResults}, run: runVoidQuestion},
	ActionRekey:               {from: []string{models.StatusRevealed, models.StatusScoreboard, models.StatusStageResults}, run: runRekey},
	ActionSetLocale:           {from: []string{models.StatusLobby, models.StatusQuestionShown, models.StatusSlideShown, models.StatusRevealed, models.StatusScoreboard, models.StatusStageResults}, run: runSetLocale},
	ActionSetPlayersEnabled:   {from: []string{models.StatusLobby, models.StatusSlideShown, models.StatusRevealed, models.StatusScoreboard}, run: runSetPlayersEnabled},
	ActionSetOptionsWithTimer: {from: nonTerminal, run: runSetOptionsWithTimer},
	ActionSetVideoPlaying:     {from: []string{models.StatusQuestionShown, models.StatusSlideShown, models.StatusAnswering, models.StatusPaused, models.StatusLocked, models.StatusRevealed}, run: runSetVideoPlaying},
	ActionSetAudioPlaying:     {from: []string{models.StatusQuestionShown, models.StatusAnswering, models.StatusPaused, models.StatusLocked, models.StatusRevealed}, run: runSetAudioPlaying},
	ActionSetZoom:             {from: []string{models.StatusQuestionShown, models.StatusSlideShown, models.StatusAnswering, models.StatusPaused, models.StatusLocked, models.StatusRevealed}, run: runSetZoom},
	ActionSetFinalView:        {from: []string{models.StatusFinished}, run: runSetFinalView},
	ActionSetGrandFinal:       {from: nonTerminal, run: runSetGrandFinal, lockParents: true},
	ActionEndStage:            {from: []string{models.StatusRevealed, models.StatusScoreboard, models.StatusSlideShown}, target: models.StatusStageResults, run: runEndStage, lockParents: true},
	ActionReopenStage:         {from: []string{models.StatusStageResults}, target: models.StatusScoreboard, run: runReopenStage},
	ActionFinalize:            {from: []string{models.StatusStageResults}, target: models.StatusFinished, run: runFinalize, lockParents: true},
	ActionAbort:               {from: nonTerminal, target: models.StatusAborted, run: runAbort, lockParents: true},
	ActionFinishGame:          {from: nonTerminal, run: runFinishGame, lockParents: true},
	ActionStartTiebreak:       {from: []string{models.StatusStageResults}, target: models.StatusQuestionShown, run: runStartTiebreak},
	// "O mu bu mu" (PC §4.3). resolve_tie hedefsizdir: sürüm eşleşmesi zorunlu olsun diye.
	ActionNextMatch:  {from: []string{models.StatusRevealed}, target: models.StatusQuestionShown, run: runNextMatch},
	ActionResolveTie: {from: []string{models.StatusRevealed}, run: runResolveTie},
}

// Actions geçiş tablosundaki eylem adlarını döner.
func Actions() []string {
	out := make([]string, 0, len(actionSpecs))
	for k := range actionSpecs {
		out = append(out, k)
	}
	return out
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

// errScoreReplay aynı reveal'ın puan olayları zaten yazılmışsa döner (PC §6.3 adım 4).
var errScoreReplay = errors.New("score events already written")

// Act bir host (ya da admin ve sistem: yalnızca oturumu kapatma, S01) eylemini uygular. Sıra (PC §4.4):
// tembel kontrol → [lockParents: yarışma, etap FOR NO KEY UPDATE] → oturum FOR UPDATE →
// request_id tekrarı → from_version → kaynak durum → eylem.
func (g *Game) Act(ctx context.Context, req ActionRequest) (*ActionResult, error) {
	if req.RequestID == uuid.Nil {
		return nil, ErrInvalidRequestID
	}
	spec, ok := actionSpecs[req.Action]
	if !ok {
		return nil, ErrUnknownAction
	}
	switch req.Actor.Type {
	case models.ActorHost:
	case models.ActorAdmin:
		// AÇIK SORU: S01 — admin JWT ile yalnızca oturumu kapatan eylemler.
		if req.Action != ActionAbort && req.Action != ActionFinishGame {
			return nil, ErrForbidden
		}
	case models.ActorSystem:
		if req.Action != ActionFinishGame { // 12 saat işlemsiz oyun (PC §4.10)
			return nil, ErrForbidden
		}
	default:
		return nil, ErrForbidden
	}
	if _, err := g.closeIfExpired(ctx, req.SessionID); err != nil {
		return nil, err
	}

	var res *ActionResult
	err := g.store.InTx(ctx, func(r *repository.Repo) error {
		res = nil
		if spec.lockParents {
			if err := lockSessionParents(r, req.SessionID); err != nil {
				return err
			}
		}
		s, err := r.LockSession(req.SessionID)
		if err != nil {
			return mapRepoErr(err)
		}
		if tr, err := r.FindTransitionByRequest(s.ID, req.RequestID); err == nil {
			if tr.Action != req.Action {
				return ErrRequestIDReused
			}
			res = &ActionResult{Applied: true, Replayed: true, Session: *s}
			return nil
		} else if !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		if req.FromVersion != s.Version {
			done := spec.target != "" && spec.target == s.Status
			if done || (req.Action == ActionEndStage && req.Finalize && s.Status == models.StatusFinished) {
				res = &ActionResult{Applied: false, Session: *s}
				return nil
			}
			return ErrVersionConflict
		}
		if !contains(spec.from, s.Status) {
			if req.Action == ActionSetLocale && (s.Status == models.StatusAnswering || s.Status == models.StatusPaused || s.Status == models.StatusLocked) {
				return ErrNotAllowedDuringAnswer
			}
			return ErrInvalidTransition
		}
		t := &txn{g: g, r: r, s: s, actor: req.Actor, now: g.clock.Now(), req: &req}
		if err := spec.run(t); err != nil {
			return err
		}
		if err := r.SaveSessionState(s); err != nil {
			return err
		}
		res = &ActionResult{Applied: true, Session: *s, Results: t.results}
		return nil
	})
	if errors.Is(err, errScoreReplay) {
		s, ferr := g.store.Repo(ctx).FindSession(req.SessionID)
		if ferr != nil {
			return nil, mapRepoErr(ferr)
		}
		return &ActionResult{Applied: false, Session: *s}, nil
	}
	if err != nil {
		return nil, err
	}
	if res.Applied && !res.Replayed {
		g.syncTimer(&res.Session)
		g.notify.SessionChanged(res.Session.ID, res.Session.Rev)
	}
	return res, nil
}

// lockSessionParents oturumun yarışma ve etap satırlarını, oturumdan önce kilitler (PC §4.4 kilit
// sırası: oyun → etap → oturum). game_id/stage_id oturum ömrü boyunca değişmez; bu yüzden
// kilitsiz okuma yeterlidir.
func lockSessionParents(r *repository.Repo, sessionID uuid.UUID) error {
	s, err := r.FindSession(sessionID)
	if err != nil {
		return mapRepoErr(err)
	}
	if _, err := r.LockGame(s.GameID); err != nil {
		return mapRepoErr(err)
	}
	if _, err := r.LockStage(s.StageID); err != nil {
		return mapRepoErr(err)
	}
	return nil
}

func validReason(s string) bool {
	n := utf8.RuneCountInString(s)
	return n >= 1 && n <= maxReasonRunes
}

func validExtra(sec int) bool { return sec >= minExtraSeconds && sec <= maxExtraSeconds }

// effectiveMode PC §4.6.
func effectiveMode(q *models.GameQuestion, st *models.GameStage, c *models.Game, playersEnabled bool) string {
	mode := c.AnswerMode
	if st.AnswerMode != nil {
		mode = *st.AnswerMode
	}
	if q.AnswerMode != nil {
		mode = *q.AnswerMode
	}
	if !playersEnabled {
		mode = models.ModeHost
	}
	return mode
}

func runShowQuestion(t *txn) error {
	if err := blockMidRound(t); err != nil {
		return err
	}
	stage, err := t.r.FindStage(t.s.StageID)
	if err != nil {
		return err
	}
	comp, err := t.r.FindGame(t.s.GameID)
	if err != nil {
		return err
	}
	// İlk soru (lobiden ya da lobiden açılan slayttan): açık girişte en az bir etkin grup gerekir.
	if comp.JoinMode == models.JoinOpen && t.s.CurrentSQID == nil {
		sts, err := t.r.ListStageTeams(t.s.StageID)
		if err != nil {
			return err
		}
		if !slices.ContainsFunc(sts, func(st models.StageTeam) bool { return st.Status == models.StageTeamActive }) {
			return ErrNotEnoughTeams
		}
	}
	questions, err := t.r.ListGameQuestions(t.s.StageID)
	if err != nil {
		return err
	}
	sqs, err := t.r.ListSQs(t.s.ID)
	if err != nil {
		return err
	}
	byQ := make(map[uuid.UUID]*models.SessionQuestion, len(sqs))
	var maxOrd int16
	for i := range sqs {
		byQ[sqs[i].GameQuestionID] = &sqs[i]
		if sqs[i].Ordinal > maxOrd {
			maxOrd = sqs[i].Ordinal
		}
	}
	var q *models.GameQuestion
	var existing *models.SessionQuestion
	if t.req.QuestionID != nil {
		for i := range questions {
			if questions[i].ID == *t.req.QuestionID {
				q = &questions[i]
			}
		}
		if q == nil {
			return ErrNotFound
		}
		if ex := byQ[q.ID]; ex != nil {
			if ex.Status != models.SQSkipped {
				return ErrQuestionAlreadyPlayed
			}
			existing = ex
		}
	} else {
		for i := range questions {
			if byQ[questions[i].ID] == nil {
				q = &questions[i]
				break
			}
		}
		if q == nil {
			for i := range questions {
				if ex := byQ[questions[i].ID]; ex != nil && ex.Status == models.SQSkipped {
					q, existing = &questions[i], ex
					break
				}
			}
		}
		if q == nil {
			return ErrNoQuestionsLeft
		}
	}
	if comp.GrandFinal && t.s.ScoresClosedAt == nil && closesScores(questions, byQ, q) {
		last, err := isLastStage(t.r, stage)
		if err != nil {
			return err
		}
		if last {
			t.s.ScoresClosedAt = &t.now
		}
	}
	return showGameQuestion(t, ActionShowQuestion, q, stage, comp, existing, maxOrd+1, nil)
}

// showGameQuestion soruyu gösterir: doğru şık, mod, puan ve kural dondurulur. tiebreak doluysa
// soru eşitlik turu sorusudur (PC §3.12).
func showGameQuestion(t *txn, action string, q *models.GameQuestion, stage *models.GameStage, comp *models.Game,
	existing *models.SessionQuestion, ordinal int16, tiebreak models.StringArray) error {
	opts, err := t.r.ListGameOptions(q.ID)
	if err != nil {
		return err
	}
	var correct *uuid.UUID
	n := 0
	for i := range opts {
		if opts[i].IsCorrect {
			if correct == nil {
				correct = &opts[i].ID // ilk doğru şık; doğru kümesi game_options.is_correct'tır
			}
			n++
		}
	}
	if n == 0 && q.Type != questiontypes.Numeric && q.Type != questiontypes.Versus {
		return fmt.Errorf("question %s has %d correct options", q.ID, n)
	}
	mode := effectiveMode(q, stage, comp, t.s.PlayersEnabled)
	sq := existing
	if sq == nil {
		sq = &models.SessionQuestion{SessionID: t.s.ID, GameQuestionID: q.ID, Ordinal: ordinal, TiebreakTeamIDs: tiebreak}
	}
	sq.Status = models.SQShown
	sq.AnswerMode = mode
	sq.Points = q.Points
	sq.CorrectOptionID = correct
	sq.ScoringRule = stage.ScoringRule
	sq.ShownAt = t.now
	sq.FirstOpenedAt = nil
	sq.ClosedAt = nil
	sq.RevealedAt = nil
	if existing == nil {
		if err := t.r.CreateSQ(sq); err != nil {
			return fmt.Errorf("create session question: %w", err)
		}
	} else if err := t.r.SaveSQ(sq); err != nil {
		return err
	}
	t.s.CurrentSQID = &sq.ID
	t.s.CurrentMatchID = nil
	if q.Type == questiontypes.Versus {
		if err := enterBracket(t, sq); err != nil {
			return err
		}
	}
	t.s.AnswersOpenAt, t.s.DeadlineAt, t.s.PausedRemainingMS = nil, nil, nil
	t.s.VideoPlaying = q.VideoID != nil && q.VideoAutoplay
	t.s.AudioPlaying, t.s.AudioTrack = !q.AudioManual && hasAudio(q, opts), nil
	t.s.Zoom = models.ZoomNone
	return t.record(action, models.StatusQuestionShown, map[string]any{"question_id": q.ID}, true)
}

// inTiebreakRound geçerli soru eşitlik turu sorusuysa true döner; tur içinde başka soru, slayt ya
// da skor tablosu açılmaz (PC §4.3).
func inTiebreakRound(t *txn) (bool, error) {
	if t.s.CurrentSQID == nil {
		return false, nil
	}
	sq, err := t.currentSQ()
	if err != nil {
		return false, err
	}
	return sq.TiebreakTeamIDs != nil, nil
}

// blockMidRound eşitlik turu ya da yarıdaki oylama sürerken başka içeriğe geçişi reddeder.
func blockMidRound(t *txn) error {
	in, err := inTiebreakRound(t)
	if err != nil {
		return err
	}
	if in {
		return ErrInvalidTransition
	}
	return blockMidVersus(t)
}

// runStartTiebreak eşitlik havuzundan sıradaki soruyu yalnız eşit kümenin cevaplayacağı şekilde
// gösterir (PC §4.3, §6.6).
func runStartTiebreak(t *txn) error {
	stage, err := t.r.FindStage(t.s.StageID)
	if err != nil {
		return err
	}
	comp, err := t.r.FindGame(t.s.GameID)
	if err != nil {
		return err
	}
	res, err := hostResults(t.r, t.s, stage)
	if err != nil {
		return err
	}
	if res.Tie == nil {
		return ErrNoTie
	}
	q, err := t.r.NextPoolQuestion(t.s.GameID)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return ErrNoTiebreakQuestions
		}
		return err
	}
	sqs, err := t.r.ListSQs(t.s.ID)
	if err != nil {
		return err
	}
	var maxOrd int16
	for _, sq := range sqs {
		maxOrd = max(maxOrd, sq.Ordinal)
	}
	ids := make(models.StringArray, len(res.Tie.TeamIDs))
	for i, id := range res.Tie.TeamIDs {
		ids[i] = id.String()
	}
	t.s.TieResolution = nil
	if res.Tie.Final && comp.GrandFinal { // tur sorusu sonuç ekranından çıkar; puanlar kapalı kalmalı
		if err := closeScores(t); err != nil {
			return err
		}
	}
	return showGameQuestion(t, ActionStartTiebreak, q, stage, comp, nil, maxOrd+1, ids)
}

func runStartTimer(t *txn) error {
	sq, err := t.currentSQ()
	if err != nil {
		return err
	}
	q, err := t.r.FindGameQuestion(sq.GameQuestionID)
	if err != nil {
		return err
	}
	now := t.now
	deadline := now.Add(time.Duration(q.TimeLimitSec) * time.Second)
	t.s.AnswersOpenAt, t.s.DeadlineAt, t.s.PausedRemainingMS = &now, &deadline, nil
	if err := setWindow(t, sq, true); err != nil {
		return err
	}
	// Cevap penceresi açılırken büyütme kapanır: metin büyütmesi şıkları gizler, gruplar şıksız kalmasın.
	t.s.Zoom = models.ZoomNone
	return t.record(ActionStartTimer, models.StatusAnswering, nil, true)
}

func runPause(t *txn) error {
	remaining := t.s.DeadlineAt.Sub(t.now)
	if remaining < minPauseRemaining {
		return ErrTooLateToPause
	}
	ms := int(remaining / time.Millisecond)
	t.s.PausedRemainingMS, t.s.DeadlineAt = &ms, nil
	return t.record(ActionPause, models.StatusPaused, map[string]any{"remaining_ms": ms}, true)
}

func runResume(t *txn) error {
	deadline := t.now.Add(time.Duration(*t.s.PausedRemainingMS) * time.Millisecond)
	t.s.DeadlineAt, t.s.PausedRemainingMS = &deadline, nil
	return t.record(ActionResume, models.StatusAnswering, nil, true)
}

// setWindow cevap penceresinin açılıp kapandığını geçerli soruya, versus'ta geçerli eşleşmeye yazar.
// Versus sorusu son eşleşmeye kadar answering kalır (PC §4.3).
func setWindow(t *txn, sq *models.SessionQuestion, open bool) error {
	now := t.now
	if open && sq.FirstOpenedAt == nil {
		sq.FirstOpenedAt = &now
	}
	switch {
	case t.s.CurrentMatchID != nil:
		sq.Status = models.SQAnswering
		status := models.MatchClosed
		fields := map[string]any{"closed_at": now}
		if open {
			status = models.MatchOpen
			fields = map[string]any{"opened_at": now, "closed_at": nil}
		}
		fields["status"] = status
		if err := t.r.UpdateMatch(*t.s.CurrentMatchID, fields); err != nil {
			return err
		}
	case open:
		sq.Status, sq.ClosedAt = models.SQAnswering, nil
	default:
		sq.Status, sq.ClosedAt = models.SQLocked, &now
	}
	return t.r.SaveSQ(sq)
}

// windowID ek süre sınırının anahtarıdır: versus'ta geçerli eşleşme, diğerlerinde oturum sorusu.
func windowID(s *models.GameSession, sq *models.SessionQuestion) uuid.UUID {
	if s.CurrentMatchID != nil {
		return *s.CurrentMatchID
	}
	return sq.ID
}

func extensionParams(t *txn, sq *models.SessionQuestion) map[string]any {
	p := map[string]any{"seconds": t.req.Seconds, "sq_id": sq.ID}
	if t.s.CurrentMatchID != nil {
		p["match_id"] = *t.s.CurrentMatchID
	}
	return p
}

// checkExtension pencerenin toplam ek süresini (add_time + reopen) 300 sn ile sınırlar.
func checkExtension(t *txn, sq *models.SessionQuestion, sec int) error {
	used, err := t.r.SumExtensionSeconds(t.s.ID, windowID(t.s, sq))
	if err != nil {
		return err
	}
	if used+sec > maxExtensionTotalSec {
		return ErrTimeExtensionLimit
	}
	return nil
}

func runAddTime(t *txn) error {
	sec := t.req.Seconds
	if !validExtra(sec) {
		return ErrValidation
	}
	sq, err := t.currentSQ()
	if err != nil {
		return err
	}
	if err := checkExtension(t, sq, sec); err != nil {
		return err
	}
	if t.s.Status == models.StatusAnswering {
		d := t.s.DeadlineAt.Add(time.Duration(sec) * time.Second)
		t.s.DeadlineAt = &d
	} else {
		ms := *t.s.PausedRemainingMS + sec*1000
		t.s.PausedRemainingMS = &ms
	}
	return t.record(ActionAddTime, t.s.Status, extensionParams(t, sq), true)
}

// closeWindow close eyleminin yan etkileri (reveal içinde de kullanılır).
func closeWindow(t *txn, withRequest bool) error {
	sq, err := t.currentSQ()
	if err != nil {
		return err
	}
	now := t.now
	if t.s.Status == models.StatusPaused || t.s.DeadlineAt == nil || t.s.DeadlineAt.After(now) {
		t.s.DeadlineAt = &now
	}
	t.s.PausedRemainingMS = nil
	if err := setWindow(t, sq, false); err != nil {
		return err
	}
	return t.record(ActionClose, models.StatusLocked, nil, withRequest)
}

func runClose(t *txn) error { return closeWindow(t, true) }

func runReopen(t *txn) error {
	sec := t.req.Seconds
	if !validExtra(sec) {
		return ErrValidation
	}
	sq, err := t.currentSQ()
	if err != nil {
		return err
	}
	if sq.RevealedAt != nil {
		return ErrAlreadyRevealed
	}
	if err := checkExtension(t, sq, sec); err != nil {
		return err
	}
	now := t.now
	deadline := now.Add(time.Duration(sec) * time.Second)
	t.s.AnswersOpenAt, t.s.DeadlineAt = &now, &deadline
	if err := setWindow(t, sq, true); err != nil {
		return err
	}
	return t.record(ActionReopen, models.StatusAnswering, extensionParams(t, sq), true)
}

func runReveal(t *txn) error {
	if t.s.Status == models.StatusAnswering || t.s.Status == models.StatusPaused {
		if err := closeWindow(t, false); err != nil {
			return err
		}
	}
	sq, err := t.currentSQ()
	if err != nil {
		return err
	}
	if t.s.CurrentMatchID != nil {
		if err := countMatch(t, sq); err != nil {
			return err
		}
		return t.record(ActionReveal, models.StatusRevealed, nil, true)
	}
	if err := scoreQuestion(t, sq); err != nil {
		return err
	}
	now := t.now
	sq.Status = models.SQRevealed
	sq.RevealedAt = &now
	if err := t.r.SaveSQ(sq); err != nil {
		return err
	}
	return t.record(ActionReveal, models.StatusRevealed, nil, true)
}

// scoreQuestion PC §6.3: scoring_generation += 1, kural çalışır, answer olayları yazılır.
func scoreQuestion(t *txn, sq *models.SessionQuestion) error {
	sq.ScoringGeneration++
	rule, ok := t.g.rules.Get(sq.ScoringRule)
	if !ok {
		return fmt.Errorf("unknown scoring rule %q", sq.ScoringRule)
	}
	answers, err := t.r.ListValidAnswers(sq.ID)
	if err != nil {
		return err
	}
	sts, err := t.r.ListStageTeams(t.s.StageID)
	if err != nil {
		return err
	}
	q, err := t.r.FindGameQuestion(sq.GameQuestionID)
	if err != nil {
		return err
	}
	correct, err := correctOptionIDs(t.r, q.ID)
	if err != nil {
		return err
	}
	in := scoring.Input{QuestionPoints: sq.Points, TimeLimit: time.Duration(q.TimeLimitSec) * time.Second,
		CorrectOptionIDs: correct, CorrectValue: q.CorrectValue, FirstOpenedAt: sq.FirstOpenedAt}
	active := map[uuid.UUID]bool{}
	for _, st := range sts {
		if st.Status == models.StageTeamActive {
			in.Teams = append(in.Teams, st.TeamID)
			active[st.TeamID] = true
		}
	}
	for _, a := range answers {
		if !active[a.TeamID] {
			continue // E15: çekilen grubun cevabı puanlanmaz
		}
		in.Answers = append(in.Answers, scoring.AnswerView{TeamID: a.TeamID, OptionID: a.OptionID, Value: a.NumericValue, Source: a.Source, ResponseMS: a.ResponseMS})
	}
	deltas, err := rule.Score(in)
	if err != nil {
		return fmt.Errorf("scoring rule %s: %w", rule.ID(), err)
	}
	ruleID := rule.ID()
	for _, d := range deltas {
		if d.Points == 0 {
			slog.Error("scoring rule returned zero delta", "rule", ruleID, "session_id", t.s.ID)
			continue
		}
		sqID := sq.ID
		e := &models.ScoreEvent{SessionID: t.s.ID, StageID: t.s.StageID, TeamID: d.TeamID, SQID: &sqID,
			Kind: models.ScoreKindAnswer, Delta: d.Points, RuleID: &ruleID,
			IdempotencyKey: fmt.Sprintf("answer:%s:%s:g%d", sq.ID, d.TeamID, sq.ScoringGeneration),
			ActorType:      models.ActorSystem, CreatedAt: t.now}
		if err := t.r.InsertScoreEvent(e); err != nil {
			if repository.IsUniqueViolation(err, models.ConstraintScoreIdempotency) {
				return errScoreReplay
			}
			return fmt.Errorf("insert score event: %w", err)
		}
	}
	return nil
}

// reverseAnswerEvents sorunun geri alınmamış answer olaylarına reversal yazar.
func reverseAnswerEvents(t *txn, sq *models.SessionQuestion, reason string) error {
	events, err := t.r.ListUnreversedAnswerEvents(sq.ID)
	if err != nil {
		return err
	}
	for _, e := range events {
		if err := t.r.InsertScoreEvent(reversalOf(&e, reason, t.actor, t.now)); err != nil {
			return fmt.Errorf("insert reversal: %w", err)
		}
	}
	return nil
}

func reversalOf(e *models.ScoreEvent, reason string, actor Actor, now time.Time) *models.ScoreEvent {
	id := e.ID
	return &models.ScoreEvent{SessionID: e.SessionID, StageID: e.StageID, TeamID: e.TeamID, SQID: e.SQID,
		Kind: models.ScoreKindReversal, Delta: -e.Delta, ReversesEventID: &id,
		IdempotencyKey: "reversal:" + e.ID.String(), Reason: &reason, ActorType: actor.Type, ActorID: actor.ID, CreatedAt: now}
}

func runShowScoreboard(t *txn) error {
	if err := blockMidRound(t); err != nil {
		return err
	}
	return t.record(ActionShowScoreboard, models.StatusScoreboard, nil, true)
}

func runSkip(t *txn) error {
	sq, err := t.currentSQ()
	if err != nil {
		return err
	}
	if t.s.Status == models.StatusRevealed && !midVersus(t.s, sq) {
		return ErrInvalidTransition // açılmış soru atlanmaz; yalnız yarıdaki oylama bırakılabilir
	}
	if err := leaveBracket(t); err != nil {
		return err
	}
	if _, err := t.r.VoidValidAnswers(sq.ID, t.now, t.hostID(), "question_skipped"); err != nil {
		return err
	}
	sq.Status = models.SQSkipped
	if t.req.Discard {
		sq.Status = models.SQVoided
	}
	if sq.ClosedAt == nil && sq.FirstOpenedAt != nil {
		now := t.now
		sq.ClosedAt = &now
	}
	if err := t.r.SaveSQ(sq); err != nil {
		return err
	}
	t.s.AnswersOpenAt, t.s.DeadlineAt, t.s.PausedRemainingMS = nil, nil, nil
	if sq.TiebreakTeamIDs != nil { // eşitlik sorusu atlanınca sonuçlara dönülür (PC §4.3)
		stage, err := t.r.FindStage(t.s.StageID)
		if err != nil {
			return err
		}
		if t.results, err = hostResults(t.r, t.s, stage); err != nil {
			return err
		}
		return t.record(ActionSkip, models.StatusStageResults, map[string]any{"sq_id": sq.ID, "discard": t.req.Discard}, true)
	}
	return t.record(ActionSkip, models.StatusScoreboard, map[string]any{"sq_id": sq.ID, "discard": t.req.Discard}, true)
}

// revealedSQ parametredeki sq_id'nin bu oturumda revealed bir soru olduğunu doğrular.
func revealedSQ(t *txn) (*models.SessionQuestion, error) {
	if t.req.SQID == nil || !validReason(t.req.Reason) {
		return nil, ErrValidation
	}
	sq, err := t.r.FindSQ(*t.req.SQID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if sq.SessionID != t.s.ID {
		return nil, ErrNotFound
	}
	if sq.Status != models.SQRevealed {
		return nil, ErrValidation
	}
	q, err := t.r.FindGameQuestion(sq.GameQuestionID)
	if err != nil {
		return nil, err
	}
	if q.Type == questiontypes.Versus { // puansız: geri alınacak ya da yeniden puanlanacak bir şey yok
		return nil, ErrValidation
	}
	return sq, nil
}

func runVoidQuestion(t *txn) error {
	sq, err := revealedSQ(t)
	if err != nil {
		return err
	}
	if err := reverseAnswerEvents(t, sq, t.req.Reason); err != nil {
		return err
	}
	sq.Status = models.SQVoided
	if err := t.r.SaveSQ(sq); err != nil {
		return err
	}
	t.s.TieResolution = nil // E41
	return t.record(ActionVoidQuestion, t.s.Status, map[string]any{"sq_id": sq.ID, "reason": t.req.Reason}, true)
}

func runRekey(t *txn) error {
	sq, err := revealedSQ(t)
	if err != nil {
		return err
	}
	if t.req.CorrectOptionID == nil {
		return ErrValidation
	}
	opt, err := t.r.FindGameOption(*t.req.CorrectOptionID)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return ErrOptionNotInQuestion
		}
		return err
	}
	if opt.GameQuestionID != sq.GameQuestionID {
		return ErrOptionNotInQuestion
	}
	// Rekey doğru kümesini tek şıkka indirir; küme zaten yalnız bu şıksa değişiklik yoktur.
	if cur, err := correctOptionIDs(t.r, sq.GameQuestionID); err != nil {
		return err
	} else if len(cur) == 1 && cur[0] == opt.ID {
		return ErrValidation
	}
	if err := reverseAnswerEvents(t, sq, t.req.Reason); err != nil {
		return err
	}
	sq.CorrectOptionID = &opt.ID
	if err := t.r.SetCorrectGameOption(sq.GameQuestionID, opt.ID, t.now); err != nil {
		return err
	}
	if err := scoreQuestion(t, sq); err != nil {
		return err
	}
	if err := t.r.SaveSQ(sq); err != nil {
		return err
	}
	t.s.TieResolution = nil // E41
	// Yeni doğru şık parametrelere yazılmaz (log/denetim yüzeyini dar tutmak için).
	return t.record(ActionRekey, t.s.Status, map[string]any{"sq_id": sq.ID, "reason": t.req.Reason}, true)
}

func runSetLocale(t *txn) error {
	comp, err := t.r.FindGame(t.s.GameID)
	if err != nil {
		return err
	}
	if !comp.ContentLocales.Contains(t.req.Locale) {
		return ErrUnsupportedLocale
	}
	t.s.ContentLocale = t.req.Locale
	return t.record(ActionSetLocale, t.s.Status, map[string]any{"locale": t.req.Locale}, true)
}

// runSetOptionsWithTimer şıkların display'e süreyle birlikte gelmesini açar/kapatır; soru ekrandaysa hemen uygulanır.
func runSetOptionsWithTimer(t *txn) error {
	if t.req.Enabled == nil {
		return ErrValidation
	}
	t.s.OptionsWithTimer = *t.req.Enabled
	if t.s.OptionsWithTimer && t.s.Status == models.StatusQuestionShown && t.s.AudioTrack != nil && *t.s.AudioTrack > 0 {
		t.s.AudioPlaying, t.s.AudioTrack = false, nil // gizlenen şıkkın sesi süre başlayınca kendiliğinden çalmasın
	}
	return t.record(ActionSetOptionsWithTimer, t.s.Status, map[string]any{"enabled": *t.req.Enabled}, true)
}

func runSetPlayersEnabled(t *txn) error {
	if t.req.Enabled == nil {
		return ErrValidation
	}
	t.s.PlayersEnabled = *t.req.Enabled
	return t.record(ActionSetPlayersEnabled, t.s.Status, map[string]any{"enabled": *t.req.Enabled}, true)
}

func runEndStage(t *txn) error {
	if err := blockMidVersus(t); err != nil {
		return err
	}
	res, err := scoredResults(t)
	if err != nil {
		return err
	}
	t.results = res
	if err := t.record(ActionEndStage, models.StatusStageResults, nil, true); err != nil {
		return err
	}
	// Eşitlik kararı host'undur: tek adımda bitirme sonuç ekranında durur.
	if !t.req.Finalize || res.Tie != nil {
		return nil
	}
	return finalizeStage(t, false)
}

// scoredResults etabın o anki sıralamasıdır; hiç soru açılmadıysa sonuç yoktur (E43).
func scoredResults(t *txn) (*StageResults, error) {
	sqs, err := t.r.ListSQs(t.s.ID)
	if err != nil {
		return nil, err
	}
	if !slices.ContainsFunc(sqs, func(sq models.SessionQuestion) bool { return sq.Status == models.SQRevealed }) {
		return nil, ErrNoScoredQuestions
	}
	stage, err := t.r.FindStage(t.s.StageID)
	if err != nil {
		return nil, err
	}
	return hostResults(t.r, t.s, stage)
}

func runReopenStage(t *txn) error {
	sqs, err := t.r.ListSQs(t.s.ID)
	if err != nil {
		return err
	}
	for _, sq := range sqs {
		if sq.TiebreakTeamIDs != nil {
			return ErrTiebreakStarted
		}
	}
	t.s.TieResolution = nil
	return t.record(ActionReopenStage, models.StatusScoreboard, nil, true)
}

// tieResolutionDoc GameSession.tie_resolution şekli (PC §6.6).
type tieResolutionDoc struct {
	AdvancingTeamIDs     []uuid.UUID `json:"advancing_team_ids"`
	DecidedByHostSession *uuid.UUID  `json:"decided_by_host_session"`
	DecidedAt            time.Time   `json:"decided_at"`
}

func runFinalize(t *txn) error { return finalizeStage(t, true) }

// finalizeStage etabı kesinleştirir. withRequest false: request_id aynı işlemdeki end_stage kaydına yazıldı.
func finalizeStage(t *txn, withRequest bool) error {
	stage, err := t.r.LockStage(t.s.StageID)
	if err != nil {
		return err
	}
	res, err := hostResults(t.r, t.s, stage)
	if err != nil {
		return err
	}
	advancing, err := advancingTeams(res, stage.AdvanceCount, t.req.TieResolution)
	if err != nil {
		return err
	}
	if res.Tie != nil && res.Tie.Final {
		if err := validWinners(res.Tie, t.req.TieResolution); err != nil {
			return err
		}
	}
	if res.Tie != nil {
		doc, err := json.Marshal(tieResolutionDoc{AdvancingTeamIDs: t.req.TieResolution, DecidedByHostSession: t.hostID(), DecidedAt: t.now})
		if err != nil {
			return fmt.Errorf("marshal tie resolution: %w", err)
		}
		t.s.TieResolution = doc
		if err := applyWinner(res, stage, t.s); err != nil {
			return err
		}
	}
	adv := map[uuid.UUID]bool{}
	for _, id := range advancing {
		adv[id] = true
	}
	for _, row := range res.Ranking {
		fields := map[string]any{"final_rank": row.Rank, "updated_at": t.now}
		if stage.AdvanceCount != nil {
			if adv[row.TeamID] {
				fields["status"] = models.StageTeamAdvanced
			} else {
				fields["status"] = models.StageTeamEliminated
			}
		}
		if err := t.r.UpdateStageTeam(row.StageTeamID, fields); err != nil {
			return fmt.Errorf("update stage team: %w", err)
		}
	}
	if err := t.r.UpdateStage(stage.ID, map[string]any{"status": models.StageCompleted, "completed_at": t.now, "updated_at": t.now}); err != nil {
		return err
	}
	next, err := t.r.FindStageByPosition(t.s.GameID, stage.Position+1)
	switch {
	case errors.Is(err, repository.ErrNotFound):
		if err := startCeremony(t, res); err != nil {
			return err
		}
		if err := t.r.FinishGame(t.s.GameID, t.now); err != nil {
			return err
		}
	case err != nil:
		return err
	case stage.AdvanceCount != nil:
		if _, err := t.r.LockStage(next.ID); err != nil {
			return err
		}
		for _, id := range advancing {
			if _, err := t.r.AddStageTeamIfAbsent(next.ID, id, models.EntryAdvanced, t.now); err != nil {
				return err
			}
		}
	}
	now := t.now
	t.s.EndedAt = &now
	t.results = res
	return t.record(ActionFinalize, models.StatusFinished, nil, withRequest)
}

func runAbort(t *txn) error {
	if t.req.Confirm != "ABORT" {
		return ErrValidation
	}
	if err := t.r.UpdateStage(t.s.StageID, map[string]any{"status": models.StagePending, "completed_at": nil, "updated_at": t.now}); err != nil {
		return err
	}
	now := t.now
	t.s.EndedAt = &now
	return t.record(ActionAbort, models.StatusAborted, nil, true)
}

// runSetVideoPlaying geçerli sorunun videosunu display'de oynatır/durdurur; video yoksa no_video.
func runSetVideoPlaying(t *txn) error {
	if t.req.Playing == nil {
		return ErrValidation
	}
	if t.s.Status == models.StatusSlideShown {
		sl, err := t.r.FindGameSlide(*t.s.CurrentSlideID)
		if err != nil {
			return mapRepoErr(err)
		}
		if sl.VideoID == nil {
			return ErrNoVideo
		}
		t.s.VideoPlaying = *t.req.Playing
		return t.record(ActionSetVideoPlaying, t.s.Status, map[string]any{"playing": *t.req.Playing}, true)
	}
	sq, err := t.currentSQ()
	if err != nil {
		return err
	}
	q, err := t.r.FindGameQuestion(sq.GameQuestionID)
	if err != nil {
		return mapRepoErr(err)
	}
	if q.VideoID == nil {
		return ErrNoVideo
	}
	t.s.VideoPlaying = *t.req.Playing
	return t.record(ActionSetVideoPlaying, t.s.Status, map[string]any{"playing": *t.req.Playing}, true)
}

// runSetAudioPlaying geçerli sorunun seçilen sesini display'de çalar/durdurur; o ses yoksa ya da şık henüz gizliyse no_audio.
func runSetAudioPlaying(t *txn) error {
	if t.req.Playing == nil {
		return ErrValidation
	}
	sq, err := t.currentSQ()
	if err != nil {
		return err
	}
	q, err := t.r.FindGameQuestion(sq.GameQuestionID)
	if err != nil {
		return mapRepoErr(err)
	}
	opts, err := t.r.ListGameOptions(q.ID)
	if err != nil {
		return err
	}
	if !*t.req.Playing {
		if !hasAudio(q, opts) {
			return ErrNoAudio
		}
		t.s.AudioPlaying = false // AudioTrack kalır: aynı ses kaldığı yerden sürebilir
		return t.record(ActionSetAudioPlaying, t.s.Status, map[string]any{"playing": false}, true)
	}
	if !trackHasAudio(q, opts, t.req.Track, optionsHidden(q, t.s)) {
		return ErrNoAudio
	}
	t.s.AudioPlaying, t.s.AudioTrack = true, t.req.Track
	return t.record(ActionSetAudioPlaying, t.s.Status, map[string]any{"playing": true, "track": t.req.Track}, true)
}

// runSetZoom display'de geçerli sorunun metnini ya da medyasını büyütür; medyasız soruda media no_media.
func runSetZoom(t *txn) error {
	z := t.req.Zoom
	if z != models.ZoomNone && z != models.ZoomText && z != models.ZoomMedia {
		return ErrValidation
	}
	if t.s.Status != models.StatusSlideShown && t.s.CurrentMatchID != nil {
		return ErrValidation // oylamada büyütülecek metin ya da medya yok
	}
	if t.s.Status == models.StatusSlideShown {
		// Ara slaytta yalnız medya büyütülür.
		if z == models.ZoomText {
			return ErrValidation
		}
		if z == models.ZoomMedia {
			sl, err := t.r.FindGameSlide(*t.s.CurrentSlideID)
			if err != nil {
				return mapRepoErr(err)
			}
			if sl.VideoID == nil && sl.ImageAssetID == nil {
				return ErrNoMedia
			}
		}
	} else if z == models.ZoomMedia {
		sq, err := t.currentSQ()
		if err != nil {
			return err
		}
		q, err := t.r.FindGameQuestion(sq.GameQuestionID)
		if err != nil {
			return mapRepoErr(err)
		}
		if q.VideoID == nil && q.ImageAssetID == nil {
			return ErrNoMedia
		}
	}
	t.s.Zoom = z
	return t.record(ActionSetZoom, t.s.Status, map[string]any{"zoom": z}, true)
}

// runShowSlide ara slaytı açar: verilen slayt (etaptaki herhangi biri, yeniden gösterim dahil) ya da
// sıradaki gösterilmemiş slayt (NextSlide). Soru içeriği bu durumda play/display'e gitmez.
func runShowSlide(t *txn) error {
	if err := blockMidRound(t); err != nil {
		return err
	}
	var sl *models.GameSlide
	if t.req.SlideID != nil {
		found, err := t.r.FindGameSlide(*t.req.SlideID)
		if err != nil || found.StageID != t.s.StageID {
			return ErrNotFound
		}
		sl = found
	} else {
		next, err := nextSlide(t.r, t.s)
		if err != nil {
			return err
		}
		if next == nil {
			return ErrNoSlidesLeft
		}
		sl = next
	}
	if err := t.r.MarkSlideShown(&models.SessionSlide{SessionID: t.s.ID, GameSlideID: sl.ID, ShownAt: t.now}); err != nil {
		return err
	}
	t.s.CurrentSlideID = &sl.ID
	t.s.VideoPlaying = sl.VideoID != nil && sl.VideoAutoplay
	t.s.Zoom = models.ZoomNone
	return t.record(ActionShowSlide, models.StatusSlideShown, map[string]any{"slide_id": sl.ID}, true)
}

// nextSlide sıradaki gösterilmemiş ara slaytı döner: son gösterilen sorunun arkasındakiler (hiç soru
// gösterilmediyse etabın başındakiler) arasından sıradaki. Yoksa nil.
func nextSlide(r *repository.Repo, s *models.GameSession) (*models.GameSlide, error) {
	var anchor *uuid.UUID
	if s.CurrentSQID != nil {
		sq, err := r.FindSQ(*s.CurrentSQID)
		if err != nil {
			return nil, mapRepoErr(err)
		}
		anchor = &sq.GameQuestionID
	}
	slides, err := r.ListStageSlides(s.StageID)
	if err != nil {
		return nil, err
	}
	shown, err := r.ShownSlideIDs(s.ID)
	if err != nil {
		return nil, err
	}
	for i := range slides {
		if sameAnchor(slides[i].AfterGameQuestionID, anchor) && !shown[slides[i].ID] {
			return &slides[i], nil
		}
	}
	return nil, nil
}

// correctOptionIDs sorunun doğru şıklarıdır (oyun kopyasında is_correct; rekey günceller).
func correctOptionIDs(r *repository.Repo, gameQuestionID uuid.UUID) ([]uuid.UUID, error) {
	opts, err := r.ListGameOptions(gameQuestionID)
	if err != nil {
		return nil, err
	}
	var out []uuid.UUID
	for _, o := range opts {
		if o.IsCorrect {
			out = append(out, o.ID)
		}
	}
	return out, nil
}
