package controllers_test

import (
	"encoding/base64"
	"encoding/json"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/controllers"
	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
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
	d := data(t, e.do(http.MethodPost, "/me/sessions/revoke-all", a, nil), http.StatusOK)
	fresh, _ := d["token"].(string)
	errCode(t, e.do(http.MethodGet, "/me", a, nil), http.StatusUnauthorized, "unauthorized")
	errCode(t, e.do(http.MethodGet, "/me", b, nil), http.StatusUnauthorized, "unauthorized")
	require.Equal(t, http.StatusOK, e.do(http.MethodGet, "/me", fresh, nil).Code)
	e.login(email, adminPass) // parola değişmedi
}

// ---- yönetici hesapları

func TestAdminUsersCRUDRules(t *testing.T) {
	e := newAdm(t)
	email := uniqueEmail("boss")
	boss := makeAdmin(t, email, adminPass)
	tok, bossID := e.login(email, adminPass)
	require.Equal(t, boss.ID.String(), bossID)

	// Kayıt: e-posta küçük harfe çevrilip saklanır; yanıtta parola/özet yok.
	newEmail := "New-" + randHex(6) + "@Example.Test"
	rec := e.do(http.MethodPost, "/admin/users", tok, obj{"email": newEmail, "name": " Yeni ", "password": "a long enough pass"})
	created := data(t, rec, http.StatusCreated)
	assert.Equal(t, strings.ToLower(newEmail), created["email"])
	assert.Equal(t, "Yeni", created["name"])
	assert.NotContains(t, rec.Body.String(), "password")
	assert.NotContains(t, rec.Body.String(), "$2a$")
	newID, _ := created["id"].(string)
	var stored models.User
	require.NoError(t, testDB.Where("id = ?", newID).Take(&stored).Error)
	assert.Equal(t, 1, stored.TokenVersion)
	require.NoError(t, bcrypt.CompareHashAndPassword([]byte(stored.PasswordHash), []byte("a long enough pass")))

	errCode(t, e.do(http.MethodPost, "/admin/users", tok, obj{"email": strings.ToUpper(newEmail), "name": "X", "password": "a long enough pass"}), http.StatusConflict, "email_taken")
	errCode(t, e.do(http.MethodPost, "/admin/users", tok, obj{"email": uniqueEmail("w"), "name": "X", "password": "short"}), http.StatusBadRequest, "weak_password")
	errCode(t, e.do(http.MethodPost, "/admin/users", tok, obj{"email": "not-an-email", "name": "X", "password": "a long enough pass"}), http.StatusBadRequest, "validation_failed")
	errCode(t, e.do(http.MethodPost, "/admin/users", tok, obj{"email": uniqueEmail("n"), "name": "", "password": "a long enough pass"}), http.StatusBadRequest, "validation_failed")
	errCode(t, e.do(http.MethodPost, "/admin/users", tok, obj{"email": uniqueEmail("n"), "name": strings.Repeat("n", 81), "password": "a long enough pass"}), http.StatusBadRequest, "validation_failed")
	errCode(t, e.do(http.MethodPost, "/admin/users", tok, obj{"email": uniqueEmail("n"), "name": "X", "password": "a long enough pass", "token_version": 9}), http.StatusBadRequest, "validation_failed")

	// Liste: parola özeti ve token_version yok.
	rec = e.do(http.MethodGet, "/admin/users", tok, nil)
	list, _ := decode(t, rec)["data"].([]any)
	assert.Len(t, list, 2)
	assert.NotContains(t, rec.Body.String(), "password")
	assert.NotContains(t, rec.Body.String(), "token_version")

	// Yeni yönetici giriş yapabilir.
	nt, _ := e.login(strings.ToLower(newEmail), "a long enough pass")

	// Kendini silemez (409), başkası silinebilir; silinenin token'ı düşer.
	errCode(t, e.do(http.MethodDelete, "/admin/users/"+bossID, tok, nil), http.StatusConflict, "cannot_delete_self")
	errCode(t, e.do(http.MethodDelete, "/admin/users/not-a-uuid", tok, nil), http.StatusNotFound, "not_found")
	errCode(t, e.do(http.MethodDelete, "/admin/users/"+uuid.NewString(), tok, nil), http.StatusNotFound, "not_found")
	data(t, e.do(http.MethodDelete, "/admin/users/"+newID, tok, nil), http.StatusOK)
	errCode(t, e.do(http.MethodGet, "/me", nt, nil), http.StatusUnauthorized, "unauthorized")

	// Açık kayıt yok.
	for _, p := range []string{"/auth/register", "/auth/signup", "/register", "/users"} {
		errCode(t, e.do(http.MethodPost, p, "", obj{"email": uniqueEmail("x"), "password": "a long enough pass"}), http.StatusNotFound, "not_found")
	}
	errCode(t, e.do(http.MethodPost, "/admin/users", "", obj{"email": uniqueEmail("x"), "name": "X", "password": "a long enough pass"}), http.StatusUnauthorized, "unauthorized")
}

