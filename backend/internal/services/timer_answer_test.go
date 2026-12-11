package services

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// nofireClock sahte saattir ama zamanlayıcıları hiç tetiklemez (zamanlayıcının kaçtığı durum).
type nofireClock struct{ *FakeClock }

type deadTimer struct{}

func (deadTimer) Stop() bool                              { return true }
func (nofireClock) AfterFunc(time.Duration, func()) Timer { return deadTimer{} }
func (c nofireClock) Now() time.Time                      { return c.FakeClock.Now() }

func startAnswering(t *testing.T, o envOpts) *env {
	t.Helper()
	e := newEnv(t, o)
	e.open(0)
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	return e
}

func TestAnswerWindowBoundaries(t *testing.T) {
	// deadline = t0 + 20 s; grace = 250 ms. Kabul: received ≤ deadline + grace.
	cases := []struct {
		name    string
		advance time.Duration
		ok      bool
	}{
		{"pencere içinde", 10 * time.Second, true},
		{"tam deadline", 20 * time.Second, true},
		{"deadline + grace", 20*time.Second + testGrace, true},
		{"deadline + grace + 1ms", 20*time.Second + testGrace + time.Millisecond, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			e := startAnswering(t, envOpts{})
			e.clock.Advance(c.advance)
			res, err := e.answer(0, 0)
			if c.ok {
				require.NoError(t, err)
				require.Equal(t, models.SourcePlayer, res.Answer.Source)
				require.NotNil(t, res.Answer.ResponseMS)
				require.Equal(t, int(c.advance/time.Millisecond), *res.Answer.ResponseMS)
				return
			}
			require.ErrorIs(t, err, ErrAnswerWindowClosed)
			require.Equal(t, models.StatusLocked, e.session().Status)
		})
	}
}

func TestTimerFiresSystemDeadline(t *testing.T) {
	e := startAnswering(t, envOpts{})
	require.True(t, e.g.timers.has(e.sid))
	e.clock.Advance(20*time.Second + testGrace)
	require.Equal(t, models.StatusAnswering, e.session().Status, "grace bitmeden kapanmaz")
	e.clock.Advance(time.Millisecond)
	s := e.session()
	require.Equal(t, models.StatusLocked, s.Status)
	tr, err := testStore.Repo(e.ctx).LastTransition(e.sid)
	require.NoError(t, err)
	require.Equal(t, "system_deadline", tr.Action)
	require.Equal(t, models.ActorSystem, *tr.ActorType)
	require.Nil(t, tr.RequestID)
	require.False(t, e.g.timers.has(e.sid))
	require.Equal(t, models.SQLocked, e.currentSQ().Status)
	// E7: süre dolduktan sonra add_time (eski sürümle) reddedilir; host reopen kullanır.
	_, err = e.act(ActionAddTime)
	require.ErrorIs(t, err, ErrInvalidTransition)
	e.must(ActionReopen, func(r *ActionRequest) { r.Seconds = 15 })
	require.True(t, e.g.timers.has(e.sid))
}

func TestLazyCloseWithoutTimer(t *testing.T) {
	fc := NewFakeClock(t0)
	e := newEnv(t, envOpts{clock: nofireClock{fc}})
	e.clock = fc
	e.open(0)
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	fc.Advance(time.Minute)
	require.Equal(t, models.StatusAnswering, e.session().Status, "zamanlayıcı kaçtı; DB henüz answering")
	_, err := e.answer(1, 0)
	require.ErrorIs(t, err, ErrAnswerWindowClosed)
	require.Equal(t, models.StatusLocked, e.session().Status, "cevap isteği tembel kapanış yaptı")

	// Okuma yolunda da tembel kapanış.
	e2 := newEnv(t, envOpts{clock: nofireClock{fc}})
	e2.clock = fc
	e2.open(0)
	e2.must(ActionShowQuestion)
	e2.must(ActionStartTimer)
	fc.Advance(time.Minute)
	s, err := e2.g.State(e2.ctx, e2.sid)
	require.NoError(t, err)
	require.Equal(t, models.StatusLocked, s.Status)
}

