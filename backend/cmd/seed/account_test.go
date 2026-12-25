package main

import (
	"bytes"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
)

func TestAccountCommands(t *testing.T) {
	db, dsn := isolatedDB(t, "test_seed_account")
	base := map[string]string{"DATABASE_URL": dsn, "JWT_SECRET": testJWTSecret}
	call := func(extra map[string]string, args ...string) (int, string, string) {
		kv := map[string]string{}
		for k, v := range base {
			kv[k] = v
		}
		for k, v := range extra {
			kv[k] = v
		}
		var out, errb bytes.Buffer
		code := run(append([]string{"account"}, args...), env(kv), &out, &errb)
		return code, out.String(), errb.String()
	}
	pw := map[string]string{accountPasswordEnv: "okul-sifresi-2026"}
	user := func(email string) models.User {
		var u models.User
		require.NoError(t, db.First(&u, "email = ?", email).Error)
		return u
	}

	// Kullanım hataları.
	code, _, _ := call(nil)
	require.Equal(t, exitUsage, code)
	code, _, _ = call(nil, "bogus", "--email", "a@b.test")
	require.Equal(t, exitUsage, code)
	code, _, stderr := call(nil, "create", "--email", "a@okul.test", "--name", "A Lisesi")
	require.Equal(t, exitUsage, code, "şifresiz create")
	require.Contains(t, stderr, accountPasswordEnv)
	code, _, _ = call(pw, "create", "--email", "a@okul.test")
	require.Equal(t, exitUsage, code, "adsız create")
	code, _, _ = call(pw, "create", "--email", "a@okul.test", "--name", "A", "--locale", "de")
	require.Equal(t, exitUsage, code)

	// Oluşturma: e-posta küçük harfe; şifre hiçbir çıktıda yok.
	code, out, stderr := call(pw, "create", "--email", " A@Okul.Test ", "--name", "A Lisesi", "--locale", "en")
	require.Equal(t, exitOK, code, stderr)
	require.NotContains(t, out+stderr, pw[accountPasswordEnv])
	a := user("a@okul.test")
	require.NoError(t, bcrypt.CompareHashAndPassword([]byte(a.PasswordHash), []byte(pw[accountPasswordEnv])))
	require.Equal(t, "en", *a.UILocale)
	code, _, stderr = call(pw, "create", "--email", "a@okul.test", "--name", "Tekrar")
	require.Equal(t, exitError, code)
	require.Contains(t, stderr, "zaten var")
	code, _, _ = call(map[string]string{accountPasswordEnv: "kisa"}, "create", "--email", "b@kulup.test", "--name", "B")
	require.Equal(t, exitError, code, "kısa şifre")
	code, _, stderr = call(pw, "create", "--email", "b@kulup.test", "--name", "B Kulübü")
	require.Equal(t, exitOK, code, stderr)

	// Şifre sıfırlama yalnız hedef hesabı değiştirir.
	b0 := user("b@kulup.test")
	quiz := models.Quiz{OwnerID: a.ID, Title: models.LocalizedText{"tr": "Q"}, ContentLocales: []string{"tr"}, DefaultLocale: "tr", AnswerMode: "players"}
	require.NoError(t, db.Create(&quiz).Error)
	game := models.Game{QuizID: &quiz.ID, JoinMode: "open", Status: models.GameOpen, Title: quiz.Title, ContentLocales: quiz.ContentLocales,
		DefaultLocale: "tr", AnswerMode: "players", StartedAt: time.Now()}
	require.NoError(t, db.Create(&game).Error)
	host := models.HostSession{GameID: game.ID, TokenHash: "h", Origin: models.OriginAdmin, ExpiresAt: time.Now().Add(time.Hour), LastSeenAt: time.Now()}
	require.NoError(t, db.Create(&host).Error)
	newPw := map[string]string{accountPasswordEnv: "yeni-okul-sifresi"}
	require.NoError(t, db.Model(&models.User{}).Where("email = ?", "a@okul.test").Update("failed_login_count", 4).Error)
	code, _, stderr = call(newPw, "reset-password", "--email", "a@okul.test")
	require.Equal(t, exitOK, code, stderr)
	a2 := user("a@okul.test")
	require.NoError(t, bcrypt.CompareHashAndPassword([]byte(a2.PasswordHash), []byte(newPw[accountPasswordEnv])))
	require.Equal(t, a.TokenVersion+1, a2.TokenVersion)
	require.Zero(t, a2.FailedLoginCount)
	require.NoError(t, db.First(&host, "id = ?", host.ID).Error)
	require.NotNil(t, host.RevokedAt, "host oturumu düşmeli")
	require.Equal(t, b0.PasswordHash, user("b@kulup.test").PasswordHash)
	code, _, _ = call(newPw, "reset-password", "--email", "yok@x.test")
	require.Equal(t, exitError, code)

	// Dondurma oturumları düşürür; açma yalnız işareti kaldırır.
	code, _, _ = call(nil, "disable", "--email", "b@kulup.test")
	require.Equal(t, exitOK, code)
	b1 := user("b@kulup.test")
	require.NotNil(t, b1.DisabledAt)
	require.Equal(t, b0.TokenVersion+1, b1.TokenVersion)
	require.Nil(t, user("a@okul.test").DisabledAt)

	code, out, _ = call(nil, "list")
	require.Equal(t, exitOK, code)
	require.Contains(t, out, "a@okul.test")
	require.Contains(t, out, "B Kulübü")
	require.Contains(t, out, "dondurulmuş")
	require.NotContains(t, out, b1.PasswordHash)

	code, _, _ = call(nil, "enable", "--email", "b@kulup.test")
	require.Equal(t, exitOK, code)
	require.Nil(t, user("b@kulup.test").DisabledAt)
	code, _, _ = call(nil, "disable", "--email", "yok@x.test")
	require.Equal(t, exitError, code)
}

