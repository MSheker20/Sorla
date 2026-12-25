package realtime_test

import (
	"context"
	"errors"
	"go/build"
	"strings"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/realtime"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// CODING_RULES §2: realtime, models dışında hiçbir internal pakete bağımlı olmaz. Oturum okuması
// realtime'da tanımlı küçük arayüzle (SessionFinder) enjekte edilir; repository bağlantısı
// kompozisyon kökündedir (cmd/api).
func TestRealtimeImportsOnlyModelsFromInternal(t *testing.T) {
	pkg, err := build.ImportDir(".", 0)
	require.NoError(t, err)
	const internal = "github.com/MSheker20/Sorla/backend/internal/"
	for _, imp := range pkg.Imports {
		if strings.HasPrefix(imp, internal) {
			assert.Equal(t, internal+"models", imp, "realtime yalnızca models'e bağımlı olabilir")
		}
	}
}

type fakeFinder struct {
	s     *models.GameSession
	err   error
	calls int
	ctxOK bool
}

func (f *fakeFinder) FindSession(ctx context.Context, id uuid.UUID) (*models.GameSession, error) {
	f.calls++
	_, f.ctxOK = ctx.Deadline()
	if f.err != nil {
		return nil, f.err
	}
	return f.s, nil
}

func TestNotifierSessionChangedUsesFinder(t *testing.T) {
	t.Parallel()
	h := realtime.NewHub(realtime.Config{})
	defer h.Close()
	comp := uuid.New()
	sid := uuid.New()
	f := &fakeFinder{s: &models.GameSession{ID: sid, GameID: comp, Rev: 9, Version: 1}}
	n := realtime.NewNotifier(h, f)
	s := sub(t, h, comp, realtime.RoleDisplay, "d:x")

	n.SessionChanged(sid, 4) // satırdaki rev daha büyük: o gönderilir
	ev, ok := next(t, s, time.Second)
	require.True(t, ok)
	assert.Equal(t, int64(9), ev.V)
	assert.True(t, f.ctxOK, "okuma süre sınırlı bağlamla yapılmalı")

	// Okuma hatası: olay gitmez, panik yok.
	f.err = errors.New("db down")
	n.SessionChanged(sid, 10)
	none(t, s, 30*time.Millisecond)
}

func TestNotifierHostConnectedFallsBackToFinder(t *testing.T) {
	t.Parallel()
	h := realtime.NewHub(realtime.Config{HostGrace: time.Millisecond})
	defer h.Close()
	time.Sleep(5 * time.Millisecond) // açılış toleransı geçsin
	comp := uuid.New()
	sid := uuid.New()
	f := &fakeFinder{s: &models.GameSession{ID: sid, GameID: comp}}
	n := realtime.NewNotifier(h, f)

	assert.False(t, n.HostConnected(sid))
	sub(t, h, comp, realtime.RoleHost, "h:x")
	assert.True(t, n.HostConnected(sid))
	assert.True(t, n.HostConnected(sid))
	assert.True(t, n.GameHostConnected(comp))
	assert.False(t, n.GameHostConnected(uuid.New()))
	assert.Equal(t, 2, f.calls, "eşleme kanal varken önbelleğe alınır; sonraki sorguda DB okunmaz")

	f.err = errors.New("db down")
	assert.True(t, n.HostConnected(uuid.New()), "okunamazsa true (yanlış alarm yok)")
}
