package controllers_test

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/controllers"
	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
)

// ---- giriş ve JWT biçimi

func TestAdminLoginIssuesMinimalJWT(t *testing.T) {
	e := newAdm(t)
	u := makeAdmin(t, "Admin@Example.Test", adminPass) // e-posta büyük harfle yazılsa da küçük harfle aranır
	require.NoError(t, testDB.Model(&u).Update("email", "admin@example.test").Error)

	rec := e.do(http.MethodPost, "/auth/login", "", obj{"email": " ADMIN@example.test ", "password": adminPass})
	d := data(t, rec, http.StatusOK)
	tok, _ := d["token"].(string)
	require.NotEmpty(t, tok)
	user, _ := d["user"].(obj)
	assert.Equal(t, u.ID.String(), user["id"])
	assert.Equal(t, "admin@example.test", user["email"])
	assert.NotContains(t, rec.Body.String(), "password")
	assert.NotContains(t, rec.Body.String(), "$2a$")
	assert.NotContains(t, rec.Body.String(), "token_version")
	assert.NotEmpty(t, d["expires_at"])

	// Başlık HS256; claim'ler yalnızca sub, tv, iat, exp (rol claim'i yok).
	parts := strings.Split(tok, ".")
	require.Len(t, parts, 3)
	var hdr, claims map[string]any
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	require.NoError(t, err)
	require.NoError(t, json.Unmarshal(raw, &hdr))
	assert.Equal(t, "HS256", hdr["alg"])
	raw, err = base64.RawURLEncoding.DecodeString(parts[1])
	require.NoError(t, err)
	require.NoError(t, json.Unmarshal(raw, &claims))
	keys := make([]string, 0, len(claims))
	for k := range claims {
		keys = append(keys, k)
	}
	assert.ElementsMatch(t, []string{"sub", "tv", "iat", "exp"}, keys)
	assert.Equal(t, u.ID.String(), claims["sub"])
	assert.EqualValues(t, 1, claims["tv"])
	assert.EqualValues(t, 12*3600, claims["exp"].(float64)-claims["iat"].(float64))

	me := data(t, e.do(http.MethodGet, "/me", tok, nil), http.StatusOK)
	assert.Equal(t, "admin@example.test", me["email"])
	assert.Equal(t, "no-store", e.do(http.MethodGet, "/me", tok, nil).Header().Get("Cache-Control"))
}

func TestAdminLoginErrorsAreIndistinguishable(t *testing.T) {
	e := newAdm(t)
	email := uniqueEmail("real")
	makeAdmin(t, email, adminPass)

	wrong := e.do(http.MethodPost, "/auth/login", "", obj{"email": email, "password": "wrong password!!"})
	unknown := e.do(http.MethodPost, "/auth/login", "", obj{"email": uniqueEmail("ghost"), "password": "wrong password!!"})
	errCode(t, wrong, http.StatusUnauthorized, "invalid_credentials")
	errCode(t, unknown, http.StatusUnauthorized, "invalid_credentials")
	assert.Equal(t, wrong.Body.String(), unknown.Body.String(), "yanıt gövdesi kullanıcı varlığını sızdırmamalı")
	assert.Equal(t, wrong.Header().Get("Content-Type"), unknown.Header().Get("Content-Type"))

	for _, body := range []any{`{}`, obj{"email": "", "password": "x"}, obj{"email": email}, `not json`, obj{"email": email, "password": adminPass, "role": "admin"}} {
		errCode(t, e.do(http.MethodPost, "/auth/login", "", body), http.StatusBadRequest, "validation_failed")
	}
	// Aşırı uzun e-posta/parola: bcrypt'e ulaşmadan aynı hata.
	errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": strings.Repeat("a", 300) + "@x.test", "password": "x"}), http.StatusUnauthorized, "invalid_credentials")
	errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": email, "password": strings.Repeat("p", 2000)}), http.StatusUnauthorized, "invalid_credentials")
}

