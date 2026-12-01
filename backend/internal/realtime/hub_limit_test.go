package realtime_test

import (
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/realtime"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Genel sınıra dayanmışken aynı belirteçle yeniden bağlanma reddedilmemeli: belirteç başına eleme
// yer açar, genel sınır elemeden SONRA denetlenir. Farklı belirteç (eleme yok) yine reddedilir.
func TestSubscribeAtGlobalLimitSameKeyReconnectEvictsFirst(t *testing.T) {
	t.Parallel()
	h := realtime.NewHub(realtime.Config{MaxStreams: 2, MaxPerToken: 1})
	defer h.Close()
	comp := uuid.New()

	oldA := sub(t, h, comp, realtime.RoleDisplay, "d:a")
	b := sub(t, h, comp, realtime.RoleDisplay, "d:b")
	require.Equal(t, 2, h.Streams())

	freshA, _, err := h.Subscribe(realtime.SubscribeRequest{CompetitionID: comp, Role: realtime.RoleDisplay, Key: "d:a"})
	require.NoError(t, err, "sınırdayken aynı anahtarla yeniden bağlanma kabul edilmeli")
	require.NotNil(t, freshA)
	_, ok := <-oldA.Events()
	assert.False(t, ok, "aynı anahtarın eski akışı elenmeli")
	assert.Equal(t, 2, h.Streams())

	_, _, err = h.Subscribe(realtime.SubscribeRequest{CompetitionID: comp, Role: realtime.RoleDisplay, Key: "d:c"})
	require.ErrorIs(t, err, realtime.ErrStreamLimit, "farklı anahtar eleme yapmaz; sınır doluyken reddedilir")
	assert.Equal(t, 2, h.Streams())

	// Ret hiçbir akışı kapatmamalı.
	h.Publish(comp, 5, true)
	for _, s := range []*realtime.Subscriber{freshA, b} {
		ev, ok := next(t, s, time.Second)
		require.True(t, ok)
		assert.Equal(t, int64(5), ev.V)
	}
}

// Belirteç başına sınırın altındaki aynı anahtar (eleme gerekmez) genel sınır doluyken reddedilir.
func TestSubscribeAtGlobalLimitSameKeyBelowPerTokenRejected(t *testing.T) {
	t.Parallel()
	h := realtime.NewHub(realtime.Config{MaxStreams: 2, MaxPerToken: 3})
	defer h.Close()
	comp := uuid.New()
	a := sub(t, h, comp, realtime.RoleDisplay, "d:a")
	sub(t, h, comp, realtime.RoleDisplay, "d:b")

	_, _, err := h.Subscribe(realtime.SubscribeRequest{CompetitionID: comp, Role: realtime.RoleDisplay, Key: "d:a"})
	require.ErrorIs(t, err, realtime.ErrStreamLimit)
	assert.Equal(t, 2, h.Streams())
	none(t, a, 20*time.Millisecond)
}
