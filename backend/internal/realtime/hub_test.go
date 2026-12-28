package realtime_test

import (
	"runtime"
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/realtime"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var _ services.Notifier = (*realtime.Notifier)(nil)

func sub(t *testing.T, h *realtime.Hub, comp uuid.UUID, role realtime.Role, key string) *realtime.Subscriber {
	t.Helper()
	s, _, err := h.Subscribe(realtime.SubscribeRequest{GameID: comp, Role: role, Key: key})
	require.NoError(t, err)
	return s
}

// next bir olay bekler; gelmezse testi düşürür.
func next(t *testing.T, s *realtime.Subscriber, within time.Duration) (realtime.Event, bool) {
	t.Helper()
	select {
	case ev, ok := <-s.Events():
		return ev, ok
	case <-time.After(within):
		t.Fatalf("no event within %s", within)
		return realtime.Event{}, false
	}
}

// none süre boyunca olay gelmediğini doğrular.
func none(t *testing.T, s *realtime.Subscriber, d time.Duration) {
	t.Helper()
	select {
	case ev, ok := <-s.Events():
		t.Fatalf("unexpected event %+v (open=%v)", ev, ok)
	case <-time.After(d):
	}
}

func TestCoalesceAnswersIntoSingleChangedWithLastV(t *testing.T) {
	h := realtime.NewHub(realtime.Config{Coalesce: 80 * time.Millisecond})
	defer h.Close()
	comp, sid := uuid.New(), uuid.New()
	s := sub(t, h, comp, realtime.RoleDisplay, "d:1")

	h.SessionChanged(comp, sid, 10, 3) // ilk görülen version: anında
	ev, ok := next(t, s, time.Second)
	require.True(t, ok)
	assert.Equal(t, realtime.Event{Kind: realtime.KindChanged, V: 10}, ev)

	start := time.Now()
	for v := int64(11); v <= 30; v++ { // 20 cevap kabulü: rev artar, version aynı
		h.SessionChanged(comp, sid, v, 3)
	}
	ev, ok = next(t, s, time.Second)
	require.True(t, ok)
	assert.Equal(t, int64(30), ev.V, "pencere sonundaki son v")
	assert.GreaterOrEqual(t, time.Since(start), 70*time.Millisecond, "birleştirilen olay pencereyi beklemeli")
	none(t, s, 200*time.Millisecond) // tek olay
}

func TestTransitionGoesImmediatelyAndCancelsPendingWindow(t *testing.T) {
	h := realtime.NewHub(realtime.Config{Coalesce: 400 * time.Millisecond})
	defer h.Close()
	comp, sid := uuid.New(), uuid.New()
	s := sub(t, h, comp, realtime.RoleHost, "h:1")

	h.SessionChanged(comp, sid, 1, 1)
	_, _ = next(t, s, time.Second)
	h.SessionChanged(comp, sid, 2, 1) // cevap: pencereye girer
	h.SessionChanged(comp, sid, 3, 1)
	start := time.Now()
	h.SessionChanged(comp, sid, 4, 2) // geçiş: version arttı
	ev, ok := next(t, s, time.Second)
	require.True(t, ok)
	assert.Equal(t, int64(4), ev.V)
	assert.Less(t, time.Since(start), 200*time.Millisecond, "geçiş birleştirmeyi beklememeli")
	none(t, s, 550*time.Millisecond) // bekleyen pencere iptal edildi

	// Daha eski bir version (yarışan okuma) geçiş sayılmaz.
	h.SessionChanged(comp, sid, 5, 1)
	none(t, s, 100*time.Millisecond)
	ev, _ = next(t, s, time.Second)
	assert.Equal(t, int64(5), ev.V)
}

func TestSlowClientIsDroppedAndHubNeverBlocks(t *testing.T) {
	h := realtime.NewHub(realtime.Config{Buffer: 8})
	defer h.Close()
	comp := uuid.New()
	slow := sub(t, h, comp, realtime.RolePlayer, "p:slow")
	fast := sub(t, h, comp, realtime.RolePlayer, "p:fast")

	var fastGot []int64
	fastDone := make(chan struct{})
	go func() {
		defer close(fastDone)
		for ev := range fast.Events() {
			fastGot = append(fastGot, ev.V)
		}
	}()

	done := make(chan struct{})
	go func() {
		defer close(done)
		for v := int64(1); v <= 50; v++ {
			h.Publish(comp, v, true)
			time.Sleep(time.Millisecond)
		}
	}()
	select {
	case <-done:
	case <-time.After(5 * time.Second):
		t.Fatal("publish blocked on slow subscriber")
	}

	n := 0
	for range slow.Events() { // arabellekteki olaylar boşalır, sonra kanal kapanır
		n++
	}
	assert.LessOrEqual(t, n, 8)
	assert.Equal(t, 1, h.Streams(), "yavaş abone düşürülmeli, hızlı kalmalı")
	h.Unsubscribe(slow) // düşürülmüş aboneyi yeniden kaldırmak güvenli

	h.Unsubscribe(fast)
	<-fastDone
	require.NotEmpty(t, fastGot)
	assert.Equal(t, int64(50), fastGot[len(fastGot)-1])
}

func TestStreamLimitsAndClose(t *testing.T) {
	h := realtime.NewHub(realtime.Config{MaxStreams: 5, MaxPerToken: 3})
	comp := uuid.New()
	a := sub(t, h, comp, realtime.RoleDisplay, "d:k")
	b := sub(t, h, comp, realtime.RoleDisplay, "d:k")
	c := sub(t, h, comp, realtime.RoleDisplay, "d:k")
	d := sub(t, h, comp, realtime.RoleDisplay, "d:k") // 4. akış en eskiyi kapatır
	_, ok := <-a.Events()
	assert.False(t, ok, "en eski akış kapanmalı")
	assert.Equal(t, 3, h.Streams())

	sub(t, h, comp, realtime.RolePlayer, "p:1")
	sub(t, h, comp, realtime.RolePlayer, "p:2")
	_, _, err := h.Subscribe(realtime.SubscribeRequest{GameID: comp, Role: realtime.RolePlayer, Key: "p:3"})
	assert.ErrorIs(t, err, realtime.ErrStreamLimit)

	h.Close()
	for _, s := range []*realtime.Subscriber{b, c, d} {
		_, ok := <-s.Events()
		assert.False(t, ok, "kapanışta tüm akışlar kapanır")
	}
	_, _, err = h.Subscribe(realtime.SubscribeRequest{GameID: comp, Role: realtime.RolePlayer, Key: "p:4"})
	assert.ErrorIs(t, err, realtime.ErrClosed)
	h.Publish(comp, 9, true) // kapalı hub'a yayın güvenli
	h.Close()                // ikinci kapanış güvenli
}

func TestRevokeSendsRevokedThenCloses(t *testing.T) {
	h := realtime.NewHub(realtime.Config{})
	defer h.Close()
	comp, team, other := uuid.New(), uuid.New(), uuid.New()
	disp := sub(t, h, comp, realtime.RoleDisplay, "d:x")
	p1, _, err := h.Subscribe(realtime.SubscribeRequest{GameID: comp, Role: realtime.RolePlayer, Key: "p:1", TeamID: team})
	require.NoError(t, err)
	p2, _, err := h.Subscribe(realtime.SubscribeRequest{GameID: comp, Role: realtime.RolePlayer, Key: "p:2", TeamID: other})
	require.NoError(t, err)

	h.Revoke("d:x")
	ev, ok := next(t, disp, time.Second)
	require.True(t, ok)
	assert.Equal(t, realtime.KindRevoked, ev.Kind)
	_, ok = next(t, disp, time.Second)
	assert.False(t, ok)

	h.RevokeTeam(team)
	ev, _ = next(t, p1, time.Second)
	assert.Equal(t, realtime.KindRevoked, ev.Kind)
	none(t, p2, 50*time.Millisecond)
	assert.Equal(t, 1, h.Streams())
}

func TestHostConnectedGraceAndChangedEvents(t *testing.T) {
	grace := 150 * time.Millisecond
	h := realtime.NewHub(realtime.Config{HostGrace: grace})
	defer h.Close()
	comp := uuid.New()
	assert.True(t, h.HostConnected(comp), "açılışta tolerans süresince true")
	time.Sleep(grace + 20*time.Millisecond)
	assert.False(t, h.HostConnected(comp))

	disp := sub(t, h, comp, realtime.RoleDisplay, "d:1")
	host := sub(t, h, comp, realtime.RoleHost, "h:1")
	ev, ok := next(t, disp, time.Second) // host geldi → display tazelenir
	require.True(t, ok)
	assert.Equal(t, realtime.KindChanged, ev.Kind)
	assert.True(t, h.HostConnected(comp))

	h.Unsubscribe(host)
	assert.True(t, h.HostConnected(comp), "kopuştan hemen sonra tolerans")
	none(t, disp, grace/2)
	ev, ok = next(t, disp, time.Second) // tolerans bitti → display tazelenir
	require.True(t, ok)
	assert.Equal(t, realtime.KindChanged, ev.Kind)
	assert.False(t, h.HostConnected(comp))

	// Tolerans içinde geri gelen host: sonradan `changed` gelmez (zamanlayıcı durdu).
	host = sub(t, h, comp, realtime.RoleHost, "h:1")
	_, _ = next(t, disp, time.Second)
	h.Unsubscribe(host)
	host = sub(t, h, comp, realtime.RoleHost, "h:1")
	_, _ = next(t, disp, time.Second)
	none(t, disp, grace+50*time.Millisecond)
	assert.True(t, h.HostConnected(comp))
}

func TestInitialVIsSeededAndReturned(t *testing.T) {
	h := realtime.NewHub(realtime.Config{})
	defer h.Close()
	comp := uuid.New()
	_, v, err := h.Subscribe(realtime.SubscribeRequest{GameID: comp, Role: realtime.RoleDisplay, Key: "d:1", V: 7})
	require.NoError(t, err)
	assert.Equal(t, int64(7), v)
	h.Publish(comp, 9, false)
	_, v, err = h.Subscribe(realtime.SubscribeRequest{GameID: comp, Role: realtime.RoleDisplay, Key: "d:2", V: 3})
	require.NoError(t, err)
	assert.Equal(t, int64(9), v, "kanalın son v'si daha büyükse o döner")
}

func TestConcurrentSubscribersAndPublishersRace(t *testing.T) {
	h := realtime.NewHub(realtime.Config{Coalesce: 5 * time.Millisecond, Buffer: 4, HostGrace: 10 * time.Millisecond})
	comps := []uuid.UUID{uuid.New(), uuid.New()}
	sids := []uuid.UUID{uuid.New(), uuid.New()}
	var wg sync.WaitGroup
	stop := make(chan struct{})
	for p := 0; p < 4; p++ {
		wg.Add(1)
		go func(p int) {
			defer wg.Done()
			for v := int64(1); ; v++ {
				select {
				case <-stop:
					return
				default:
				}
				i := int(v) % 2
				h.SessionChanged(comps[i], sids[i], v, v/10)
				if v%7 == 0 {
					h.Revoke("p:" + uuid.NewString())
				}
				h.HostConnected(comps[i])
			}
		}(p)
	}
	for c := 0; c < 30; c++ {
		wg.Add(1)
		go func(c int) {
			defer wg.Done()
			role := realtime.Role(c%3 + 1)
			for i := 0; i < 20; i++ {
				s, _, err := h.Subscribe(realtime.SubscribeRequest{GameID: comps[c%2], Role: role, Key: "k" + uuid.NewString()})
				if err != nil {
					return
				}
				for j := 0; j < 3; j++ {
					select {
					case <-s.Events():
					case <-time.After(5 * time.Millisecond):
					}
				}
				h.Unsubscribe(s)
			}
		}(c)
	}
	time.Sleep(300 * time.Millisecond)
	close(stop)
	wg.Wait()
	h.Close()
	assert.Equal(t, 0, h.Streams())
}

func TestNoGoroutineLeakAfterConnectDisconnectCycles(t *testing.T) {
	base := runtime.NumGoroutine()
	h := realtime.NewHub(realtime.Config{Coalesce: 2 * time.Millisecond, HostGrace: 5 * time.Millisecond})
	comp, sid := uuid.New(), uuid.New()
	for i := 0; i < 300; i++ {
		role := realtime.Role(i%3 + 1)
		s, _, err := h.Subscribe(realtime.SubscribeRequest{GameID: comp, Role: role, Key: "k"})
		require.NoError(t, err)
		h.SessionChanged(comp, sid, int64(i), 1)
		h.Unsubscribe(s)
	}
	// Bekleyen pencere ve host toleransı zamanlayıcıları açıkken kapat.
	s := sub(t, h, comp, realtime.RoleHost, "h")
	h.SessionChanged(comp, sid, 1000, 1)
	h.Unsubscribe(s)
	h.Close()

	deadline := time.Now().Add(3 * time.Second)
	for runtime.NumGoroutine() > base && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	assert.LessOrEqual(t, runtime.NumGoroutine(), base, "goroutine sızıntısı")
}

// Display/ikinci kumanda gelip gidince host'un display_connected ve host_devices göstergesi tazelenir;
// player akışı host'a olay düşürmez, display'e de bağlantı olayı gitmez.
func TestHostNotifiedOnDisplayAndHostConnections(t *testing.T) {
	h := realtime.NewHub(realtime.Config{})
	defer h.Close()
	comp := uuid.New()
	host := sub(t, h, comp, realtime.RoleHost, "h:1")

	disp := sub(t, h, comp, realtime.RoleDisplay, "d:1")
	ev, ok := next(t, host, time.Second)
	require.True(t, ok)
	assert.Equal(t, realtime.KindChanged, ev.Kind)

	phone := sub(t, h, comp, realtime.RoleHost, "h:2")
	_, ok = next(t, host, time.Second)
	require.True(t, ok, "ikinci kumanda geldi")
	none(t, disp, 50*time.Millisecond)

	player := sub(t, h, comp, realtime.RolePlayer, "p:1")
	none(t, host, 50*time.Millisecond)
	h.Unsubscribe(player)
	none(t, host, 50*time.Millisecond)

	h.Unsubscribe(disp)
	_, ok = next(t, host, time.Second)
	require.True(t, ok, "display ayrıldı")
	_, ok = next(t, phone, time.Second)
	require.True(t, ok, "telefon da tazelenir")
}

func TestTeamAnsweredWakesOnlyThatTeamsPhones(t *testing.T) {
	h := realtime.NewHub(realtime.Config{Coalesce: 40 * time.Millisecond})
	defer h.Close()
	comp, sid := uuid.New(), uuid.New()
	teamA, teamB, teamC := uuid.New(), uuid.New(), uuid.New()
	phone := func(key string, team uuid.UUID) *realtime.Subscriber {
		t.Helper()
		s, _, err := h.Subscribe(realtime.SubscribeRequest{GameID: comp, Role: realtime.RolePlayer, Key: key, TeamID: team})
		require.NoError(t, err)
		return s
	}
	host, display := sub(t, h, comp, realtime.RoleHost, "h:1"), sub(t, h, comp, realtime.RoleDisplay, "d:1")
	_, _ = next(t, host, time.Second) // display bağlandı
	a1, a2, b, c := phone("p:a1", teamA), phone("p:a2", teamA), phone("p:b", teamB), phone("p:c", teamC)
	everyone := []*realtime.Subscriber{host, display, a1, a2, b, c}
	expect := func(v int64, subs ...*realtime.Subscriber) {
		t.Helper()
		for _, s := range subs {
			ev, ok := next(t, s, time.Second)
			require.True(t, ok)
			assert.Equal(t, realtime.Event{Kind: realtime.KindChanged, V: v}, ev)
		}
	}

	h.SessionChanged(comp, sid, 1, 1)
	expect(1, everyone...)

	// Aynı pencerede iki grup: ikisinin bütün telefonları, host ve display alır; üçüncü grup almaz.
	h.TeamAnswered(comp, sid, teamA, 2, 1)
	h.TeamAnswered(comp, sid, teamB, 3, 1)
	expect(3, host, display, a1, a2, b)
	none(t, c, 80*time.Millisecond)

	// Alıcılar sonraki pencereye taşınmaz.
	h.TeamAnswered(comp, sid, teamC, 4, 1)
	expect(4, host, display, c)
	none(t, a1, 80*time.Millisecond)

	// Aynı pencerede herkesi ilgilendiren değişiklik varsa kimse atlanmaz.
	h.TeamAnswered(comp, sid, teamA, 5, 1)
	h.SessionChanged(comp, sid, 6, 1)
	expect(6, everyone...)

	// Geçiş önce cevap bildiriminde görülürse de herkese anında gider.
	h.TeamAnswered(comp, sid, teamA, 7, 2)
	expect(7, everyone...)
	none(t, c, 80*time.Millisecond)
}