func TestAdminLoginLockoutAndIPLimit(t *testing.T) {
	e := newAdm(t)
	email := uniqueEmail("lock")
	makeAdmin(t, email, adminPass)
	ghost := uniqueEmail("ghost")

	// 5 ardışık hata → 15 dk kilit; kilitliyken doğru parola da 423 (oracle yok).
	for i := 0; i < 5; i++ {
		errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": email, "password": "nope nope nope"}), http.StatusUnauthorized, "invalid_credentials")
		e.clock.Advance(7 * time.Second) // IP+e-posta sınırına (10/dk) takılmasın
	}
	rec := e.do(http.MethodPost, "/auth/login", "", obj{"email": email, "password": adminPass})
	errCode(t, rec, http.StatusLocked, "account_locked")
	assert.NotEmpty(t, rec.Header().Get("Retry-After"))

	// Kayıtlı olmayan e-posta da aynı biçimde kilitlenir: kilit varlık sızdırmaz.
	for i := 0; i < 5; i++ {
		errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": ghost, "password": "nope nope nope"}), http.StatusUnauthorized, "invalid_credentials")
		e.clock.Advance(7 * time.Second)
	}
	errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": ghost, "password": adminPass}), http.StatusLocked, "account_locked")

	// Kilit süresi dolunca giriş açılır; başarı sayacı sıfırlar.
	e.clock.Advance(16 * time.Minute)
	tok, _ := e.login(email, adminPass)
	assert.NotEmpty(t, tok)
	for i := 0; i < 4; i++ {
		errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": email, "password": "nope nope nope"}), http.StatusUnauthorized, "invalid_credentials")
		e.clock.Advance(7 * time.Second)
	}
	e.login(email, adminPass) // 4 hata < 5: kilit yok
	e.login(email, adminPass)

	// IP başına 20/dk: farklı e-postalarla bile aşılınca 429 + Retry-After.
	e2 := newAdm(t)
	var limited *int
	for i := 0; i < 30; i++ {
		rec := e2.do(http.MethodPost, "/auth/login", "", obj{"email": uniqueEmail("spray"), "password": "nope nope nope"})
		if rec.Code == http.StatusTooManyRequests {
			errCode(t, rec, http.StatusTooManyRequests, "rate_limited")
			assert.NotEmpty(t, rec.Header().Get("Retry-After"))
			n := i
			limited = &n
			break
		}
	}
	require.NotNil(t, limited, "IP başına oran sınırı devreye girmedi")
	assert.GreaterOrEqual(t, *limited, 15)
	assert.LessOrEqual(t, *limited, 21)
}

// loginFrom verilen IP'den giriş dener ve durum kodunu döner.
func (e *admEnv) loginFrom(ip, email, password string) int {
	e.t.Helper()
	raw, err := json.Marshal(obj{"email": email, "password": password})
	require.NoError(e.t, err)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.RemoteAddr = ip + ":1234"
	rec := httptest.NewRecorder()
	e.r.ServeHTTP(rec, req)
	return rec.Code
}

// Kilit IP+e-posta başınadır: bir istemcinin hataları hesap sahibini kilitlemez; bütün IP'lerin toplamı
// 100'e varınca hesap kilitlenir. Başarılı giriş toplam sayacı sıfırlamaz.
func TestAdminLoginLockIsPerIPAndEmail(t *testing.T) {
	e := newAdm(t)
	email := uniqueEmail("iplock")
	makeAdmin(t, email, adminPass)

	fails := 0
	for ip := 0; fails < 100; ip++ {
		if fails == 50 {
			require.Equal(t, http.StatusOK, e.loginFrom("10.9.9.9", email, adminPass), "başkasının kilidi sahibi etkilemez")
		}
		addr := fmt.Sprintf("10.8.0.%d", ip)
		for range 5 {
			require.Equal(t, http.StatusUnauthorized, e.loginFrom(addr, email, "nope nope nope"))
			fails++
		}
		require.Equal(t, http.StatusLocked, e.loginFrom(addr, email, adminPass), "beş hata o IP'yi kilitler")
	}
	require.Equal(t, http.StatusLocked, e.loginFrom("10.9.9.9", email, adminPass), "toplam eşik hesabı kilitler")
	e.clock.Advance(15*time.Minute + time.Second)
	require.Equal(t, http.StatusOK, e.loginFrom("10.9.9.9", email, adminPass))
}

// Eşzamanlı denemeler kilit denetimini aşamaz: en çok 5'i parola denetimine ulaşır.
func TestAdminLoginLockHoldsUnderConcurrency(t *testing.T) {
	e := newAdm(t)
	email := uniqueEmail("race")
	makeAdmin(t, email, adminPass)
	codes := make([]int, 10)
	var wg sync.WaitGroup
	for i := range codes {
		wg.Go(func() { codes[i] = e.loginFrom("10.7.0.1", email, "nope nope nope") })
	}
	wg.Wait()
	tried := 0
	for _, c := range codes {
		if c == http.StatusUnauthorized {
			tried++
		}
	}
	assert.Equal(t, 5, tried, "%v", codes)
}

func TestAdminLoginPerIPEmailLimit(t *testing.T) {
	e := newAdm(t)
	email := uniqueEmail("ipemail")
	makeAdmin(t, email, adminPass)
	// Başarılı girişler kilit sayacını sıfırlar ama IP+e-posta kovası yine tükenir.
	var got429 bool
	for i := 0; i < 15; i++ {
		rec := e.do(http.MethodPost, "/auth/login", "", obj{"email": email, "password": adminPass})
		if rec.Code == http.StatusTooManyRequests {
			got429 = true
			break
		}
	}
	assert.True(t, got429, "IP+e-posta başına sınır uygulanmadı")
}