func TestRecoverTimersOnStartup(t *testing.T) {
	expired := startAnswering(t, envOpts{})
	live := startAnswering(t, envOpts{})
	// API yeniden başladı: yeni Game, aynı DB; saat ilk oturumun süresini geçmiş.
	clock := NewFakeClock(t0.Add(25 * time.Second))
	g := NewGame(GameOptions{Store: testStore, Clock: clock, AnswerGrace: testGrace})
	defer g.Close()
	// live oturumunun süresini uzat: deadline = 25s + 30s.
	require.NoError(t, live.db.Model(&models.GameSession{}).Where("id = ?", live.sid).
		Update("deadline_at", t0.Add(55*time.Second)).Error)
	require.NoError(t, g.RecoverTimers(expired.ctx))
	require.Equal(t, models.StatusLocked, expired.session().Status)
	require.False(t, g.timers.has(expired.sid))
	require.Equal(t, models.StatusAnswering, live.session().Status)
	require.True(t, g.timers.has(live.sid))
	clock.Advance(31 * time.Second)
	require.Equal(t, models.StatusLocked, live.session().Status)
}

func TestPauseResumeAddTime(t *testing.T) {
	e := startAnswering(t, envOpts{}) // deadline t0+20s
	e.clock.Advance(5 * time.Second)
	res := e.must(ActionPause)
	require.Equal(t, 15000, *res.Session.PausedRemainingMS)
	require.Nil(t, res.Session.DeadlineAt)
	require.False(t, e.g.timers.has(e.sid))

	// paused iken cevap: game_paused; süre işlemez.
	_, err := e.answer(0, 0)
	require.ErrorIs(t, err, ErrGamePaused)
	e.clock.Advance(100 * time.Second)
	require.Equal(t, models.StatusPaused, e.session().Status)

	res = e.must(ActionAddTime, func(r *ActionRequest) { r.Seconds = 10 })
	require.Equal(t, 25000, *res.Session.PausedRemainingMS)

	res = e.must(ActionResume)
	now := e.clock.Now()
	require.True(t, res.Session.DeadlineAt.Equal(now.Add(25*time.Second)))
	require.Nil(t, res.Session.PausedRemainingMS)
	require.True(t, e.g.timers.has(e.sid))

	res = e.must(ActionAddTime, func(r *ActionRequest) { r.Seconds = 120 })
	require.True(t, res.Session.DeadlineAt.Equal(now.Add(145*time.Second)))

	for _, bad := range []int{4, 121, 0} {
		_, err = e.act(ActionAddTime, func(r *ActionRequest) { r.Seconds = bad })
		require.ErrorIs(t, err, ErrValidation, bad)
	}
	// Toplam ek süre 300 sn: 10 + 120 kullanıldı; +120 = 250 olur, sonra +60 = 310 aşar.
	e.must(ActionAddTime, func(r *ActionRequest) { r.Seconds = 120 })
	_, err = e.act(ActionAddTime, func(r *ActionRequest) { r.Seconds = 60 })
	require.ErrorIs(t, err, ErrTimeExtensionLimit)
	e.must(ActionAddTime, func(r *ActionRequest) { r.Seconds = 50 }) // tam 300
	hv, err := e.g.HostState(e.ctx, e.sid)
	require.NoError(t, err)
	require.Equal(t, 300, hv.Question.ExtensionSecondsUsed)

	// reopen de sınıra sayılır.
	e.must(ActionClose)
	_, err = e.act(ActionReopen, func(r *ActionRequest) { r.Seconds = 5 })
	require.ErrorIs(t, err, ErrTimeExtensionLimit)
}