func TestAdminDeleteLastAdminAndRace(t *testing.T) {
	e := newAdm(t)
	only := makeAdmin(t, uniqueEmail("only"), adminPass)
	// İşlem yapan yönetici başka bir eşzamanlı silmeyle gitmiş olsa bile son yönetici korunur.
	err := e.auth.DeleteUser(t.Context(), uuid.New(), only.ID)
	require.ErrorIs(t, err, services.ErrLastAdmin)
	status := func(err error) string { return services.Code(err) }
	assert.Equal(t, "last_admin", status(err))
	_, _, known := middleware.MapError(err)
	assert.True(t, known)
	rec := e.do(http.MethodGet, "/admin/users", func() string { tk, _ := e.login(only.Email, adminPass); return tk }(), nil)
	assert.Equal(t, http.StatusOK, rec.Code)

	// İki yönetici birbirini aynı anda siler: tam olarak biri başarılır, en az bir yönetici kalır.
	a := only
	b := makeAdmin(t, uniqueEmail("b"), adminPass)
	var wg sync.WaitGroup
	res := make([]error, 2)
	wg.Add(2)
	go func() { defer wg.Done(); res[0] = e.auth.DeleteUser(t.Context(), a.ID, b.ID) }()
	go func() { defer wg.Done(); res[1] = e.auth.DeleteUser(t.Context(), b.ID, a.ID) }()
	wg.Wait()
	ok := 0
	for _, r := range res {
		if r == nil {
			ok++
		} else {
			assert.Contains(t, []string{"last_admin", "not_found"}, services.Code(r), "%v", r)
		}
	}
	assert.Equal(t, 1, ok, "tam olarak bir silme başarılı olmalı: %v", res)
	var n int64
	require.NoError(t, testDB.Model(&models.User{}).Count(&n).Error)
	assert.EqualValues(t, 1, n)
}

// ---- hata kodu eşlemesi