// ---- JWT doğrulama sertliği

func TestAdminJWTVerificationIsStrict(t *testing.T) {
	e := newAdm(t)
	u := makeAdmin(t, uniqueEmail("jwt"), adminPass)
	now := e.clock.Now()
	secret := []byte(adminSecret)
	type claims struct {
		TV int `json:"tv,omitempty"`
		jwt.RegisteredClaims
	}
	mk := func(m jwt.SigningMethod, key any, c claims) string {
		s, err := jwt.NewWithClaims(m, c).SignedString(key)
		require.NoError(t, err)
		return s
	}
	good := claims{TV: 1, RegisteredClaims: jwt.RegisteredClaims{Subject: u.ID.String(),
		IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(now.Add(time.Hour))}}
	require.Equal(t, http.StatusOK, e.do(http.MethodGet, "/me", mk(jwt.SigningMethodHS256, secret, good), nil).Code, "pozitif kontrol")

	with := func(f func(c *claims)) claims { c := good; f(&c); return c }
	cases := map[string]string{
		"alg none":       mk(jwt.SigningMethodNone, jwt.UnsafeAllowNoneSignatureType, good),
		"HS384":          mk(jwt.SigningMethodHS384, secret, good),
		"HS512":          mk(jwt.SigningMethodHS512, secret, good),
		"yanlış sır":     mk(jwt.SigningMethodHS256, []byte("another-secret-another-secret-0123456789"), good),
		"süresi dolmuş":  mk(jwt.SigningMethodHS256, secret, with(func(c *claims) { c.ExpiresAt = jwt.NewNumericDate(now.Add(-time.Minute)) })),
		"exp yok":        mk(jwt.SigningMethodHS256, secret, with(func(c *claims) { c.ExpiresAt = nil })),
		"iat yok":        mk(jwt.SigningMethodHS256, secret, with(func(c *claims) { c.IssuedAt = nil })),
		"iat gelecekte":  mk(jwt.SigningMethodHS256, secret, with(func(c *claims) { c.IssuedAt = jwt.NewNumericDate(now.Add(time.Hour)) })),
		"tv uyuşmuyor":   mk(jwt.SigningMethodHS256, secret, with(func(c *claims) { c.TV = 2 })),
		"tv yok":         mk(jwt.SigningMethodHS256, secret, with(func(c *claims) { c.TV = 0 })),
		"sub biçimsiz":   mk(jwt.SigningMethodHS256, secret, with(func(c *claims) { c.Subject = "admin" })),
		"sub bilinmiyor": mk(jwt.SigningMethodHS256, secret, with(func(c *claims) { c.Subject = uuid.NewString() })),
		"çöp":            "aaa.bbb.ccc",
		"imzasız":        strings.Join(strings.Split(mk(jwt.SigningMethodHS256, secret, good), ".")[:2], ".") + ".",
	}
	for name, tok := range cases {
		errCode(t, e.do(http.MethodGet, "/me", tok, nil), http.StatusUnauthorized, "unauthorized")
		_ = name
	}
	// Gövdesi kurcalanmış token (imza geçersiz).
	parts := strings.Split(mk(jwt.SigningMethodHS256, secret, good), ".")
	raw, _ := base64.RawURLEncoding.DecodeString(parts[1])
	forged := strings.Replace(string(raw), `"tv":1`, `"tv":1,"role":"admin"`, 1)
	errCode(t, e.do(http.MethodGet, "/me", parts[0]+"."+base64.RawURLEncoding.EncodeToString([]byte(forged))+"."+parts[2], nil), http.StatusUnauthorized, "unauthorized")

	// Süre dolumu: 12 saat sonra giriş token'ı reddedilir.
	tok, _ := e.login(u.Email, adminPass)
	require.Equal(t, http.StatusOK, e.do(http.MethodGet, "/me", tok, nil).Code)
	e.clock.Advance(11*time.Hour + 59*time.Minute)
	require.Equal(t, http.StatusOK, e.do(http.MethodGet, "/me", tok, nil).Code)
	e.clock.Advance(2 * time.Minute)
	errCode(t, e.do(http.MethodGet, "/me", tok, nil), http.StatusUnauthorized, "unauthorized")

	// Başlık biçimleri.
	errCode(t, e.do(http.MethodGet, "/me", "", nil), http.StatusUnauthorized, "unauthorized")
	// Silinmiş kullanıcının token'ı geçersiz.
	other := makeAdmin(t, uniqueEmail("gone"), adminPass)
	otok, _ := e.login(other.Email, adminPass)
	require.Equal(t, http.StatusOK, e.do(http.MethodGet, "/me", otok, nil).Code)
	require.NoError(t, testDB.Delete(&models.User{}, "id = ?", other.ID).Error)
	errCode(t, e.do(http.MethodGet, "/me", otok, nil), http.StatusUnauthorized, "unauthorized")
}