func TestTooLateToPauseAndClose(t *testing.T) {
	e := startAnswering(t, envOpts{})
	e.clock.Advance(20*time.Second - 400*time.Millisecond)
	_, err := e.act(ActionPause)
	require.ErrorIs(t, err, ErrTooLateToPause)
	res := e.must(ActionClose)
	require.True(t, res.Session.DeadlineAt.Equal(e.clock.Now()), "close deadline'ı now'a çeker")
	sq := e.currentSQ()
	require.Equal(t, models.SQLocked, sq.Status)
	require.NotNil(t, sq.ClosedAt)
	// locked iken player cevabı reddedilir, host cevabı (both) kabul edilir.
	_, err = e.answer(0, 0)
	require.ErrorIs(t, err, ErrAnswerWindowClosed)
	ha, err := e.g.SubmitHostAnswer(e.ctx, HostAnswerRequest{SessionID: e.sid, SQID: sq.ID, TeamID: e.teams[0].ID,
		OptionID: e.opts[sq.GameQuestionID][1].ID, RequestID: uuid.New(), HostSessionID: e.host})
	require.NoError(t, err)
	require.Equal(t, models.SourceHost, ha.Answer.Source)
	require.Nil(t, ha.Answer.ResponseMS)
}

func TestFirstAnswerIsFinal(t *testing.T) {
	e := startAnswering(t, envOpts{})
	sq := e.currentSQ()
	req := PlayerAnswerRequest{SessionID: e.sid, TeamID: e.teams[0].ID, DeviceID: uuid.New(), SQID: sq.ID,
		OptionID: e.opts[sq.GameQuestionID][2].ID, RequestID: uuid.New()}
	first, err := e.g.SubmitPlayerAnswer(e.ctx, req)
	require.NoError(t, err)
	v := e.session().Rev

	// Aynı request_id (E3): aynı cevap, 200, sürüm değişmez.
	again, err := e.g.SubmitPlayerAnswer(e.ctx, req)
	require.NoError(t, err)
	require.True(t, again.Replayed)
	require.Equal(t, first.Answer.ID, again.Answer.ID)
	require.Equal(t, v, e.session().Rev, "tekrar rev'i artırmaz")

	// Farklı request_id ile ikinci cevap: already_answered + mevcut option_id.
	req2 := req
	req2.RequestID = uuid.New()
	req2.OptionID = e.opts[sq.GameQuestionID][0].ID
	_, err = e.g.SubmitPlayerAnswer(e.ctx, req2)
	require.ErrorIs(t, err, ErrAlreadyAnswered)
	var ae *AlreadyAnsweredError
	require.True(t, errors.As(err, &ae))
	require.Equal(t, &req.OptionID, ae.OptionID)

	// Aynı request_id başka grup: request_id_reused.
	req3 := req
	req3.TeamID = e.teams[1].ID
	_, err = e.g.SubmitPlayerAnswer(e.ctx, req3)
	require.ErrorIs(t, err, ErrRequestIDReused)
}

func TestConcurrentDoubleSubmitSingleRow(t *testing.T) {
	e := startAnswering(t, envOpts{teams: 4})
	sq := e.currentSQ()
	const perTeam = 6
	type out struct {
		team int
		err  error
	}
	results := make(chan out, len(e.teams)*perTeam)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for ti := range e.teams {
		for k := 0; k < perTeam; k++ {
			wg.Add(1)
			go func(ti, k int) {
				defer wg.Done()
				<-start
				_, err := e.g.SubmitPlayerAnswer(e.ctx, PlayerAnswerRequest{SessionID: e.sid, TeamID: e.teams[ti].ID,
					DeviceID: uuid.New(), SQID: sq.ID, OptionID: e.opts[sq.GameQuestionID][k%3].ID, RequestID: uuid.New()})
				results <- out{ti, err}
			}(ti, k)
		}
	}
	close(start)
	wg.Wait()
	close(results)
	ok := map[int]int{}
	for r := range results {
		if r.err == nil {
			ok[r.team]++
			continue
		}
		require.ErrorIs(t, r.err, ErrAlreadyAnswered)
	}
	for ti := range e.teams {
		require.Equal(t, 1, ok[ti], "grup %d için tek kabul", ti)
	}
	n, err := testStore.Repo(e.ctx).CountValidAnswers(sq.ID)
	require.NoError(t, err)
	require.EqualValues(t, len(e.teams), n)
	var total int64
	require.NoError(t, e.db.Model(&models.Answer{}).Where("sq_id = ?", sq.ID).Count(&total).Error)
	require.EqualValues(t, len(e.teams), total, "kaybeden gönderimler satır bırakmaz")
}

