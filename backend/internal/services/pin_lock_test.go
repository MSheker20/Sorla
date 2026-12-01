package services

import (
	"context"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// PC §9.3: PIN kilidi (yarışma, istemci IP) başına; yarışma geneli eşik çok daha yüksektir.
// Grup kodunu bilen bir oyuncu kendi IP'sinden 5 yanlış PIN deneyerek başka ağdaki host'u kilitleyemez.

func pinEnv(t *testing.T, p PINPolicy) (*env, *Access, *FakeClock) {
	t.Helper()
	e := newEnv(t, envOpts{})
	clock := NewFakeClock(t0)
	a := NewAccess(testStore, clock).WithPINPolicy(p)
	require.NoError(t, a.SetHostPIN(context.Background(), e.comp.ID, "483915"))
	return e, a, clock
}

func login(a *Access, e *env, pin, ip string) (*HostLoginResult, error) {
	return a.HostLogin(context.Background(), HostLoginRequest{CompetitionID: e.comp.ID, PIN: pin, IP: ip})
}

func TestHostPINLockIsPerClientIP(t *testing.T) {
	e, a, clock := pinEnv(t, DefaultPINPolicy())
	// Host önceden giriş yapmış: kilit mevcut oturumu etkilemez.
	hostRes, err := login(a, e, "483915", "198.51.100.1")
	require.NoError(t, err)

	for i := 0; i < 4; i++ {
		_, err := login(a, e, "111222", "203.0.113.50")
		require.ErrorIs(t, err, ErrInvalidPIN)
	}
	_, err = login(a, e, "111222", "203.0.113.50")
	var pl *PINLockedError
	require.ErrorAs(t, err, &pl)
	assert.Equal(t, 15*time.Minute, pl.RetryAfter)
	// Aynı IP'den doğru PIN de 423 (kaba kuvvet o IP için yavaşlar).
	_, err = login(a, e, "483915", "203.0.113.50")
	require.ErrorIs(t, err, ErrPINLocked)
	// Başka IP'deki host girebilir ve önceki host oturumu geçerlidir.
	_, err = login(a, e, "483915", "198.51.100.2")
	require.NoError(t, err)
	_, err = a.AuthenticateHost(context.Background(), hostRes.Token)
	require.NoError(t, err)

	// Kilit süresi dolunca IP yeniden dener.
	clock.Advance(16 * time.Minute)
	_, err = login(a, e, "483915", "203.0.113.50")
	require.NoError(t, err)
}

func TestHostPINLockIPv6SameSlash64(t *testing.T) {
	e, a, _ := pinEnv(t, DefaultPINPolicy())
	for i := 0; i < 5; i++ {
		_, _ = login(a, e, "111222", "2001:db8:5:6::"+string(rune('a'+i)))
	}
	_, err := login(a, e, "483915", "2001:db8:5:6::ffff")
	require.ErrorIs(t, err, ErrPINLocked, "aynı /64 tek istemci sayılır")
	_, err = login(a, e, "483915", "2001:db8:5:7::1")
	require.NoError(t, err)
}

func TestHostPINCompetitionWideThreshold(t *testing.T) {
	e, a, clock := pinEnv(t, PINPolicy{IPMaxFailures: 5, MaxFailures: 12, LockFor: 15 * time.Minute})
	hostRes, err := login(a, e, "483915", "198.51.100.1")
	require.NoError(t, err)
	// 3 IP × 4 deneme = 12: hiçbir IP kendi eşiğine ulaşmadan yarışma eşiği dolar.
	var last error
	for ip := 0; ip < 3; ip++ {
		for i := 0; i < 4; i++ {
			_, last = login(a, e, "111222", "203.0.113."+string(rune('1'+ip)))
		}
	}
	var pl *PINLockedError
	require.ErrorAs(t, last, &pl, "12. hatalı deneme yarışma kilidini açar")
	_, err = login(a, e, "483915", "192.0.2.77")
	require.ErrorIs(t, err, ErrPINLocked, "yarışma kilidinde yeni giriş yok (kaba kuvvet üst sınırı)")
	_, err = a.AuthenticateHost(context.Background(), hostRes.Token)
	require.NoError(t, err, "zaten doğrulanmış host oturumu etkilenmez")

	// Admin PIN'i yeniden belirleyince tüm kilitler kalkar.
	require.NoError(t, a.SetHostPIN(context.Background(), e.comp.ID, "483915"))
	_, err = login(a, e, "483915", "203.0.113.1")
	require.NoError(t, err)
	var n int64
	require.NoError(t, e.db.Model(&models.HostPINAttempt{}).Where("competition_id = ?", e.comp.ID).Count(&n).Error)
	assert.Zero(t, n)
	_ = clock
}

func TestHostPINSuccessResetsOnlyOwnIP(t *testing.T) {
	e, a, _ := pinEnv(t, DefaultPINPolicy())
	for i := 0; i < 4; i++ {
		_, _ = login(a, e, "111222", "203.0.113.9")
	}
	_, err := login(a, e, "483915", "198.51.100.1")
	require.NoError(t, err)
	// 203.0.113.9 hâlâ 4 hatada: bir hata daha kilitler.
	_, err = login(a, e, "111222", "203.0.113.9")
	require.ErrorIs(t, err, ErrPINLocked)
}
