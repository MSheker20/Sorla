package realtime

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Bu testler zamanlayıcı geri çağrılarının bayat çalışmasını doğrudan canlandırır: time.Timer.Stop,
// tetiklenip hub mutex'ini beklemekte olan geri çağrıyı durduramaz. Eski geri çağrı yeni pencereyi
// erken boşaltmamalı ve yeni host toleransı zamanlayıcısını iptal etmemelidir.

func drain(s *Subscriber) int {
	n := 0
	for {
		select {
		case <-s.ch:
			n++
		default:
			return n
		}
	}
}

func TestStaleFlushCallbackDoesNotFlushNewWindowEarly(t *testing.T) {
	h := NewHub(Config{Coalesce: time.Hour}) // gerçek zamanlayıcı test boyunca tetiklenmez
	defer h.Close()
	comp, sid := uuid.New(), uuid.New()
	s, _, err := h.Subscribe(SubscribeRequest{CompetitionID: comp, Role: RoleDisplay, Key: "d:1"})
	require.NoError(t, err)

	h.SessionChanged(comp, sid, 1, 1) // ilk görülen oturum: anında
	require.Equal(t, 1, drain(s))
	h.SessionChanged(comp, sid, 2, 1) // cevap: pencere A açılır
	h.mu.Lock()
	staleGen := h.channels[comp].flushGen
	h.mu.Unlock()
	h.SessionChanged(comp, sid, 3, 2) // geçiş: A iptal, anında
	require.Equal(t, 1, drain(s))
	h.SessionChanged(comp, sid, 4, 2) // cevap: pencere B açılır

	h.flushPending(comp, staleGen) // A'nın bayat geri çağrısı
	assert.Equal(t, 0, drain(s), "bayat geri çağrı yeni pencereyi boşaltmamalı")
	h.mu.Lock()
	c := h.channels[comp]
	assert.True(t, c.pending)
	assert.NotNil(t, c.flush)
	gen := c.flushGen
	h.mu.Unlock()

	h.flushPending(comp, gen) // B'nin kendi geri çağrısı
	require.Equal(t, 1, drain(s))
}

func TestStaleHostGraceCallbackDoesNotCancelNewTimer(t *testing.T) {
	h := NewHub(Config{HostGrace: time.Hour})
	defer h.Close()
	comp := uuid.New()
	disp, _, err := h.Subscribe(SubscribeRequest{CompetitionID: comp, Role: RoleDisplay, Key: "d:1"})
	require.NoError(t, err)

	host, _, err := h.Subscribe(SubscribeRequest{CompetitionID: comp, Role: RoleHost, Key: "h:1"})
	require.NoError(t, err)
	h.Unsubscribe(host) // zamanlayıcı A
	h.mu.Lock()
	staleGen := h.channels[comp].hostGen
	h.mu.Unlock()
	host, _, err = h.Subscribe(SubscribeRequest{CompetitionID: comp, Role: RoleHost, Key: "h:1"})
	require.NoError(t, err)
	h.Unsubscribe(host) // zamanlayıcı B
	drain(disp)

	h.hostGraceExpired(comp, staleGen) // A'nın bayat geri çağrısı
	assert.Equal(t, 0, drain(disp), "bayat geri çağrı erken `changed` göndermemeli")
	h.mu.Lock()
	c := h.channels[comp]
	assert.NotNil(t, c.hostTimer, "B iptal edilmemeli; aksi halde tolerans bitince display tazelenmez")
	gen := c.hostGen
	h.mu.Unlock()

	h.hostGraceExpired(comp, gen)
	assert.Equal(t, 1, drain(disp), "tolerans bitince display/play tazelenir")
}

// Kanal silinip yeniden kurulduğunda eski kanaldan kalan geri çağrı yeni kanalın penceresine eşleşmez.
func TestStaleFlushAfterChannelRecreated(t *testing.T) {
	h := NewHub(Config{Coalesce: time.Hour})
	defer h.Close()
	comp := uuid.New()
	s, _, err := h.Subscribe(SubscribeRequest{CompetitionID: comp, Role: RoleDisplay, Key: "d:1"})
	require.NoError(t, err)
	h.Publish(comp, 1, false)
	h.mu.Lock()
	staleGen := h.channels[comp].flushGen
	h.mu.Unlock()
	h.Publish(comp, 2, true)
	h.Unsubscribe(s) // kanal silinir
	s, _, err = h.Subscribe(SubscribeRequest{CompetitionID: comp, Role: RoleDisplay, Key: "d:1"})
	require.NoError(t, err)
	h.Publish(comp, 3, false)
	h.flushPending(comp, staleGen)
	assert.Equal(t, 0, drain(s))
}