// ---- parola değiştirme, oturum iptali

func TestAdminChangePasswordRevokesOldTokens(t *testing.T) {
	e := newAdm(t)
	email := uniqueEmail("pw")
	makeAdmin(t, email, adminPass)
	old, _ := e.login(email, adminPass)
	second, _ := e.login(email, adminPass)

	errCode(t, e.do(http.MethodPut, "/me/password", old, obj{"current_password": "wrong password!", "new_password": "a brand new passphrase"}), http.StatusBadRequest, "wrong_password")
	weak := map[string]string{
		"kısa (9)":        "123456789",
		"boş":             "",
		"uzun (129)":      strings.Repeat("a", 129),
		"72 bayttan uzun": strings.Repeat("ş", 40), // 40 karakter ama 80 bayt
	}
	for name, p := range weak {
		rec := e.do(http.MethodPut, "/me/password", old, obj{"current_password": adminPass, "new_password": p})
		errCode(t, rec, http.StatusBadRequest, "weak_password")
		_ = name
	}
	// Sınırlar: tam 10 karakter geçerli (parola değiştirme sınırını aşmamak için saat ilerletilir).
	e.clock.Advance(2 * time.Minute)
	d := data(t, e.do(http.MethodPut, "/me/password", old, obj{"current_password": adminPass, "new_password": "0123456789"}), http.StatusOK)
	fresh, _ := d["token"].(string)
	require.NotEmpty(t, fresh)

	errCode(t, e.do(http.MethodGet, "/me", old, nil), http.StatusUnauthorized, "unauthorized")
	errCode(t, e.do(http.MethodGet, "/me", second, nil), http.StatusUnauthorized, "unauthorized")
	require.Equal(t, http.StatusOK, e.do(http.MethodGet, "/me", fresh, nil).Code)
	errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": email, "password": adminPass}), http.StatusUnauthorized, "invalid_credentials")
	e.login(email, "0123456789")

	// Parola değiştirme yönetici başına dakikada 5 ile sınırlı (tahmin yüzeyi).
	var got429 bool
	for i := 0; i < 8; i++ {
		rec := e.do(http.MethodPut, "/me/password", fresh, obj{"current_password": "guess guess guess", "new_password": "another good passphrase"})
		if rec.Code == http.StatusTooManyRequests {
			got429 = true
			break
		}
	}
	assert.True(t, got429)
	// Katı gövde: bilinmeyen alan reddedilir.
	e.clock.Advance(2 * time.Minute)
	errCode(t, e.do(http.MethodPut, "/me/password", fresh, `{"current_password":"x","new_password":"y","is_admin":true}`), http.StatusBadRequest, "validation_failed")
}

func TestAdminRevokeAll(t *testing.T) {
	e := newAdm(t)
	email := uniqueEmail("rev")
	makeAdmin(t, email, adminPass)
	a, _ := e.login(email, adminPass)
	b, _ := e.login(email, adminPass)
	errCode(t, e.do(http.MethodPost, "/me/sessions/revoke-all", a, obj{}), http.StatusBadRequest, "validation_failed")
	errCode(t, e.do(http.MethodPost, "/me/sessions/revoke-all", a, obj{"current_password": "yanlis"}), http.StatusBadRequest, "wrong_password")
	require.Equal(t, http.StatusOK, e.do(http.MethodGet, "/me", b, nil).Code)
	d := data(t, e.do(http.MethodPost, "/me/sessions/revoke-all", a, obj{"current_password": adminPass}), http.StatusOK)
	fresh, _ := d["token"].(string)
	errCode(t, e.do(http.MethodGet, "/me", a, nil), http.StatusUnauthorized, "unauthorized")
	errCode(t, e.do(http.MethodGet, "/me", b, nil), http.StatusUnauthorized, "unauthorized")
	require.Equal(t, http.StatusOK, e.do(http.MethodGet, "/me", fresh, nil).Code)
	e.login(email, adminPass) // parola değişmedi
}

// ---- yönetici hesapları

