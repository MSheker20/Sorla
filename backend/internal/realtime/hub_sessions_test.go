package realtime

import (
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Oturum önbelleği (Hub.sessions) kanal ömrüne bağlıdır: son abone ayrılıp bekleyen pencere ve host
// toleransı da bitince girdiler silinir; harita yük altında oturum başına sınırsız büyümez.

func cachedSessions(h *Hub) int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.sessions)
}

func TestSessionCacheClearedWhenLastSubscriberLeaves(t *testing.T) {
	h := NewHub(Config{Coalesce: time.Hour})
	defer h.Close()
	comp, sid := uuid.New(), uuid.New()
	s, _, err := h.Subscribe(SubscribeRequest{CompetitionID: comp, Role: RoleDisplay, Key: "d:1"})
	require.NoError(t, err)

	h.SessionChanged(comp, sid, 1, 1)
	_, ok := h.SessionCompetition(sid)
	require.True(t, ok)
	require.Equal(t, 1, cachedSessions(h))

	h.Unsubscribe(s)
	assert.Equal(t, 0, cachedSessions(h), "son abone ayrılınca oturum önbelleği temizlenmeli")
	_, ok = h.SessionCompetition(sid)
	assert.False(t, ok)
}

func TestSessionCacheKeptWhilePendingWindowThenCleared(t *testing.T) {
	h := NewHub(Config{Coalesce: time.Hour})
	defer h.Close()
	comp, sid := uuid.New(), uuid.New()
	s, _, err := h.Subscribe(SubscribeRequest{CompetitionID: comp, Role: RoleDisplay, Key: "d:1"})
	require.NoError(t, err)
	h.SessionChanged(comp, sid, 1, 1)
	h.SessionChanged(comp, sid, 2, 1) // pencere açık
	h.Unsubscribe(s)
	require.Equal(t, 1, cachedSessions(h), "bekleyen pencere varken kanal ve önbellek yaşar")

	h.mu.Lock()
	gen := h.channels[comp].flushGen
	h.mu.Unlock()
	h.flushPending(comp, gen)
	assert.Equal(t, 0, cachedSessions(h))
}

func TestSessionCacheKeptDuringHostGraceThenCleared(t *testing.T) {
	h := NewHub(Config{HostGrace: time.Hour})
	defer h.Close()
	comp, sid := uuid.New(), uuid.New()
	host, _, err := h.Subscribe(SubscribeRequest{CompetitionID: comp, Role: RoleHost, Key: "h:1"})
	require.NoError(t, err)
	h.SessionChanged(comp, sid, 1, 1)
	h.Unsubscribe(host)
	require.Equal(t, 1, cachedSessions(h), "host toleransı sürerken kanal ve önbellek yaşar")
	assert.True(t, h.HostConnected(comp))

	h.mu.Lock()
	gen := h.channels[comp].hostGen
	h.mu.Unlock()
	h.hostGraceExpired(comp, gen)
	assert.Equal(t, 0, cachedSessions(h), "tolerans dolunca temizlenir")
}

// Kanal silindikten sonra gelen bayat host toleransı geri çağrısı yeni kanalın önbelleğine dokunmaz.
func TestStaleHostGraceAfterRecreateKeepsNewSessionCache(t *testing.T) {
	h := NewHub(Config{HostGrace: time.Hour})
	defer h.Close()
	comp, sid := uuid.New(), uuid.New()
	host, _, err := h.Subscribe(SubscribeRequest{CompetitionID: comp, Role: RoleHost, Key: "h:1"})
	require.NoError(t, err)
	h.Unsubscribe(host)
	h.mu.Lock()
	staleGen := h.channels[comp].hostGen
	h.mu.Unlock()
	h.hostGraceExpired(comp, staleGen) // kanal silinir

	disp, _, err := h.Subscribe(SubscribeRequest{CompetitionID: comp, Role: RoleDisplay, Key: "d:1"})
	require.NoError(t, err)
	h.SessionChanged(comp, sid, 1, 1)
	drain(disp)
	h.hostGraceExpired(comp, staleGen) // ikinci (bayat) teslim
	assert.Equal(t, 1, cachedSessions(h))
	assert.Equal(t, 0, drain(disp))
}

func TestSessionChangedWithoutSubscribersIsNotCached(t *testing.T) {
	h := NewHub(Config{})
	defer h.Close()
	for i := 0; i < 100; i++ {
		h.SessionChanged(uuid.New(), uuid.New(), 1, 1)
		h.RememberSession(uuid.New(), uuid.New())
	}
	assert.Equal(t, 0, cachedSessions(h))
	h.mu.Lock()
	assert.Empty(t, h.channels)
	h.mu.Unlock()
}

func TestRememberSessionCachedOnlyWithChannel(t *testing.T) {
	h := NewHub(Config{})
	defer h.Close()
	comp, sid := uuid.New(), uuid.New()
	s, _, err := h.Subscribe(SubscribeRequest{CompetitionID: comp, Role: RolePlayer, Key: "p:1"})
	require.NoError(t, err)
	h.RememberSession(sid, comp)
	got, ok := h.SessionCompetition(sid)
	require.True(t, ok)
	assert.Equal(t, comp, got)
	h.Unsubscribe(s)
	assert.Equal(t, 0, cachedSessions(h))
}

// Eşzamanlı abone/yayın döngüsü bittikten ve zamanlayıcılar boşaldıktan sonra önbellek boşalmalı.
func TestSessionCacheDrainsAfterConcurrentChurn(t *testing.T) {
	h := NewHub(Config{Coalesce: 2 * time.Millisecond, HostGrace: 5 * time.Millisecond})
	defer h.Close()
	comps := []uuid.UUID{uuid.New(), uuid.New(), uuid.New()}
	var wg sync.WaitGroup
	for g := 0; g < 12; g++ {
		wg.Add(1)
		go func(g int) {
			defer wg.Done()
			for i := 0; i < 100; i++ {
				comp := comps[(g+i)%len(comps)]
				s, _, err := h.Subscribe(SubscribeRequest{CompetitionID: comp, Role: Role(i%3 + 1), Key: uuid.NewString()})
				if err != nil {
					return
				}
				sid := uuid.New()
				h.SessionChanged(comp, sid, int64(i), int64(i/5))
				h.SessionChanged(comp, sid, int64(i+1), int64(i/5))
				h.RememberSession(uuid.New(), comp)
				_, _ = h.SessionCompetition(sid)
				h.HostConnected(comp)
				h.Unsubscribe(s)
			}
		}(g)
	}
	wg.Wait()
	require.Eventually(t, func() bool {
		h.mu.Lock()
		defer h.mu.Unlock()
		return len(h.channels) == 0 && len(h.sessions) == 0
	}, 2*time.Second, 5*time.Millisecond, "zamanlayıcılar bitince kanal ve oturum önbelleği boşalmalı")
}
