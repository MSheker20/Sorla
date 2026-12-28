package services

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func (se *studioEnv) player(token string) *PlayerPrincipal {
	se.t.Helper()
	p, err := se.access.AuthenticatePlayer(se.ctx, token)
	require.NoError(se.t, err)
	return p
}

func (se *studioEnv) act(hp *HostPrincipal, action string) {
	se.t.Helper()
	s, err := se.game.LatestSession(se.ctx, hp.GameID)
	require.NoError(se.t, err)
	_, err = se.game.Act(se.ctx, ActionRequest{SessionID: s.ID, Action: action, FromVersion: s.Version, RequestID: uuid.New(),
		Actor: HostActor(hp.SessionID)})
	require.NoError(se.t, err, action)
}

// Yoklaması kesilen grup 30 sn sonra kopuk görünür; lobide 2 dk sonra silinir, oyun başladıysa kalır.
func TestPresence(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	res := se.quick()
	pin := *res.Game.PIN
	a, err := se.access.JoinOpen(se.ctx, pin, "A", "")
	require.NoError(t, err)
	b, err := se.access.JoinOpen(se.ctx, pin, "B", "")
	require.NoError(t, err)
	c, err := se.access.JoinOpen(se.ctx, pin, "C", "")
	require.NoError(t, err)
	joins := len(se.rev.snapshot(&se.rev.presence)) // katılımlar da yalnız host ve display'i uyandırır
	pa, pb := se.player(a.Token), se.player(b.Token)
	se.access.PlayerPing(pa)
	se.access.PlayerPing(pb)

	se.clock.Advance(29 * time.Second)
	assert.False(t, se.access.TeamOffline(a.Team.ID))
	se.access.PlayerPing(pb)
	se.clock.Advance(time.Second)
	assert.True(t, se.access.TeamOffline(a.Team.ID))
	assert.False(t, se.access.TeamOffline(b.Team.ID))
	se.access.SweepPresence(se.ctx)
	se.access.SweepPresence(se.ctx)
	assert.Equal(t, []uuid.UUID{res.Game.ID}, se.rev.snapshot(&se.rev.presence)[joins:], "kopuş bir kez duyurulur")
	se.access.PlayerPing(pa)
	assert.Len(t, se.rev.snapshot(&se.rev.presence)[joins:], 2, "dönüş hemen duyurulur")

	se.clock.Advance(100 * time.Second)
	se.access.PlayerPing(pb)
	se.clock.Advance(20 * time.Second)
	se.access.SweepPresence(se.ctx)
	_, err = se.access.AuthenticatePlayer(se.ctx, a.Token)
	require.ErrorIs(t, err, ErrUnauthorized, "lobide 2 dk kopuk grup çıkar")
	assert.Contains(t, se.rev.snapshot(&se.rev.teams), a.Team.ID)
	se.player(b.Token)
	se.player(c.Token) // hiç yoklamamış (eski sürüm) telefon çıkarılmaz

	se.act(se.hostPrincipal(*res.HostToken), ActionShowQuestion)
	se.clock.Advance(3 * time.Minute)
	se.access.SweepPresence(se.ctx)
	assert.True(t, se.access.TeamOffline(b.Team.ID))
	se.player(b.Token)
}

