package services

import (
	"context"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNormalizeJoinCode(t *testing.T) {
	tests := []struct {
		in   string
		want string
		ok   bool
	}{
		{"ABCD-EFGH", "ABCDEFGH", true},
		{"abcd efgh", "ABCDEFGH", true},
		{"  ab12-cd34 ", "AB12CD34", true},
		{"OILOILOI", "01101101", true}, // O→0, I→1, L→1
		{"ABCDEFG", "", false},         // kısa
		{"ABCDEFGHJ", "", false},       // uzun
		{"ABCDEFGU", "", false},        // U alfabede yok
		{"ABCD!FGH", "", false},
		{"", "", false},
	}
	for _, tt := range tests {
		got, ok := NormalizeJoinCode(tt.in)
		assert.Equal(t, tt.ok, ok, tt.in)
		assert.Equal(t, tt.want, got, tt.in)
	}
}

func TestGenerateJoinCode(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 200; i++ {
		c, err := GenerateJoinCode()
		require.NoError(t, err)
		n, ok := NormalizeJoinCode(c)
		require.True(t, ok, c)
		require.Equal(t, c, n, "üretilen kod normalleştirmeyle değişmemeli")
		seen[c] = true
	}
	assert.Greater(t, len(seen), 190)
}

func TestValidatePIN(t *testing.T) {
	tests := []struct {
		pin string
		err *Error
	}{
		{"483915", nil},
		{"48391572", nil},
		{"12345", ErrValidation},
		{"123456789", ErrValidation},
		{"12a456", ErrValidation},
		{"000000", ErrWeakPIN},
		{"123456", ErrWeakPIN},
		{"98765432", ErrWeakPIN},
	}
	for _, tt := range tests {
		err := ValidatePIN(tt.pin)
		if tt.err == nil {
			assert.NoError(t, err, tt.pin)
		} else {
			assert.ErrorIs(t, err, tt.err, tt.pin)
		}
	}
}

func TestTokenKindAndHash(t *testing.T) {
	assert.Equal(t, "host", TokenKind("shk_x"))
	assert.Equal(t, "player", TokenKind("spk_x"))
	assert.Equal(t, "display", TokenKind("sdk_x"))
	assert.Equal(t, "", TokenKind("eyJ.a.b"))
	tok, hash, err := newToken(PrefixHost)
	require.NoError(t, err)
	assert.Equal(t, hashToken(tok), hash)
	assert.Len(t, hash, 64)
	assert.NotEqual(t, tok, hash)
}

func TestHostPINLockWindowExpires(t *testing.T) {
	e := newEnv(t, envOpts{})
	clock := NewFakeClock(t0)
	a := NewAccess(testStore, clock)
	ctx := context.Background()
	require.NoError(t, a.SetHostPIN(ctx, e.comp.ID, "483915"))
	bad := HostLoginRequest{CompetitionID: e.comp.ID, PIN: "111222"}
	for i := 0; i < 4; i++ {
		_, err := a.HostLogin(ctx, bad)
		require.ErrorIs(t, err, ErrInvalidPIN)
	}
	_, err := a.HostLogin(ctx, bad)
	var pl *PINLockedError
	require.ErrorAs(t, err, &pl)
	assert.Equal(t, 15*time.Minute, pl.RetryAfter)
	_, err = a.HostLogin(ctx, HostLoginRequest{CompetitionID: e.comp.ID, PIN: "483915"})
	require.ErrorIs(t, err, ErrPINLocked)
	clock.Advance(16 * time.Minute)
	res, err := a.HostLogin(ctx, HostLoginRequest{CompetitionID: e.comp.ID, PIN: "483915"})
	require.NoError(t, err)
	p, err := a.AuthenticateHost(ctx, res.Token)
	require.NoError(t, err)
	assert.Equal(t, e.comp.ID, p.CompetitionID)
	// Başarılı giriş sayacı sıfırlar.
	var c models.Competition
	require.NoError(t, testStore.DB().First(&c, "id = ?", e.comp.ID).Error)
	assert.Equal(t, 0, c.HostPINFailedCount)
	// Süresi dolan oturum geçersiz.
	clock.Advance(13 * time.Hour)
	_, err = a.AuthenticateHost(ctx, res.Token)
	assert.ErrorIs(t, err, ErrUnauthorized)
}
