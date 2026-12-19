package services

import (
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// versusEnv ilk sorusu n girişli oylama olan, oturumu açık bir ortamdır.
func versusEnv(t *testing.T, n int, o envOpts) *env {
	t.Helper()
	e := newEnv(t, o)
	makeVersus(e, e.qs[0][0].ID, n)
	e.open(0)
	return e
}

func makeVersus(e *env, qid uuid.UUID, n int) {
	e.t.Helper()
	require.NoError(e.t, e.db.Exec(`DELETE FROM game_options WHERE game_question_id = ?`, qid).Error)
	require.NoError(e.t, e.db.Exec(`UPDATE game_questions SET type = 'versus', explanation = NULL, time_limit_sec = 10 WHERE id = ?`, qid).Error)
	for i := range n {
		e.create(&models.GameEntry{GameQuestionID: qid, EntryContent: models.EntryContent{Position: int16(i),
			Text: models.LocalizedText{"tr": "GIRIS-" + string(rune('A'+i))}}})
	}
}

func (e *env) match() *models.VersusMatch {
	e.t.Helper()
	s := e.session()
	require.NotNil(e.t, s.CurrentMatchID)
	m, err := testStore.Repo(e.ctx).FindMatch(*s.CurrentMatchID)
	require.NoError(e.t, err)
	return m
}

// voteReq grubun geçerli eşleşmede A (side 0) ya da B (side 1) oyudur.
func (e *env) voteReq(team, side int, source string) VoteRequest {
	e.t.Helper()
	m := e.match()
	entry := *m.EntryAID
	if side == 1 {
		entry = *m.EntryBID
	}
	return VoteRequest{SessionID: e.sid, TeamID: e.teams[team].ID, MatchID: m.ID, EntryID: entry, RequestID: uuid.New(), Source: source}
}

func (e *env) vote(team, side int) error {
	e.t.Helper()
	_, err := e.g.SubmitVote(e.ctx, e.voteReq(team, side, models.SourcePlayer))
	return err
}

// playMatch geçerli eşleşmeyi 2-1 ile side'a kazandırır ve sonucu gösterir.
func (e *env) playMatch(side int) {
	e.t.Helper()
	e.must(ActionStartTimer)
	require.NoError(e.t, e.vote(0, side))
	require.NoError(e.t, e.vote(1, side))
	require.NoError(e.t, e.vote(2, 1-side))
	e.must(ActionReveal)
}

func tieMode(mode string, entry *uuid.UUID) func(*ActionRequest) {
	return func(r *ActionRequest) { r.Mode, r.EntryID = mode, entry }
}

// TestVersusFullFlow: 5 girişli oylama (3 tur atlama, 4 eşleşme) baştan sona; puan yazılmaz, yarıda
// başka içeriğe geçilmez, yalnız oylamadan oluşan etap bitirilebilir.
func TestVersusFullFlow(t *testing.T) {
	e := versusEnv(t, 5, envOpts{questions: 1})
	e.must(ActionShowQuestion)
	var seen []uuid.UUID
	var champion uuid.UUID
	for i := range 4 {
		require.Equal(t, models.StatusQuestionShown, e.session().Status)
		m := e.match()
		require.Equal(t, models.MatchPending, m.Status)
		require.NotContains(t, seen, m.ID)
		seen = append(seen, m.ID)
		e.must(ActionStartTimer)
		require.Equal(t, models.MatchOpen, e.match().Status)
		require.NoError(t, e.vote(0, 1))
		require.NoError(t, e.vote(1, 1))
		require.NoError(t, e.vote(2, 0))
		e.must(ActionClose)
		require.Equal(t, models.MatchClosed, e.match().Status)
		require.Equal(t, models.SQAnswering, e.currentSQ().Status, "soru son eşleşmeye kadar answering")
		e.must(ActionReveal)
		m = e.match()
		require.Equal(t, models.DecidedVotes, *m.DecidedBy)
		require.Equal(t, *m.EntryBID, *m.WinnerEntryID)
		champion = *m.WinnerEntryID
		if i == 3 {
			break
		}
		require.Equal(t, models.SQAnswering, e.currentSQ().Status)
		for _, a := range []string{ActionShowQuestion, ActionShowSlide, ActionShowScoreboard, ActionEndStage} {
			_, err := e.act(a)
			require.ErrorIs(t, err, ErrInvalidTransition, a)
		}
		e.must(ActionNextMatch)
	}
	sq := e.currentSQ()
	require.Equal(t, models.SQRevealed, sq.Status)
	require.NotNil(t, sq.RevealedAt)
	_, err := e.act(ActionNextMatch)
	require.ErrorIs(t, err, ErrNoMatchesLeft)
	_, err = e.act(ActionSkip)
	require.ErrorIs(t, err, ErrInvalidTransition, "tamamlanmış oylama atlanmaz")
	_, err = e.act(ActionVoidQuestion)
	require.ErrorIs(t, err, ErrValidation)
	_, err = e.act(ActionRekey)
	require.ErrorIs(t, err, ErrValidation)
	_, err = e.act(ActionSetZoom)
	require.ErrorIs(t, err, ErrValidation)

	matches, err := testStore.Repo(e.ctx).ListMatches(sq.ID)
	require.NoError(t, err)
	require.Equal(t, champion, *matches[len(matches)-1].WinnerEntryID)

	e.must(ActionEndStage)
	res := e.must(ActionFinalize)
	for _, row := range res.Results.Ranking {
		require.Zero(t, row.Total)
		require.Equal(t, 1, row.Rank, "oylama sıralamayı değiştirmez")
	}
	require.Zero(t, e.countEvents("session_id = ?", e.sid))
	require.NoError(t, testStore.InTx(e.ctx, func(r *repository.Repo) error { return r.PurgeGame(e.game.ID) }))
}

func TestVersusTie(t *testing.T) {
	// 2-2 berabere; kura iki taraftan birini seçer.
	e := versusEnv(t, 4, envOpts{teams: 4})
	e.must(ActionShowQuestion)
	_, err := e.act(ActionResolveTie, tieMode(TieCoin, nil))
	require.ErrorIs(t, err, ErrInvalidTransition)
	e.must(ActionStartTimer)
	for i := range 4 {
		require.NoError(t, e.vote(i, i%2))
	}
	e.must(ActionReveal)
	m := e.match()
	require.Nil(t, m.WinnerEntryID)
	require.Equal(t, models.MatchClosed, m.Status)
	_, err = e.act(ActionNextMatch)
	require.ErrorIs(t, err, ErrMatchTied)
	_, err = e.act(ActionResolveTie, tieMode("zar", nil))
	require.ErrorIs(t, err, ErrValidation)
	e.must(ActionResolveTie, tieMode(TieCoin, nil))
	m = e.match()
	require.Equal(t, models.DecidedCoin, *m.DecidedBy)
	require.Contains(t, []uuid.UUID{*m.EntryAID, *m.EntryBID}, *m.WinnerEntryID)
	_, err = e.act(ActionResolveTie, tieMode(TieCoin, nil))
	require.ErrorIs(t, err, ErrMatchNotTied)

	// Hiç oy yok: yeniden oylama bir kez; eski oylar silinmez.
	e.must(ActionNextMatch)
	e.must(ActionStartTimer)
	require.NoError(t, e.vote(0, 0))
	require.NoError(t, e.vote(1, 1))
	e.must(ActionReveal)
	e.must(ActionResolveTie, tieMode(TieRevote, nil))
	s := e.session()
	require.Equal(t, models.StatusAnswering, s.Status)
	require.Equal(t, 10*time.Second, s.DeadlineAt.Sub(e.clock.Now()))
	var voided int64
	require.NoError(t, e.db.Model(&models.VersusVote{}).Where("match_id = ? AND voided_at IS NOT NULL", *s.CurrentMatchID).Count(&voided).Error)
	require.EqualValues(t, 2, voided)
	require.NoError(t, e.vote(0, 1), "yeniden oylamada aynı grup yine oy verir")
	require.NoError(t, e.vote(1, 0))
	e.clock.Advance(11 * time.Second)
	_, err = e.g.State(e.ctx, e.sid)
	require.NoError(t, err)
	require.Equal(t, models.MatchClosed, e.match().Status, "süre dolunca eşleşme kapanır")
	require.Equal(t, models.SQAnswering, e.currentSQ().Status)
	e.must(ActionReveal)
	_, err = e.act(ActionResolveTie, tieMode(TieRevote, nil))
	require.ErrorIs(t, err, ErrRevoteUsed)

	// Ben seçerim: yalnız bu eşleşmenin girişi.
	_, err = e.act(ActionResolveTie, tieMode(TieHost, nil))
	require.ErrorIs(t, err, ErrEntryNotInMatch)
	_, err = e.act(ActionResolveTie, tieMode(TieHost, ptr(uuid.New())))
	require.ErrorIs(t, err, ErrEntryNotInMatch)
	b := *e.match().EntryBID
	e.must(ActionResolveTie, tieMode(TieHost, &b))
	require.Equal(t, models.DecidedHost, *e.match().DecidedBy)

	// Final beraberliği de resolve_tie ile biter.
	e.must(ActionNextMatch)
	require.Equal(t, b, *e.match().EntryBID, "2. eşleşmenin kazananı finalin B tarafı")
	e.must(ActionStartTimer)
	e.must(ActionReveal)
	e.must(ActionResolveTie, tieMode(TieCoin, nil))
	require.Equal(t, models.SQRevealed, e.currentSQ().Status)
	e.must(ActionEndStage)
}

func TestVoteRejections(t *testing.T) {
	e := versusEnv(t, 4, envOpts{})
	e.must(ActionShowQuestion)
	require.ErrorIs(t, e.vote(0, 0), ErrAnswerWindowClosed)
	_, err := e.g.SubmitVote(e.ctx, e.voteReq(0, 0, models.SourceHost))
	require.ErrorIs(t, err, ErrAnswerWindowClosed)
	first := e.match()
	e.must(ActionStartTimer)

	bad := e.voteReq(0, 0, models.SourcePlayer)
	bad.MatchID = uuid.New()
	_, err = e.g.SubmitVote(e.ctx, bad)
	require.ErrorIs(t, err, ErrMatchNotCurrent)
	bad = e.voteReq(0, 0, models.SourcePlayer)
	entries, err := testStore.Repo(e.ctx).ListGameEntries(e.qs[0][0].ID)
	require.NoError(t, err)
	bad.EntryID = entries[3].ID // başka eşleşmenin girişi
	_, err = e.g.SubmitVote(e.ctx, bad)
	require.ErrorIs(t, err, ErrEntryNotInMatch)
	bad = e.voteReq(0, 0, models.SourcePlayer)
	bad.TeamID = uuid.New()
	_, err = e.g.SubmitVote(e.ctx, bad)
	require.ErrorIs(t, err, ErrTeamNotInStage)

	// Mevcut cevap ucu bu tipte kapalı.
	_, err = e.g.SubmitPlayerAnswer(e.ctx, PlayerAnswerRequest{SessionID: e.sid, TeamID: e.teams[0].ID, DeviceID: uuid.New(),
		SQID: e.currentSQ().ID, OptionID: entries[0].ID, RequestID: uuid.New()})
	require.ErrorIs(t, err, ErrValidation)

	// İlk oy kesin; aynı request_id tekrarı aynı oyu döner, başka grup kullanamaz.
	req := e.voteReq(0, 0, models.SourcePlayer)
	_, err = e.g.SubmitVote(e.ctx, req)
	require.NoError(t, err)
	again, err := e.g.SubmitVote(e.ctx, req)
	require.NoError(t, err)
	require.True(t, again.Replayed)
	other := req
	other.TeamID = e.teams[1].ID
	_, err = e.g.SubmitVote(e.ctx, other)
	require.ErrorIs(t, err, ErrRequestIDReused)
	err = e.vote(0, 1)
	require.ErrorIs(t, err, ErrAlreadyVoted)
	require.Equal(t, "already_voted", Code(err))
	var av *AlreadyVotedError
	require.ErrorAs(t, err, &av)
	require.Equal(t, *first.EntryAID, av.EntryID)

	e.must(ActionPause)
	require.ErrorIs(t, e.vote(1, 0), ErrGamePaused)
	_, err = e.g.SubmitVote(e.ctx, e.voteReq(1, 0, models.SourceHost))
	require.NoError(t, err, "host duraklatmada da yazabilir")
	e.must(ActionResume)

	// Süre sınırı: deadline + tolerans dahil, sonrası ret.
	e.clock.Advance(e.session().DeadlineAt.Add(testGrace).Sub(e.clock.Now()))
	require.NoError(t, e.vote(2, 1))
	e.must(ActionReveal)
	_, err = e.g.SubmitVote(e.ctx, e.voteReq(2, 1, models.SourceHost))
	require.ErrorIs(t, err, ErrAlreadyRevealed)
	e.must(ActionNextMatch)
	late := e.voteReq(0, 0, models.SourcePlayer)
	late.MatchID = first.ID
	_, err = e.g.SubmitVote(e.ctx, late)
	require.ErrorIs(t, err, ErrMatchNotCurrent, "önceki eşleşmeye geciken oy yeni eşleşmeye yazılmaz")
	e.must(ActionStartTimer)
	e.clock.Advance(e.session().DeadlineAt.Add(testGrace + time.Millisecond).Sub(e.clock.Now()))
	require.ErrorIs(t, e.vote(0, 0), ErrAnswerWindowClosed)
	require.Equal(t, models.StatusLocked, e.session().Status)
}

func TestVoteModes(t *testing.T) {
	for mode, want := range map[string]struct{ player, host error }{
		models.ModePlayers: {nil, ErrAnswerModeForbidsHost}, models.ModeHost: {ErrAnswerModeForbidsPlayers, nil}, models.ModeBoth: {nil, nil},
	} {
		e := versusEnv(t, 2, envOpts{mode: mode})
		e.must(ActionShowQuestion)
		e.must(ActionStartTimer)
		require.ErrorIs(t, e.vote(0, 0), want.player, mode)
		_, err := e.g.SubmitVote(e.ctx, e.voteReq(1, 0, models.SourceHost))
		require.ErrorIs(t, err, want.host, mode)
	}
}

// TestVersusWithdrawnTeam: oy verdikten sonra çekilen grubun oyu sayılmaz (E15).
func TestVersusWithdrawnTeam(t *testing.T) {
	e := versusEnv(t, 2, envOpts{})
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	require.NoError(t, e.vote(0, 0))
	require.NoError(t, e.vote(1, 0))
	require.NoError(t, e.vote(2, 1))
	require.NoError(t, e.db.Exec(`UPDATE stage_teams SET status = 'withdrawn' WHERE team_id IN ?`, []uuid.UUID{e.teams[0].ID, e.teams[1].ID}).Error)
	e.must(ActionReveal)
	require.Equal(t, *e.match().EntryBID, *e.match().WinnerEntryID)
}

// TestVersusSkipAndResume: yarıda bırakılan oylama kaldığı eşleşmeden sürer; sonuçlanan eşleşme korunur.
func TestVersusSkipAndResume(t *testing.T) {
	e := versusEnv(t, 4, envOpts{})
	e.must(ActionShowQuestion)
	e.playMatch(0)
	won := *e.match().WinnerEntryID
	e.must(ActionNextMatch)
	second := e.match().ID
	e.must(ActionStartTimer)
	require.NoError(t, e.vote(0, 0))
	e.must(ActionSkip)
	require.Nil(t, e.session().CurrentMatchID)
	_, err := e.act(ActionEndStage)
	require.ErrorIs(t, err, ErrNoScoredQuestions, "yarım oylama oynanmış sayılmaz")

	e.must(ActionShowQuestion, func(r *ActionRequest) { r.QuestionID = &e.qs[0][0].ID })
	require.Equal(t, second, e.match().ID)
	require.Equal(t, models.MatchPending, e.match().Status)
	e.must(ActionStartTimer)
	require.NoError(t, e.vote(0, 1), "eski oy geçersiz sayıldı")
	e.must(ActionReveal)
	// Sonuç ekranından da bırakılabilir; sonuçlanan eşleşme kalır.
	e.must(ActionSkip)
	e.must(ActionShowQuestion, func(r *ActionRequest) { r.QuestionID = &e.qs[0][0].ID })
	require.Equal(t, won, *e.match().EntryAID)
	require.EqualValues(t, 2, e.match().Round)

	// Başka soruya geçince eşleşme bağı kopar.
	e.must(ActionSkip)
	e.must(ActionShowQuestion)
	require.Nil(t, e.session().CurrentMatchID)
	e.must(ActionStartTimer)
	e.must(ActionReveal)
	require.Equal(t, models.SQRevealed, e.currentSQ().Status)
	_, err = e.act(ActionNextMatch)
	require.ErrorIs(t, err, ErrInvalidTransition)
	_, err = e.act(ActionSkip)
	require.ErrorIs(t, err, ErrInvalidTransition)
}

// TestVersusExtensionPerMatch: 300 sn ek süre sınırı eşleşme başınadır.
func TestVersusExtensionPerMatch(t *testing.T) {
	e := versusEnv(t, 4, envOpts{})
	sec := func(n int) func(*ActionRequest) { return func(r *ActionRequest) { r.Seconds = n } }
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	e.must(ActionAddTime, sec(120))
	e.must(ActionAddTime, sec(120))
	require.NoError(t, e.vote(0, 0))
	e.must(ActionClose)
	e.must(ActionReopen, sec(60))
	require.Equal(t, models.MatchOpen, e.match().Status)
	_, err := e.act(ActionAddTime, sec(5))
	require.ErrorIs(t, err, ErrTimeExtensionLimit)
	e.must(ActionReveal)
	e.must(ActionNextMatch)
	e.must(ActionStartTimer)
	e.must(ActionAddTime, sec(120))
}

// ---- yarışlar

func race(fs ...func()) {
	var wg sync.WaitGroup
	start := make(chan struct{})
	for _, f := range fs {
		wg.Go(func() { <-start; f() })
	}
	close(start)
	wg.Wait()
}

func TestVersusTwoHosts(t *testing.T) {
	for range 8 {
		e := versusEnv(t, 8, envOpts{})
		e.must(ActionShowQuestion)
		e.playMatch(0)
		// Aynı sürümle iki "Sonraki eşleşme": yalnız bir eşleşme ilerler.
		a, b := e.request(ActionNextMatch), e.request(ActionNextMatch)
		var ra, rb *ActionResult
		var ea, eb error
		race(func() { ra, ea = e.g.Act(e.ctx, a) }, func() { rb, eb = e.g.Act(e.ctx, b) })
		require.NoError(t, ea)
		require.NoError(t, eb)
		require.NotEqual(t, ra.Applied, rb.Applied)
		require.EqualValues(t, 1, e.match().Slot)

		// Aynı sürümle iki beraberlik kararı: biri uygulanır, diğeri version_conflict.
		e.must(ActionStartTimer)
		e.must(ActionReveal)
		m := e.match()
		a, b = e.request(ActionResolveTie, tieMode(TieHost, m.EntryAID)), e.request(ActionResolveTie, tieMode(TieRevote, nil))
		race(func() { _, ea = e.g.Act(e.ctx, a) }, func() { _, eb = e.g.Act(e.ctx, b) })
		if ea == nil {
			require.ErrorIs(t, eb, ErrVersionConflict)
			require.Equal(t, *m.EntryAID, *e.match().WinnerEntryID)
			require.False(t, e.match().RevoteUsed)
		} else {
			require.ErrorIs(t, ea, ErrVersionConflict)
			require.NoError(t, eb)
			require.Nil(t, e.match().WinnerEntryID)
			require.Equal(t, models.StatusAnswering, e.session().Status)
		}
	}
}

// TestVoteRaces: aynı grubun eşzamanlı oylarından biri kalır; reveal ile yarışan oy ya sayılır ya reddedilir.
func TestVoteRaces(t *testing.T) {
	for range 8 {
		e := versusEnv(t, 2, envOpts{teams: 2})
		e.must(ActionShowQuestion)
		e.must(ActionStartTimer)
		reqs := []VoteRequest{e.voteReq(0, 0, models.SourcePlayer), e.voteReq(0, 1, models.SourcePlayer), e.voteReq(0, 1, models.SourceHost)}
		errs := make([]error, len(reqs))
		fs := make([]func(), len(reqs))
		for i := range reqs {
			fs[i] = func() { _, errs[i] = e.g.SubmitVote(e.ctx, reqs[i]) }
		}
		race(fs...)
		ok := 0
		for _, err := range errs {
			if err == nil {
				ok++
				continue
			}
			require.ErrorIs(t, err, ErrAlreadyVoted)
		}
		require.Equal(t, 1, ok)

		// 1. grup 0. grubun tersine oy verirse berabere, oyu yetişmezse 0. grubun seçtiği kazanır.
		votes, err := testStore.Repo(e.ctx).ListValidVotes(e.match().ID)
		require.NoError(t, err)
		require.Len(t, votes, 1)
		side := 1
		if votes[0].EntryID == *e.match().EntryBID {
			side = 0
		}
		v, act := e.voteReq(1, side, models.SourcePlayer), e.request(ActionReveal)
		var voteErr, actErr error
		race(func() { _, voteErr = e.g.SubmitVote(e.ctx, v) }, func() { _, actErr = e.g.Act(e.ctx, act) })
		require.NoError(t, actErr, "oy kabulü host'un sürümünü eskitmez")
		if voteErr == nil {
			require.Nil(t, e.match().WinnerEntryID, "kabul edilen oy sayılmalı")
		} else {
			require.ErrorIs(t, voteErr, ErrAnswerWindowClosed)
			require.Equal(t, votes[0].EntryID, *e.match().WinnerEntryID)
		}
	}
}

// TestVoteAtDeadlineRace: süre dolarken gelen oylar ile tembel kapanış yarışır; kabul edilen her oy
// sınırdan önce alınmıştır ve eşleşme tek kez kapanır.
func TestVoteAtDeadlineRace(t *testing.T) {
	e := versusEnv(t, 2, envOpts{teams: 8})
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	fs := make([]func(), 0, 9)
	errs := make([]error, 8)
	for i := range 8 {
		v := e.voteReq(i, i%2, models.SourcePlayer)
		fs = append(fs, func() { _, errs[i] = e.g.SubmitVote(e.ctx, v) })
	}
	past := e.session().DeadlineAt.Add(testGrace + time.Millisecond).Sub(e.clock.Now())
	fs = append(fs, func() { e.clock.Advance(past) })
	race(fs...)
	_, err := e.g.State(e.ctx, e.sid)
	require.NoError(t, err)
	require.Equal(t, models.StatusLocked, e.session().Status)
	require.Equal(t, models.MatchClosed, e.match().Status)
	ok := 0
	for _, err := range errs {
		if err == nil {
			ok++
		} else {
			require.ErrorIs(t, err, ErrAnswerWindowClosed)
		}
	}
	votes, err := testStore.Repo(e.ctx).ListValidVotes(e.match().ID)
	require.NoError(t, err)
	require.Len(t, votes, ok)
	var n int64
	require.NoError(t, e.db.Model(&models.SessionTransition{}).Where("session_id = ? AND action = 'system_deadline'", e.sid).Count(&n).Error)
	require.EqualValues(t, 1, n)
}