// Açık kayıt yoktur ve hesapları yalnız site sahibi yönetir (S42, S50): sıradan hesap için yönetim uçları
// yok gibidir (404) ve hiçbir şey yazmaz; site sahibi işaretini hiçbir uç veremez. Aynı e-postayla ikinci
// hesap DB'de reddedilir.
func TestNoUserManagementEndpoints(t *testing.T) {
	e := newAdm(t)
	only := makeAdmin(t, uniqueEmail("only"), adminPass)
	tok, _ := e.login(only.Email, adminPass)
	for _, p := range []string{"/auth/register", "/auth/signup", "/register", "/users", "/admin/users"} {
		errCode(t, e.do(http.MethodPost, p, tok, obj{"email": uniqueEmail("x"), "password": "a long enough pass"}), http.StatusNotFound, "not_found")
	}
	errCode(t, e.do(http.MethodGet, "/admin/users", tok, nil), http.StatusNotFound, "not_found")
	victim := makeAdmin(t, uniqueEmail("victim"), adminPass)
	newEmail := uniqueEmail("new")
	confirm := obj{"current_password": adminPass}
	target := "/admin/accounts/" + victim.ID.String()
	for _, r := range []struct {
		method, path string
		body         any
	}{
		{http.MethodGet, "/admin/accounts", nil}, {http.MethodGet, "/admin/events", nil},
		{http.MethodGet, "/admin/games", nil}, {http.MethodGet, "/admin/status", nil},
		{http.MethodGet, "/admin/settings", nil}, {http.MethodPut, "/admin/settings", obj{"media_quota_mb": 1}},
		{http.MethodPost, "/admin/accounts", obj{"email": newEmail, "name": "X", "current_password": adminPass}},
		{http.MethodPost, target + "/password-link", confirm}, {http.MethodPost, target + "/disable", confirm},
		{http.MethodPost, target + "/enable", confirm},
	} {
		errCode(t, e.do(r.method, r.path, tok, r.body), http.StatusNotFound, "not_found")
	}
	var n int64
	require.NoError(t, testDB.Model(&models.User{}).Where("email = ?", newEmail).Count(&n).Error)
	assert.Zero(t, n)
	require.NoError(t, testDB.Model(&models.PlatformEvent{}).Where("account_id = ?", victim.ID).Count(&n).Error)
	assert.Zero(t, n)
	// Site sahibi bile işareti API'den veremez.
	owner, otok := e.owner()
	errCode(t, e.do(http.MethodPost, "/admin/accounts", otok, obj{"email": newEmail, "name": "X", "current_password": adminPass, "is_platform_owner": true}),
		http.StatusBadRequest, "validation_failed")
	var owners []uuid.UUID
	require.NoError(t, testDB.Model(&models.User{}).Where("is_platform_owner").Pluck("id", &owners).Error)
	assert.Equal(t, []uuid.UUID{owner.ID}, owners)
	h, err := bcrypt.GenerateFromPassword([]byte(adminPass), testCost)
	require.NoError(t, err)
	err = testDB.Create(&models.User{Email: only.Email, Name: "X", PasswordHash: string(h), TokenVersion: 1}).Error
	require.Error(t, err)
	assert.True(t, repository.IsUniqueViolation(err, "users_email_key"), "%v", err)
}

// ---- hata kodu eşlemesi

func TestAdminErrorCodesMapped(t *testing.T) {
	want := map[string]int{
		"invalid_credentials": http.StatusUnauthorized, "account_locked": http.StatusLocked,
		"wrong_password": http.StatusBadRequest, "weak_password": http.StatusBadRequest,
		"account_disabled": http.StatusUnauthorized, "theme_read_only": http.StatusConflict,
	}
	for code, status := range want {
		err := map[string]error{
			"invalid_credentials": services.ErrInvalidCredentials, "account_locked": services.ErrAccountLocked,
			"wrong_password": services.ErrWrongPassword, "weak_password": services.ErrWeakPassword,
			"account_disabled": services.ErrAccountDisabled, "theme_read_only": services.ErrThemeReadOnly,
		}[code]
		s, c, known := middleware.MapError(err)
		assert.True(t, known, code)
		assert.Equal(t, status, s, code)
		assert.Equal(t, code, c)
	}
}