func TestAdminErrorCodesMapped(t *testing.T) {
	want := map[string]int{
		"invalid_credentials": http.StatusUnauthorized, "account_locked": http.StatusLocked,
		"wrong_password": http.StatusBadRequest, "weak_password": http.StatusBadRequest,
		"email_taken": http.StatusConflict, "last_admin": http.StatusConflict, "cannot_delete_self": http.StatusConflict,
	}
	for code, status := range want {
		err := map[string]error{
			"invalid_credentials": services.ErrInvalidCredentials, "account_locked": services.ErrAccountLocked,
			"wrong_password": services.ErrWrongPassword, "weak_password": services.ErrWeakPassword,
			"email_taken": services.ErrEmailTaken, "last_admin": services.ErrLastAdmin, "cannot_delete_self": services.ErrCannotDeleteSelf,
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
		services.ErrStageTeamLimit: 400, services.ErrOptionCount: 400, services.ErrExactlyOneCorrect: 400, services.ErrAssetKindMismatch: 400,
		services.ErrUnsupportedLocale: 400, services.ErrWeakPIN: 400,
		services.ErrCompetitionLive: 409, services.ErrStageLimit: 409, services.ErrStageHasSessions: 409, services.ErrTeamLimit: 409,
		services.ErrTeamHasHistory: 409, services.ErrTeamColorTaken: 409, services.ErrTeamShapeTaken: 409, services.ErrStageNotEditable: 409,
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
	created := data(t, e.do(http.MethodPost, "/admin/users", pwTok, obj{"email": uniqueEmail("new"), "name": "N", "password": newPW}), http.StatusCreated)
	revTok := data(t, e.do(http.MethodPost, "/me/sessions/revoke-all", pwTok, nil), http.StatusOK)["token"].(string)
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
	assert.NotContains(t, logs, created["email"].(string), "yeni yönetici e-postası istek logunda olmamalı")
}

// ---- rol matrisi

var pathParam = regexp.MustCompile(`:[A-Za-z]+`)

// TestRoleMatrix kayıtlı her uç × {token yok, admin, host, player, display}: eşleşen rol
// 401/403 almaz (admin_host uçlarında admin ve host eşleşir); belirteçsiz 401 unauthorized; başka rolün belirteci 403 forbidden (admin ucuna
// host belirteci dahil). Public uçlar hiçbir belirteçten 401/403 üretmez.
func TestRoleMatrix(t *testing.T) {
	resetUsers(t)
	rw := buildRich(t, worldCfg{})
	admin := makeAdmin(t, uniqueEmail("matrix"), adminPass)
	require.NotEmpty(t, rw.routes)

	roles := []string{"admin", "host", "player", "display"}
	joinTeam := 0
	mint := map[string]func() string{
		"admin": func() string {
			res, err := rw.auth.Login(t.Context(), admin.Email, adminPass)
			require.NoError(t, err)
			return res.Token
		},
		"host": func() string { return rw.hostLogin() },
		"player": func() string {
			joinTeam++
			return rw.join(joinTeam % 3)
		},
		"display": func() string { return rw.displayKey(rw.hostLogin()) },
	}
	toks := map[string]string{}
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
			assert.NotContains(t, []int{401, 403}, rec.Code, label+" belirteçsiz")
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
				assert.NotContains(t, []int{401, 403}, rec.Code, label+" "+role)
			case ri.Auth == role || (ri.Auth == controllers.AuthAdminHost && (role == "admin" || role == "host")):
				assert.NotContains(t, []int{401, 403}, rec.Code, label+" eşleşen rol "+role+": "+rec.Body.String())
				// Yıkıcı uçlardan sonra belirteci yenile.
				toks[role] = mint[role]()
			default:
				assert.Equal(t, http.StatusForbidden, rec.Code, label+" "+role+": "+rec.Body.String())
				assert.Contains(t, rec.Body.String(), `"forbidden"`, label+" "+role)
			}
		}
	}
	for _, auth := range []string{controllers.AuthAdmin, controllers.AuthHost, controllers.AuthPlayer, controllers.AuthDisplay, controllers.AuthPublic, controllers.AuthAdminHost} {
		assert.True(t, seen[auth], "matriste %s ucu yok", auth)
	}
	// Her kayıtlı rota açıkça bir kimlik türü bildirir.
	for _, ri := range rw.routes {
		assert.Contains(t, []string{controllers.AuthPublic, controllers.AuthAdmin, controllers.AuthHost, controllers.AuthPlayer, controllers.AuthDisplay, controllers.AuthAdminHost}, ri.Auth, ri.Method+" "+ri.Path)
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
	assert.Equal(t, controllers.AuthAdmin, declared["POST /api/v1/admin/users"])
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