func TestConcurrentRevealVersusAnswer(t *testing.T) {
	// E6: reveal FOR UPDATE, cevap FOR SHARE. Cevap ya puanlamaya girer ya da reddedilir; arada kalmaz.
	for i := 0; i < 5; i++ {
		e := startAnswering(t, envOpts{teams: 2})
		sq := e.currentSQ()
		req := e.request(ActionReveal)
		var wg sync.WaitGroup
		var ansErr, revealErr error
		wg.Add(2)
		go func() {
			defer wg.Done()
			_, ansErr = e.g.SubmitPlayerAnswer(e.ctx, PlayerAnswerRequest{SessionID: e.sid, TeamID: e.teams[0].ID, DeviceID: uuid.New(),
				SQID: sq.ID, OptionID: e.opts[sq.GameQuestionID][0].ID, RequestID: uuid.New()})
		}()
		go func() {
			defer wg.Done()
			// Cevap kabulü version'ı artırmaz: host'un önceden aldığı from_version geçerli kalır.
			_, revealErr = e.g.Act(e.ctx, req)
		}()
		wg.Wait()
		require.NoError(t, revealErr)
		scored := e.countEvents("sq_id = ? AND kind = 'answer'", sq.ID)
		if ansErr == nil {
			require.EqualValues(t, 1, scored, "kabul edilen doğru cevap puanlanmalı")
		} else {
			require.ErrorIs(t, ansErr, ErrAnswerWindowClosed)
			require.EqualValues(t, 0, scored)
		}
	}
}

func TestAnswerRejections(t *testing.T) {
	e := startAnswering(t, envOpts{mode: models.ModePlayers})
	sq := e.currentSQ()
	base := PlayerAnswerRequest{SessionID: e.sid, TeamID: e.teams[0].ID, DeviceID: uuid.New(), SQID: sq.ID,
		OptionID: e.opts[sq.GameQuestionID][0].ID}

	r := base
	r.RequestID = uuid.New()
	r.SQID = uuid.New()
	_, err := e.g.SubmitPlayerAnswer(e.ctx, r)
	require.ErrorIs(t, err, ErrQuestionNotCurrent)

	r = base
	r.RequestID = uuid.New()
	r.OptionID = e.opts[e.qs[0][1].ID][0].ID
	_, err = e.g.SubmitPlayerAnswer(e.ctx, r)
	require.ErrorIs(t, err, ErrOptionNotInQuestion)

	require.NoError(t, e.db.Model(&models.StageTeam{}).Where("team_id = ?", e.teams[2].ID).Update("status", models.StageTeamWithdrawn).Error)
	r = base
	r.RequestID = uuid.New()
	r.TeamID = e.teams[2].ID
	_, err = e.g.SubmitPlayerAnswer(e.ctx, r)
	require.ErrorIs(t, err, ErrTeamNotInStage)

	_, err = e.g.SubmitHostAnswer(e.ctx, HostAnswerRequest{SessionID: e.sid, SQID: sq.ID, TeamID: e.teams[1].ID,
		OptionID: e.opts[sq.GameQuestionID][0].ID, RequestID: uuid.New(), HostSessionID: e.host})
	require.ErrorIs(t, err, ErrAnswerModeForbidsHost)

	_, err = e.g.SubmitPlayerAnswer(e.ctx, PlayerAnswerRequest{SessionID: e.sid, TeamID: e.teams[0].ID, SQID: sq.ID})
	require.ErrorIs(t, err, ErrInvalidRequestID)

	// Host modu: player cevabı yasak.
	h := startAnswering(t, envOpts{mode: models.ModeHost})
	_, err = h.answer(0, 0)
	require.ErrorIs(t, err, ErrAnswerModeForbidsPlayers)

	// question_shown'da cevap: answer_window_closed.
	q := newEnv(t, envOpts{})
	q.open(0)
	q.must(ActionShowQuestion)
	_, err = q.answer(0, 0)
	require.ErrorIs(t, err, ErrAnswerWindowClosed)
}

