package services

import (
	"strings"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestAccountsRecordEveryChange(t *testing.T) {
	ctx := t.Context()
	a := NewAccounts(testStore, nil)
	const pw = "hesap-sifresi-2026"
	email := "acc-" + uuid.NewString() + "@okul.test"

	for _, tc := range []struct {
		in   NewAccount
		want error
	}{
		{NewAccount{Email: "bozuk", Name: "A", Password: pw}, ErrInvalidEmail},
		{NewAccount{Email: "Ad <x@okul.test>", Name: "A", Password: pw}, ErrInvalidEmail},
		{NewAccount{Email: email, Name: "", Password: pw}, ErrInvalidName},
		{NewAccount{Email: email, Name: strings.Repeat("a", 81), Password: pw}, ErrInvalidName},
		{NewAccount{Email: email, Name: "A", Password: strings.Repeat("a", 73)}, ErrWeakPassword},
	} {
		_, err := a.Create(ctx, CommandActor, tc.in)
		require.ErrorIs(t, err, tc.want)
	}
	u, err := a.Create(ctx, CommandActor, NewAccount{Email: email, Name: "Okul", Password: pw})
	require.NoError(t, err)
	_, err = a.Create(ctx, CommandActor, NewAccount{Email: email, Name: "Okul", Password: pw})
	require.ErrorIs(t, err, ErrEmailTaken)

	panel := AccountActor{Source: models.PlatformSourcePanel, UserID: &testOwner}
	require.NoError(t, a.SetDisabled(ctx, panel, u.ID, true))
	require.NoError(t, a.SetDisabled(ctx, panel, u.ID, true), "zaten dondurulmuş: ikinci kayıt yok")
	require.NoError(t, a.SetDisabled(ctx, CommandActor, u.ID, false))
	require.ErrorIs(t, a.ResetPassword(ctx, CommandActor, u.ID, "kisa"), ErrWeakPassword)
	require.NoError(t, a.ResetPassword(ctx, CommandActor, u.ID, pw+"-2"))
	require.ErrorIs(t, a.SetDisabled(ctx, CommandActor, uuid.New(), true), ErrNotFound)

	var events []models.PlatformEvent
	require.NoError(t, testStore.DB().Where("account_id = ?", u.ID).Order("id").Find(&events).Error)
	var got []string
	for _, e := range events {
		got = append(got, e.Source+" "+e.Action)
		require.Equal(t, e.Source == models.PlatformSourcePanel, e.ActorID != nil)
	}
	require.Equal(t, []string{"command account_created", "panel account_disabled", "command account_enabled", "command password_reset"}, got)

	after, err := a.FindByEmail(ctx, email)
	require.NoError(t, err)
	require.Equal(t, 3, after.TokenVersion, "dondurma ve sıfırlama oturumları düşürür")
}
