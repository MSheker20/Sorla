package realtime_test

import (
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/realtime"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Aynı belirteçle yeniden bağlanma (PC §7.4): sınırı aşan yeni akış en eskiyi kapatır. Kapanan akış
// kanalın son abonesiyse kanal silinir; yeni akış silinmiş kanala değil canlı kanala eklenmelidir,
// aksi halde hiçbir olay almaz.
func TestReconnectSameTokenReceivesEvents(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name    string
		role    realtime.Role
		key     string
		publish func(h *realtime.Hub, comp uuid.UUID)
		wantV   int64
	}{
		{
			name:    "display_immediate_publish",
			role:    realtime.RoleDisplay,
			key:     "d:k",
			publish: func(h *realtime.Hub, comp uuid.UUID) { h.Publish(comp, 7, true) },
			wantV:   7,
		},
		{
			name:    "display_coalesced_publish",
			role:    realtime.RoleDisplay,
			key:     "d:k",
			publish: func(h *realtime.Hub, comp uuid.UUID) { h.Publish(comp, 8, false) },
			wantV:   8,
		},
		{
			name:    "player_session_changed",
			role:    realtime.RolePlayer,
			key:     "p:dev",
			publish: func(h *realtime.Hub, comp uuid.UUID) { h.SessionChanged(comp, uuid.New(), 9, 1) },
			wantV:   9,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			h := realtime.NewHub(realtime.Config{MaxPerToken: 1, Coalesce: 20 * time.Millisecond})
			defer h.Close()
			comp := uuid.New() // host bağlı değil: kanalda bekleyen iş yok

			old := sub(t, h, comp, tc.role, tc.key)
			fresh := sub(t, h, comp, tc.role, tc.key)
			_, ok := <-old.Events()
			require.False(t, ok, "en eski akış kapanmalı")
			assert.Equal(t, 1, h.Streams())

			tc.publish(h, comp)
			ev, ok := next(t, fresh, time.Second)
			require.True(t, ok, "yeni akış açık kalmalı")
			assert.Equal(t, realtime.Event{Kind: realtime.KindChanged, V: tc.wantV}, ev)
		})
	}
}

// Host aynı oturum belirteciyle yeniden bağlanınca host_connected true kalır ve olaylar yeni akışa gider.
func TestHostReconnectSameTokenStaysConnected(t *testing.T) {
	t.Parallel()
	h := realtime.NewHub(realtime.Config{MaxPerToken: 1, HostGrace: time.Hour})
	defer h.Close()
	comp := uuid.New()

	old := sub(t, h, comp, realtime.RoleHost, "h:s")
	fresh := sub(t, h, comp, realtime.RoleHost, "h:s")
	_, ok := <-old.Events()
	require.False(t, ok)
	assert.True(t, h.HostConnected(comp))

	h.Publish(comp, 3, true)
	ev, ok := next(t, fresh, time.Second)
	require.True(t, ok)
	assert.Equal(t, int64(3), ev.V)
}

// Belirteç sınırı tüm yarışmalar genelindedir: aynı anahtar başka yarışma kanalına bağlanınca eski
// yarışmadaki akış kapanır, yeni akış kendi kanalının olaylarını alır, eski kanalın olaylarını almaz.
func TestPerTokenLimitAcrossCompetitions(t *testing.T) {
	t.Parallel()
	h := realtime.NewHub(realtime.Config{MaxPerToken: 1})
	defer h.Close()
	compA, compB := uuid.New(), uuid.New()
	other := sub(t, h, compA, realtime.RoleDisplay, "d:other") // farklı anahtar etkilenmez

	old := sub(t, h, compA, realtime.RoleDisplay, "d:k")
	fresh := sub(t, h, compB, realtime.RoleDisplay, "d:k")
	_, ok := <-old.Events()
	require.False(t, ok, "diğer yarışmadaki aynı anahtarlı akış kapanmalı")
	assert.Equal(t, 2, h.Streams())

	h.Publish(compB, 5, true)
	ev, ok := next(t, fresh, time.Second)
	require.True(t, ok)
	assert.Equal(t, int64(5), ev.V)

	h.Publish(compA, 6, true)
	ev, ok = next(t, other, time.Second)
	require.True(t, ok)
	assert.Equal(t, int64(6), ev.V)
	none(t, fresh, 50*time.Millisecond)

	// Geri dönüş: aynı anahtar A'ya yeniden bağlanınca B'deki akış kapanır, B kanalı son abonesini
	// kaybedip silinse de A'daki yeni akış olay alır.
	back := sub(t, h, compA, realtime.RoleDisplay, "d:k")
	_, ok = <-fresh.Events()
	require.False(t, ok)
	h.Publish(compA, 7, true)
	ev, ok = next(t, back, time.Second)
	require.True(t, ok)
	assert.Equal(t, int64(7), ev.V)
}