// Stüdyo hata kodları PC §8.3–§8.5 durumlarına eşlenir.
func TestStudioErrorStatusMapping(t *testing.T) {
	want := map[*services.Error]int{
		services.ErrMissingDefaultLocale: 400, services.ErrConfirmationMismatch: 400, services.ErrOrderMismatch: 400,
		services.ErrStageTeamLimit: 400, services.ErrOptionCount: 400, services.ErrNoCorrect: 400, services.ErrAssetKindMismatch: 400,
		services.ErrUnsupportedLocale: 400, services.ErrStagesNotAllowed: 400, services.ErrStageLimit: 400,
		services.ErrGameOpen: 409, services.ErrOpenGameLimit: 409, services.ErrPlanTeamLimit: 409, services.ErrTeamLimit: 409, services.ErrGameFinished: 409,
		services.ErrQuizNotReady: 422, services.ErrInvalidTicket: 401, services.ErrInvalidPIN: 404, services.ErrTeamNameTaken: 409,
		services.ErrGameFull: 409, services.ErrGameNotJoinable: 409, services.ErrJoinClosed: 409, services.ErrTeamIdentityTaken: 409, services.ErrStageNotEditable: 409,
		services.ErrCapabilityDisabled: 403, services.ErrQuizShareLocked: 409, services.ErrOwnQuiz: 409, services.ErrAccountIsStaff: 409, services.ErrSuspensionLonger: 409, services.ErrOwnQuizReports: 409, services.ErrAccountNameEmail: 409,
		services.ErrQuestionLimit: 409, services.ErrQuestionAlreadyPlayed: 409, services.ErrStageNotPending: 409, services.ErrSessionOpen: 409,
	}
	for err, status := range want {
		s, code, known := middleware.MapError(err)
		assert.True(t, known, err.Code)
		assert.Equal(t, status, s, err.Code)
		assert.Equal(t, err.Code, code)
	}
}

// ---- log sızıntısı (L7 benzeri)

func TestAdminLogsLeakNothing(t *testing.T) {
	buf := &syncBuffer{}
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(prev) })

	e := newAdm(t)
	email := uniqueEmail("logs")
	const pw1, pw2, wrongPW, newPW = "log-test-pass-AAAA-1", "log-test-pass-BBBB-2", "log-test-WRONG-9999", "log-test-created-CCCC-3"
	makeAdmin(t, email, pw1)
	errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": email, "password": wrongPW}), http.StatusUnauthorized, "invalid_credentials")
	errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": uniqueEmail("ghost"), "password": wrongPW}), http.StatusUnauthorized, "invalid_credentials")
	tok, _ := e.login(email, pw1)
	pwTok := data(t, e.do(http.MethodPut, "/me/password", tok, obj{"current_password": pw1, "new_password": pw2}), http.StatusOK)["token"].(string)
	errCode(t, e.do(http.MethodPut, "/me/password", pwTok, obj{"current_password": wrongPW, "new_password": newPW}), http.StatusBadRequest, "wrong_password")
	errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": email, "password": newPW}), http.StatusUnauthorized, "invalid_credentials")
	revTok := data(t, e.do(http.MethodPost, "/me/sessions/revoke-all", pwTok, obj{"current_password": pw2}), http.StatusOK)["token"].(string)
	// Bozuk gövde: ayrıştırma hatasında gövde loglanmamalı.
	errCode(t, e.do(http.MethodPost, "/auth/login", "", `{"email":"x","password":"`+wrongPW+`"`), http.StatusBadRequest, "validation_failed")

	logs := buf.String()
	require.Greater(t, strings.Count(logs, `"msg":"request"`), 6, "istek logu yakalanmadı")
	var hashes []string
	var users []models.User
	require.NoError(t, testDB.Find(&users).Error)
	for _, u := range users {
		hashes = append(hashes, u.PasswordHash)
	}
	require.NotEmpty(t, hashes)
	banned := append([]string{pw1, pw2, wrongPW, newPW, tok, pwTok, revTok, adminSecret, "$2a$", "password_hash"}, hashes...)
	for _, hit := range containsAny(logs, banned) {
		t.Errorf("log çıktısında yasak değer: %q", hit)
	}
	assert.NotContains(t, logs, "eyJ", "JWT biçimli değer loglanmamalı")
}

// ---- rol matrisi

var pathParam = regexp.MustCompile(`:[A-Za-z]+`)