// TestAccountSetOwner: işaret tek hesaptadır, komut onu taşır; her değişiklik komut kaynağıyla kayda geçer.
func TestAccountSetOwner(t *testing.T) {
	db, dsn := isolatedDB(t, "test_seed_owner")
	call := func(args ...string) int {
		var out, errb bytes.Buffer
		return run(append([]string{"account"}, args...), env(map[string]string{"DATABASE_URL": dsn, "JWT_SECRET": testJWTSecret,
			accountPasswordEnv: "okul-sifresi-2026"}), &out, &errb)
	}
	owners := func() []string {
		var emails []string
		require.NoError(t, db.Model(&models.User{}).Where("is_platform_owner").Pluck("email", &emails).Error)
		return emails
	}
	for _, e := range []string{"a@okul.test", "b@okul.test"} {
		require.Equal(t, exitOK, call("create", "--email", e, "--name", "Okul"))
	}
	require.Empty(t, owners(), "işareti yalnız set-owner verir")
	require.Equal(t, exitUsage, call("set-owner"))
	require.Equal(t, exitError, call("set-owner", "--email", "yok@okul.test"))
	require.Equal(t, exitOK, call("set-owner", "--email", "A@okul.test"))
	require.Equal(t, []string{"a@okul.test"}, owners())
	require.Equal(t, exitOK, call("set-owner", "--email", "b@okul.test"))
	require.Equal(t, exitOK, call("set-owner", "--email", "b@okul.test"), "yinelemek zararsız")
	require.Equal(t, []string{"b@okul.test"}, owners())

	var log []string
	require.NoError(t, db.Raw(`SELECT e.source || ' ' || e.action || ' ' || u.email FROM platform_events e JOIN users u ON u.id = e.account_id
ORDER BY e.id`).Scan(&log).Error)
	require.Equal(t, []string{"command account_created a@okul.test", "command account_created b@okul.test",
		"command owner_set a@okul.test", "command owner_set b@okul.test"}, log)
}