// Host onayı olmadan dönülmez; onayla eski telefon düşer. Çıkan gruba dönülemez, katılım kapalıyken dönülür.
func TestRejoin(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	res := se.quick()
	pin := *res.Game.PIN
	a, err := se.access.JoinOpen(se.ctx, pin, "Mavi", "")
	require.NoError(t, err)
	require.NoError(t, se.access.SetJoinClosed(se.ctx, res.Game.ID, true))

	_, err = se.access.RequestRejoin(se.ctx, pin, "Yok")
	require.ErrorIs(t, err, ErrRejoinUnavailable)
	tok, err := se.access.RequestRejoin(se.ctx, pin, " mavi ")
	require.NoError(t, err)
	_, err = se.access.RequestRejoin(se.ctx, pin, "Mavi")
	require.ErrorIs(t, err, ErrRejoinPending)
	j, err := se.access.ClaimRejoin(se.ctx, tok)
	require.NoError(t, err)
	assert.Nil(t, j, "onay bekliyor")
	list := se.access.PendingRejoins(res.Game.ID)
	require.Len(t, list, 1)
	assert.Equal(t, a.Team.ID, list[0].TeamID)
	require.ErrorIs(t, se.access.DecideRejoin(uuid.New(), list[0].ID, true), ErrNotFound, "başka oyunun host'u")
	require.NoError(t, se.access.DecideRejoin(res.Game.ID, list[0].ID, true))
	assert.Empty(t, se.access.PendingRejoins(res.Game.ID))
	j, err = se.access.ClaimRejoin(se.ctx, tok)
	require.NoError(t, err)
	assert.Equal(t, a.Team.ID, se.player(j.Token).TeamID)
	_, err = se.access.AuthenticatePlayer(se.ctx, a.Token)
	require.ErrorIs(t, err, ErrUnauthorized)
	_, err = se.access.ClaimRejoin(se.ctx, tok)
	require.ErrorIs(t, err, ErrRejoinDenied, "tek kullanım")

	// Ret ve süre dolması.
	tok, err = se.access.RequestRejoin(se.ctx, pin, "Mavi")
	require.NoError(t, err)
	require.NoError(t, se.access.DecideRejoin(res.Game.ID, se.access.PendingRejoins(res.Game.ID)[0].ID, false))
	_, err = se.access.ClaimRejoin(se.ctx, tok)
	require.ErrorIs(t, err, ErrRejoinDenied)
	tok, err = se.access.RequestRejoin(se.ctx, pin, "Mavi")
	require.NoError(t, err)
	se.clock.Advance(rejoinTTL)
	_, err = se.access.ClaimRejoin(se.ctx, tok)
	require.ErrorIs(t, err, ErrRejoinDenied)

	// Onaydan sonra grup çıkarsa belirteç verilmez.
	tok, err = se.access.RequestRejoin(se.ctx, pin, "Mavi")
	require.NoError(t, err)
	require.NoError(t, se.access.DecideRejoin(res.Game.ID, se.access.PendingRejoins(res.Game.ID)[0].ID, true))
	require.NoError(t, se.access.RevokePlayerDevice(se.ctx, se.player(j.Token)))
	_, err = se.access.ClaimRejoin(se.ctx, tok)
	require.ErrorIs(t, err, ErrRejoinUnavailable)
}

// Yeni grup katılınca öteki telefonlar yalnız sıralama gösterirken uyandırılır (PC §7.3).
func TestJoinWakesPhonesOnlyOnStandings(t *testing.T) {
	se := newStudioEnv(t, 1, 0)
	res := se.quick()
	hp := se.hostPrincipal(*res.HostToken)
	n := 0
	joinWakesAll := func() bool {
		t.Helper()
		n++
		content, presence := len(se.rev.snapshot(&se.rev.content)), len(se.rev.snapshot(&se.rev.presence))
		_, err := se.access.JoinOpen(se.ctx, *res.Game.PIN, "Grup "+string(rune('A'+n)), "")
		require.NoError(t, err)
		content, presence = len(se.rev.snapshot(&se.rev.content))-content, len(se.rev.snapshot(&se.rev.presence))-presence
		require.Equal(t, 1, content+presence, "host ve display her katılımda uyanır")
		return content == 1
	}
	setPlayers := func(on bool) {
		t.Helper()
		s, err := se.game.LatestSession(se.ctx, hp.GameID)
		require.NoError(t, err)
		_, err = se.game.Act(se.ctx, ActionRequest{SessionID: s.ID, Action: ActionSetPlayersEnabled, Enabled: &on, FromVersion: s.Version,
			RequestID: uuid.New(), Actor: HostActor(hp.SessionID)})
		require.NoError(t, err)
	}
	assert.False(t, joinWakesAll(), "lobi")
	for _, a := range []string{ActionShowQuestion, ActionStartTimer, ActionReveal} {
		se.act(hp, a)
		assert.False(t, joinWakesAll(), a)
	}
	setPlayers(false)
	assert.True(t, joinWakesAll(), "yarışmacı ekranı kapalı: sıra kartı görünür")
	setPlayers(true)
	se.act(hp, ActionShowScoreboard)
	assert.True(t, joinWakesAll(), "puan tablosu")
}