// TestRoleMatrix kayıtlı her uç × {token yok, admin, host, player, display}: eşleşen rol
// 401/403 almaz; site sahibi (owner) admin uçlarını da kullanır, başka hesap owner uçlarında 404 not_found alır; belirteçsiz 401 unauthorized; başka rolün belirteci 403 forbidden (admin ucuna
// host belirteci dahil). Public uçlar hiçbir belirteçten 401/403 üretmez.
func TestRoleMatrix(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	admin := makeAdmin(t, uniqueEmail("matrix"), adminPass)
	require.NotEmpty(t, rw.routes)

	roles := []string{"admin", "owner", "host", "player", "display"}
	owner := makeOwner(t)
	joinTeam := 0
	mint := map[string]func() string{
		"admin": func() string {
			res, err := rw.auth.Login(t.Context(), admin.Email, adminPass)
			require.NoError(t, err)
			return res.Token
		},
		"owner": func() string {
			res, err := rw.auth.Login(t.Context(), owner.Email, adminPass)
			require.NoError(t, err)
			return res.Token
		},
		"host": func() string { return rw.hostLogin() },
		"player": func() string {
			joinTeam++
			return rw.join(joinTeam % 3)
		},
	}
	toks := map[string]string{}
	mint["display"] = func() string { return rw.displayKey(toks["host"]) }
	for _, r := range roles {
		toks[r] = mint[r]()
	}

	seen := map[string]bool{}
	for _, ri := range rw.routes {
		path := strings.TrimPrefix(pathParam.ReplaceAllStringFunc(ri.Path, func(string) string { return uuid.NewString() }), "/api/v1")
		label := ri.Method + " " + ri.Path + " [" + ri.Auth + "]"
		seen[ri.Auth] = true

		// Belirteçsiz.
		rec := rw.call(ri.Method, path, "", `{}`)
		if ri.Auth == controllers.AuthPublic {
			publicOK(t, rec, label+" belirteçsiz")
		} else {
			assert.Equal(t, http.StatusUnauthorized, rec.Code, label+" belirteçsiz: "+rec.Body.String())
			assert.Contains(t, rec.Body.String(), `"unauthorized"`, label)
		}
		// Çöp belirteç.
		if ri.Auth != controllers.AuthPublic {
			assert.Equal(t, http.StatusUnauthorized, rw.call(ri.Method, path, "garbage", `{}`).Code, label+" çöp belirteç")
		}
		for _, role := range roles {
			rec := rw.call(ri.Method, path, toks[role], `{}`)
			switch {
			case ri.Auth == controllers.AuthPublic:
				publicOK(t, rec, label+" "+role)
			case (ri.Auth == controllers.AuthOwner || ri.Auth == controllers.AuthModerator) && role == "admin":
				assert.Equal(t, http.StatusNotFound, rec.Code, label+" başka hesap: "+rec.Body.String())
				assert.Contains(t, rec.Body.String(), `"not_found"`, label)
			case ri.Auth == role, ri.Auth == controllers.AuthAdmin && role == "owner", ri.Auth == controllers.AuthModerator && role == "owner",
				ri.Auth == controllers.AuthExplore && (role == "admin" || role == "owner"):
				// /admin/quizzes/:id bilinmeyen quizde sözleşme gereği 404'tür (EXPLORE.md); yetkisi TestExploreRoles'tadır.
				// İstek reddetme ve geri bildirim uçları da gövdesiz olduğundan bilinmeyen kayıtta 404'tür; yetkileri
				// TestAccountRequestOwnerOnly ve TestFeedbackOwnerOnly'dedir.
				if ri.Auth == controllers.AuthOwner && !strings.Contains(ri.Path, "/admin/quizzes/:id") && !strings.HasSuffix(ri.Path, "/account-requests/:id/reject") &&
					!strings.Contains(ri.Path, "/admin/feedback/:id") {
					assert.NotEqual(t, http.StatusNotFound, rec.Code, label+" site sahibi: "+rec.Body.String())
				}
				assert.NotContains(t, []int{401, 403}, rec.Code, label+" eşleşen rol "+role+": "+rec.Body.String())
				// Yıkıcı uçlardan sonra belirteci yenile (admin "tüm oturumları kapat" host'ları da kapatır).
				toks[role] = mint[role]()
				if role == "admin" {
					toks["host"] = mint["host"]()
					toks["display"] = mint["display"]()
				}
			default:
				assert.Equal(t, http.StatusForbidden, rec.Code, label+" "+role+": "+rec.Body.String())
				assert.Contains(t, rec.Body.String(), `"forbidden"`, label+" "+role)
			}
		}
	}
	for _, auth := range []string{controllers.AuthAdmin, controllers.AuthOwner, controllers.AuthHost, controllers.AuthPlayer, controllers.AuthDisplay, controllers.AuthPublic,
		controllers.AuthExplore, controllers.AuthModerator} {
		assert.True(t, seen[auth], "matriste %s ucu yok", auth)
	}
	// Her kayıtlı rota açıkça bir kimlik türü bildirir.
	for _, ri := range rw.routes {
		assert.Contains(t, []string{controllers.AuthPublic, controllers.AuthAdmin, controllers.AuthOwner, controllers.AuthHost, controllers.AuthPlayer, controllers.AuthDisplay,
			controllers.AuthExplore, controllers.AuthModerator}, ri.Auth, ri.Method+" "+ri.Path)
	}
}

// publicOK: public uç rol hatası üretmez; bilet uçları yalnız kendi 401 invalid_ticket kodunu verir.
// Çerezle çalışan iki uç Origin başlığı olmayan isteği rolden bağımsız reddeder.
func publicOK(t *testing.T, rec *httptest.ResponseRecorder, label string) {
	t.Helper()
	if strings.Contains(label, "/auth/refresh") || strings.Contains(label, "/auth/logout") {
		assert.Equal(t, http.StatusForbidden, rec.Code, label)
		return
	}
	assert.NotEqual(t, http.StatusForbidden, rec.Code, label)
	if rec.Code == http.StatusUnauthorized {
		assert.Contains(t, rec.Body.String(), `"invalid_ticket"`, label)
	}
}

