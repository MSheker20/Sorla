package services

import (
	"sort"
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// (1) Cevaplar version'ı değiştirmez, rev'i her kabulde +1 artırır; host'un cevaplardan önce
// gördüğü version ile gönderdiği close/reveal 409 almaz.
func TestAnswersDoNotBreakHostOptimisticLock(t *testing.T) {
	for _, action := range []string{ActionClose, ActionReveal, ActionSkip} {
		t.Run(action, func(t *testing.T) {
			e := startAnswering(t, envOpts{teams: 3})
			before := e.session()
			req := e.request(action) // host bu version'ı gördü
			for i := 0; i < 3; i++ {
				_, err := e.answer(i, i%3)
				require.NoError(t, err)
			}
			mid := e.session()
			require.Equal(t, before.Version, mid.Version, "cevaplar version'ı artırmaz")
			require.Equal(t, before.Rev+3, mid.Rev, "her cevap rev'i +1 artırır")

			res, err := e.g.Act(e.ctx, req)
			require.NoError(t, err)
			require.True(t, res.Applied)
			require.Greater(t, res.Session.Version, before.Version)
			require.Greater(t, res.Session.Rev, mid.Rev)
		})
	}
}

func TestHostAnswerOpsBumpOnlyRev(t *testing.T) {
	e := startAnswering(t, envOpts{teams: 2})
	sq := e.currentSQ()
	s0 := e.session()
	_, err := e.g.SubmitHostAnswer(e.ctx, HostAnswerRequest{SessionID: e.sid, SQID: sq.ID, TeamID: e.teams[0].ID,
		OptionID: e.opts[sq.GameQuestionID][0].ID, RequestID: uuid.New(), HostSessionID: e.host})
	require.NoError(t, err)
	_, err = e.g.OverrideAnswer(e.ctx, OverrideAnswerRequest{SessionID: e.sid, TeamID: e.teams[0].ID, SQID: sq.ID,
		OptionID: e.opts[sq.GameQuestionID][1].ID, Reason: "düzelt", RequestID: uuid.New(), HostSessionID: e.host})
	require.NoError(t, err)
	require.NoError(t, e.g.DeleteAnswer(e.ctx, DeleteAnswerRequest{SessionID: e.sid, TeamID: e.teams[0].ID, SQID: sq.ID,
		Reason: "sil", HostSessionID: e.host}))
	s1 := e.session()
	require.Equal(t, s0.Version, s1.Version)
	require.Equal(t, s0.Rev+3, s1.Rev)
	team := e.teams[0].ID
	require.Equal(t, []uuid.UUID{team, team, team}, e.notes.teams, "bildirim yalnız cevabı değişen grubu anar")
	_, err = e.answer(1, 0)
	require.NoError(t, err)
	require.Equal(t, e.teams[1].ID, e.notes.teams[len(e.notes.teams)-1])
}

// (2) Geçişler ve puan olayı yazan işlemler version ile rev'i birlikte artırır.
func TestTransitionsBumpVersionAndRev(t *testing.T) {
	e := newEnv(t, envOpts{})
	s := e.open(0)
	require.EqualValues(t, 1, s.Version)
	require.EqualValues(t, 1, s.Rev)
	steps := []struct {
		action string
		n      int64
	}{
		{ActionShowQuestion, 1}, {ActionStartTimer, 1}, {ActionAddTime, 1}, {ActionReveal, 2}, // reveal = close + reveal
		{ActionShowScoreboard, 1}, {ActionSetLocale, 1}, {ActionSetPlayersEnabled, 1}, {ActionEndStage, 1},
		{ActionReopenStage, 1}, {ActionEndStage, 1}, {ActionFinalize, 1},
	}
	prev := e.session()
	for _, st := range steps {
		res := e.must(st.action)
		require.Equal(t, prev.Version+st.n, res.Session.Version, st.action)
		require.Equal(t, prev.Rev+st.n, res.Session.Rev, st.action)
		require.Equal(t, res.Session.Rev, e.notes.last(), "bildirim rev taşır")
		prev = e.session()
		require.Equal(t, res.Session.Version, prev.Version)
		require.Equal(t, res.Session.Rev, prev.Rev)
	}

	// Puan olayı yazan işlem (manual) ve system_deadline da ikisini birlikte artırır.
	e2 := startAnswering(t, envOpts{})
	p := e2.session()
	_, err := e2.g.ManualAdjust(e2.ctx, ManualAdjustRequest{SessionID: e2.sid, TeamID: e2.teams[0].ID, Delta: 3, Reason: "x",
		RequestID: uuid.New(), Actor: HostActor(e2.host)})
	require.NoError(t, err)
	q := e2.session()
	require.Equal(t, p.Version+1, q.Version)
	require.Equal(t, p.Rev+1, q.Rev)
	_, err = e2.answer(0, 0)
	require.NoError(t, err)
	e2.clock.Advance(21 * time.Second)
	r := e2.session()
	require.Equal(t, models.StatusLocked, r.Status)
	require.Equal(t, q.Version+1, r.Version, "system_deadline version'ı artırır")
	require.Equal(t, q.Rev+2, r.Rev, "cevap +1, system_deadline +1")
}

// (4) Eşzamanlı cevaplarda rev monoton artar: her kabul ayrı bir değer üretir, atlama/geri gitme yok.
func TestRevMonotonicUnderConcurrentAnswers(t *testing.T) {
	e := startAnswering(t, envOpts{teams: 5})
	sq := e.currentSQ()
	s0 := e.session()
	mark := e.notes.len()
	var wg sync.WaitGroup
	start := make(chan struct{})
	var mu sync.Mutex
	accepted := 0
	for ti := range e.teams {
		for k := 0; k < 4; k++ {
			wg.Add(1)
			go func(ti, k int) {
				defer wg.Done()
				<-start
				_, err := e.g.SubmitPlayerAnswer(e.ctx, PlayerAnswerRequest{SessionID: e.sid, TeamID: e.teams[ti].ID,
					DeviceID: uuid.New(), SQID: sq.ID, OptionID: e.opts[sq.GameQuestionID][k%3].ID, RequestID: uuid.New()})
				if err == nil {
					mu.Lock()
					accepted++
					mu.Unlock()
				}
			}(ti, k)
		}
	}
	close(start)
	wg.Wait()
	require.Equal(t, len(e.teams), accepted)
	s1 := e.session()
	require.Equal(t, s0.Version, s1.Version)
	require.Equal(t, s0.Rev+int64(accepted), s1.Rev)
	got := e.notes.since(mark)
	sort.Slice(got, func(i, j int) bool { return got[i] < got[j] })
	want := make([]int64, 0, accepted)
	for i := 1; i <= accepted; i++ {
		want = append(want, s0.Rev+int64(i))
	}
	require.Equal(t, want, got, "her kabul benzersiz ve ardışık bir rev üretir")
	// Sonraki geçiş rev'i geriye götürmez.
	res := e.must(ActionClose)
	require.Greater(t, res.Session.Rev, s1.Rev)
}