func TestOverrideAndDelete(t *testing.T) {
	e := startAnswering(t, envOpts{mode: models.ModePlayers})
	sq := e.currentSQ()
	_, err := e.answer(0, 1)
	require.NoError(t, err)
	e.must(ActionClose)

	ov := OverrideAnswerRequest{SessionID: e.sid, TeamID: e.teams[0].ID, SQID: sq.ID, OptionID: e.opts[sq.GameQuestionID][0].ID,
		Reason: "yanlış girildi", RequestID: uuid.New(), HostSessionID: e.host}
	res, err := e.g.OverrideAnswer(e.ctx, ov)
	require.NoError(t, err)
	require.Equal(t, models.SourceHost, res.Answer.Source)
	again, err := e.g.OverrideAnswer(e.ctx, ov)
	require.NoError(t, err)
	require.True(t, again.Replayed)
	var all []models.Answer
	require.NoError(t, e.db.Where("sq_id = ? AND team_id = ?", sq.ID, e.teams[0].ID).Order("created_at").Find(&all).Error)
	require.Len(t, all, 2)
	require.NotNil(t, all[0].VoidedAt, "eski cevap voided")
	require.Nil(t, all[1].VoidedAt)

	// Silme: geçerli cevap kalmaz; ikinci silme not_found.
	del := DeleteAnswerRequest{SessionID: e.sid, TeamID: e.teams[0].ID, SQID: sq.ID, Reason: "sil", HostSessionID: e.host}
	require.NoError(t, e.g.DeleteAnswer(e.ctx, del))
	require.ErrorIs(t, e.g.DeleteAnswer(e.ctx, del), ErrNotFound)
	_, err = testStore.Repo(e.ctx).FindValidAnswer(sq.ID, e.teams[0].ID)
	require.Error(t, err)

	// Pencere yeniden açılınca grup tekrar cevap verebilir.
	e.must(ActionReopen, func(r *ActionRequest) { r.Seconds = 10 })
	_, err = e.answer(0, 2)
	require.NoError(t, err)

	e.must(ActionReveal)
	ov.RequestID = uuid.New()
	_, err = e.g.OverrideAnswer(e.ctx, ov)
	require.ErrorIs(t, err, ErrAlreadyRevealed)
	require.ErrorIs(t, e.g.DeleteAnswer(e.ctx, del), ErrAlreadyRevealed)
	_, err = e.g.OverrideAnswer(e.ctx, OverrideAnswerRequest{SessionID: e.sid, TeamID: e.teams[0].ID, SQID: sq.ID,
		OptionID: ov.OptionID, Reason: "", RequestID: uuid.New()})
	require.ErrorIs(t, err, ErrValidation)
}

func TestTimerMapRealClock(t *testing.T) {
	tm := newTimerMap(RealClock{})
	id := uuid.New()
	fired := make(chan struct{})
	tm.set(id, 0, func() { close(fired) })
	<-fired
	require.False(t, tm.has(id))
	tm.set(id, time.Hour, func() { t.Error("çalışmamalı") })
	require.True(t, tm.has(id))
	tm.stopAll()
	require.False(t, tm.has(id))
	tm.set(id, 0, func() { t.Error("kapandıktan sonra kurulmamalı") })
	require.False(t, tm.has(id))
}