// TestEveryRouteDeclaresAuth: gin'deki her rota registrar listesinde ve açık bir kimlik etiketiyle yer alır.
func TestEveryRouteDeclaresAuth(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	declared := map[string]string{}
	for _, ri := range rw.routes {
		declared[ri.Method+" "+ri.Path] = ri.Auth
	}
	for _, gr := range rw.r.Routes() {
		a, ok := declared[gr.Method+" "+gr.Path]
		assert.True(t, ok, "rota registrar dışında: %s %s", gr.Method, gr.Path)
		assert.NotEmpty(t, a)
	}
	// Admin uçları var ve admin etiketli (açık kayıt ucu yok).
	assert.Equal(t, controllers.AuthAdmin, declared["GET /api/v1/me"])
	for k, a := range map[string]string{
		"POST /api/v1/quizzes/:id/games": controllers.AuthAdmin, "GET /api/v1/quizzes/:id/readiness": controllers.AuthAdmin,
		"POST /api/v1/games/:id/host-sessions": controllers.AuthAdmin, "POST /api/v1/competition-teams/:id/rotate-code": controllers.AuthAdmin,
		"POST /api/v1/host/pair": controllers.AuthPublic, "POST /api/v1/display/claim": controllers.AuthPublic,
		"POST /api/v1/play/pin": controllers.AuthPublic, "POST /api/v1/play/join": controllers.AuthPublic,
		"POST /api/v1/host/display-tickets": controllers.AuthHost, "POST /api/v1/host/pairing-tickets": controllers.AuthHost,
		"POST /api/v1/host/game/teams": controllers.AuthHost, "GET /api/v1/host/game": controllers.AuthHost,
	} {
		assert.Equal(t, a, declared[k], k)
	}
	// /admin altındaki her uç, ve yalnız onlar, site sahibi ister; liste bilerek elle tutulur.
	var ownerRoutes []string
	for k, a := range declared {
		assert.Equal(t, strings.Contains(k, " /api/v1/admin/"), a == controllers.AuthOwner, k)
		assert.Equal(t, strings.Contains(k, " /api/v1/explore/"), a == controllers.AuthExplore, k)
		assert.Equal(t, strings.Contains(k, " /api/v1/moderation/"), a == controllers.AuthModerator, k)
		if a == controllers.AuthOwner {
			ownerRoutes = append(ownerRoutes, k)
		}
	}
	assert.ElementsMatch(t, []string{"GET /api/v1/admin/accounts", "POST /api/v1/admin/accounts",
		"POST /api/v1/admin/accounts/:id/password-link", "POST /api/v1/admin/accounts/:id/disable",
		"POST /api/v1/admin/accounts/:id/enable", "GET /api/v1/admin/events",
		"GET /api/v1/admin/account-requests", "POST /api/v1/admin/account-requests/:id/approve", "POST /api/v1/admin/account-requests/:id/reject",
		"GET /api/v1/admin/feedback", "POST /api/v1/admin/feedback/:id/resolve", "DELETE /api/v1/admin/feedback/:id",
		"GET /api/v1/admin/settings", "PUT /api/v1/admin/settings", "GET /api/v1/admin/games", "GET /api/v1/admin/status", "PATCH /api/v1/admin/accounts/:id",
		"PUT /api/v1/admin/accounts/:id/overrides/:capability", "DELETE /api/v1/admin/accounts/:id/overrides/:capability",
		"GET /api/v1/admin/explore/removed", "GET /api/v1/admin/quizzes/:id", "POST /api/v1/admin/quizzes/:id/unlock", "DELETE /api/v1/admin/quizzes/:id"}, ownerRoutes)
	assert.Equal(t, controllers.AuthPublic, declared["POST /api/v1/auth/password-link"])
	assert.Equal(t, controllers.AuthPublic, declared["POST /api/v1/auth/account-request"])
	assert.Equal(t, controllers.AuthPublic, declared["POST /api/v1/auth/login"])
	for k := range declared {
		assert.NotContains(t, k, "register")
		assert.NotContains(t, k, "signup")
	}
}

// Admin JWT biçimli ama geçersiz token host ucunda da 401/403 (bilgi sızmaz); admin ucunda önekli
// başka belirteç 403.
func TestWrongTokenTypeOnAdminEndpoint(t *testing.T) {
	e := newAdm(t)
	for _, tok := range []string{"shk_abc", "spk_abc", "sdk_abc"} {
		errCode(t, e.do(http.MethodGet, "/me", tok, nil), http.StatusForbidden, "forbidden")
	}
}
