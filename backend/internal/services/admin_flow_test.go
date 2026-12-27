package services

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
)

// singleAdmin admin@example.test hesabını verilen parolayla hazırlar.
func singleAdmin(t *testing.T, password string) models.User {
	t.Helper()
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.MinCost)
	require.NoError(t, err)
	var u models.User
	if err := testStore.DB().First(&u, "email = ?", "admin@example.test").Error; err != nil {
		u = models.User{Email: "admin@example.test", Name: "Yönetici", PasswordHash: string(hash), TokenVersion: 1}
		require.NoError(t, testStore.DB().Create(&u).Error)
		return u
	}
	require.NoError(t, testStore.DB().Model(&u).Updates(map[string]any{"password_hash": string(hash)}).Error)
	require.NoError(t, testStore.DB().First(&u, "id = ?", u.ID).Error)
	return u
}

func TestAdminLoginFlow(t *testing.T) {
	ctx := context.Background()
	u := singleAdmin(t, "dogru-parola-2026")
	clock := NewFakeClock(t0)
	a, err := NewAuth(AuthOptions{Store: testStore, Clock: clock, Secret: strings.Repeat("k", 32), BcryptCost: bcrypt.MinCost})
	require.NoError(t, err)

	// Aynı e-postayla ikinci hesap reddedilir (S42: çok hesap, e-posta benzersiz).
	err = testStore.DB().Create(&models.User{Email: u.Email, Name: "x", PasswordHash: "h", TokenVersion: 1}).Error
	require.Error(t, err)

	for _, c := range []struct{ email, pw string }{{u.Email, "yanlis-parola-1"}, {"yok@example.test", "dogru-parola-2026"},
		{"", "x"}, {u.Email, strings.Repeat("p", 200)}} {
		_, err := a.Login(ctx, c.email, c.pw)
		require.ErrorIs(t, err, ErrInvalidCredentials, c.email)
	}
	res, err := a.Login(ctx, "  "+strings.ToUpper(u.Email)+" ", "dogru-parola-2026")
	require.NoError(t, err)
	require.NotNil(t, res.User.LastLoginAt)
	p, err := a.AuthenticateAdmin(ctx, res.Token)
	require.NoError(t, err)
	assert.Equal(t, u.ID, p.UserID)
	me, err := a.Me(ctx, u.ID)
	require.NoError(t, err)
	assert.Equal(t, u.Email, me.Email)
	_, err = a.Me(ctx, uuid.New())
	require.ErrorIs(t, err, ErrUnauthorized)

	for _, bad := range []string{"", "a.b.c", strings.Repeat("x", 5000)} {
		_, err := a.AuthenticateAdmin(ctx, bad)
		require.ErrorIs(t, err, ErrUnauthorized)
	}
	other, err := NewAuth(AuthOptions{Store: testStore, Clock: clock, Secret: strings.Repeat("z", 32), BcryptCost: bcrypt.MinCost})
	require.NoError(t, err)
	_, err = other.AuthenticateAdmin(ctx, res.Token)
	require.ErrorIs(t, err, ErrUnauthorized, "başka anahtarla imzalı")

	// Parola değişimi eski belirteçleri düşürür.
	_, err = a.ChangePassword(ctx, u.ID, uuid.Nil, "yanlis", "yeni-parola-2026")
	require.ErrorIs(t, err, ErrWrongPassword)
	_, err = a.ChangePassword(ctx, u.ID, uuid.Nil, "dogru-parola-2026", "kisa")
	require.ErrorIs(t, err, ErrWeakPassword)
	_, err = a.ChangePassword(ctx, uuid.New(), uuid.Nil, "dogru-parola-2026", "yeni-parola-2026")
	require.ErrorIs(t, err, ErrUnauthorized)
	fresh, err := a.ChangePassword(ctx, u.ID, uuid.Nil, "dogru-parola-2026", "yeni-parola-2026")
	require.NoError(t, err)
	_, err = a.AuthenticateAdmin(ctx, res.Token)
	require.ErrorIs(t, err, ErrUnauthorized)
	_, err = a.AuthenticateAdmin(ctx, fresh.Token)
	require.NoError(t, err)
	_, err = a.RevokeAll(ctx, uuid.New(), uuid.Nil, "x")
	require.ErrorIs(t, err, ErrUnauthorized)

	// Süresi dolan belirteç.
	clock.Advance(30 * 24 * time.Hour)
	_, err = a.AuthenticateAdmin(ctx, fresh.Token)
	require.ErrorIs(t, err, ErrUnauthorized)
}
