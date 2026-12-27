package controllers_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	siteOrigin = "https://sorla.test"
	macChrome  = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"
)

// browser çerez taşıyan bir istemcidir.
type browser struct {
	*admEnv
	cookie *http.Cookie
	origin string
}

func (b *browser) post(path string, body any) *httptest.ResponseRecorder {
	b.t.Helper()
	raw, err := json.Marshal(body)
	require.NoError(b.t, err)
	req := httptest.NewRequest(http.MethodPost, "/api/v1"+path, bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", macChrome)
	if b.origin != "" {
		req.Header.Set("Origin", b.origin)
	}
	if b.cookie != nil {
		req.AddCookie(b.cookie)
	}
	rec := httptest.NewRecorder()
	b.r.ServeHTTP(rec, req)
	for _, c := range rec.Result().Cookies() {
		b.cookie = c
		if c.MaxAge < 0 {
			b.cookie = nil
		}
	}
	return rec
}

func (b *browser) signIn(email string, remember bool) string {
	b.t.Helper()
	d := data(b.t, b.post("/auth/login", obj{"email": email, "password": adminPass, "remember": remember}), http.StatusOK)
	return d["token"].(string)
}

func (b *browser) refresh() string {
	b.t.Helper()
	return data(b.t, b.post("/auth/refresh", obj{}), http.StatusOK)["token"].(string)
}

func (b *browser) refused() {
	b.t.Helper()
	errCode(b.t, b.post("/auth/refresh", obj{}), http.StatusUnauthorized, "unauthorized")
	assert.Nil(b.t, b.cookie, "geçersiz anahtar tarayıcıdan silinir")
}

func (e *admEnv) works(tok string) {
	e.t.Helper()
	require.Equal(e.t, http.StatusOK, e.do(http.MethodGet, "/me", tok, nil).Code)
}

func (e *admEnv) dropped(tok string) {
	e.t.Helper()
	errCode(e.t, e.do(http.MethodGet, "/me", tok, nil), http.StatusUnauthorized, "unauthorized")
}

func (e *admEnv) devices(tok string) []obj {
	e.t.Helper()
	var out struct{ Data []obj }
	rec := e.do(http.MethodGet, "/me/sessions", tok, nil)
	require.Equal(e.t, http.StatusOK, rec.Code)
	require.NoError(e.t, json.Unmarshal(rec.Body.Bytes(), &out))
	return out.Data
}

func newBrowser(e *admEnv) *browser { return &browser{admEnv: e, origin: siteOrigin} }

func TestRememberIsOptIn(t *testing.T) {
	e := newAdm(t)
	u := makeAdmin(t, uniqueEmail("rem"), adminPass)
	b := newBrowser(e)
	tok := b.signIn(u.Email, false)
	assert.Nil(t, b.cookie)
	assert.Empty(t, e.devices(tok))
	b.refused()

	rec := b.post("/auth/login", obj{"email": u.Email, "password": adminPass, "remember": true})
	key := b.cookie
	require.NotNil(t, key)
	assert.True(t, key.HttpOnly)
	assert.True(t, key.Secure)
	assert.Equal(t, http.SameSiteStrictMode, key.SameSite)
	assert.Equal(t, "/api/v1/auth", key.Path)
	assert.Equal(t, int(services.AdminSessionIdle/time.Second), key.MaxAge)
	assert.NotContains(t, rec.Body.String(), key.Value, "anahtar gövdede dönmez")
	var row models.AdminSession
	require.NoError(t, testDB.Where("user_id = ?", u.ID).Take(&row).Error)
	assert.NotContains(t, key.Value, row.TokenHash)
	assert.Equal(t, "Chrome, Mac", row.Label)
}

func TestRememberedDeviceLifetime(t *testing.T) {
	e := newAdm(t)
	u := makeAdmin(t, uniqueEmail("life"), adminPass)
	b := newBrowser(e)
	first := b.signIn(u.Email, true)
	start := e.clock.Now()

	e.clock.Advance(13 * time.Hour)
	e.dropped(first)
	// Aynı anahtarla iki sekme: ikisi de çalışır.
	one, two := b.refresh(), b.refresh()
	e.works(one)
	e.works(two)

	// Her kullanım süreyi uzatır, 90 gün aşılmaz.
	for range 3 {
		e.clock.Advance(29 * 24 * time.Hour)
		e.works(b.refresh())
	}
	left := start.Add(services.AdminSessionMax).Sub(e.clock.Now())
	assert.Equal(t, int(left/time.Second), b.cookie.MaxAge)
	last := func() string { e.clock.Advance(left - time.Hour); return b.refresh() }()
	e.works(last)
	e.clock.Advance(2 * time.Hour)
	e.dropped(last)
	b.refused()

	// 30 gün kullanılmayan cihaz düşer.
	b.signIn(u.Email, true)
	e.clock.Advance(services.AdminSessionIdle + time.Second)
	b.refused()
	e.auth.SweepSessions(t.Context())
	var n int64
	require.NoError(t, testDB.Model(&models.AdminSession{}).Where("user_id = ?", u.ID).Count(&n).Error)
	assert.Zero(t, n)
}

func TestLogoutAndAccountSwitchForget(t *testing.T) {
	e := newAdm(t)
	u, other := makeAdmin(t, uniqueEmail("out"), adminPass), makeAdmin(t, uniqueEmail("out2"), adminPass)
	b := newBrowser(e)
	tok := b.signIn(u.Email, true)
	old := b.cookie
	data(t, b.post("/auth/logout", obj{}), http.StatusOK)
	assert.Nil(t, b.cookie)
	e.dropped(tok)
	b.cookie = old
	b.refused()
	data(t, b.post("/auth/logout", obj{}), http.StatusOK) // hatırlanmayan tarayıcıda da başarılı

	tok = b.signIn(u.Email, true)
	old = b.cookie
	e.works(b.signIn(other.Email, false))
	assert.Nil(t, b.cookie)
	e.dropped(tok)
	b.cookie = old
	b.refused()
}

func TestRememberedDevicesList(t *testing.T) {
	e := newAdm(t)
	u, other := makeAdmin(t, uniqueEmail("dev"), adminPass), makeAdmin(t, uniqueEmail("dev2"), adminPass)
	a, b, c := newBrowser(e), newBrowser(e), newBrowser(e)
	tokA := a.signIn(u.Email, true)
	e.clock.Advance(time.Minute)
	tokB := b.signIn(u.Email, true)
	tokC := c.signIn(other.Email, true)

	list := e.devices(tokA)
	require.Len(t, list, 2)
	assert.Equal(t, false, list[0]["current"], "son kullanılan önce")
	assert.Equal(t, true, list[1]["current"])
	assert.NotContains(t, e.do(http.MethodGet, "/me/sessions", tokA, nil).Body.String(), "hash")

	id := list[0]["id"]
	errCode(t, e.do(http.MethodPost, "/me/sessions/revoke", tokC, obj{"id": id}), http.StatusNotFound, "not_found")
	e.works(tokB)
	data(t, e.do(http.MethodPost, "/me/sessions/revoke", tokA, obj{"id": id}), http.StatusOK)
	e.dropped(tokB)
	b.refused()
	e.works(tokA)
}

func TestPasswordEventsDropRememberedDevices(t *testing.T) {
	e := newAdm(t)
	u := makeAdmin(t, uniqueEmail("pw"), adminPass)
	a, b := newBrowser(e), newBrowser(e)
	tokA := a.signIn(u.Email, true)
	b.signIn(u.Email, true)

	fresh := data(t, e.do(http.MethodPost, "/me/sessions/revoke-all", tokA, obj{"current_password": adminPass}), http.StatusOK)["token"].(string)
	e.works(fresh)
	e.works(a.refresh())
	b.refused()

	b.signIn(u.Email, true)
	fresh = data(t, e.do(http.MethodPut, "/me/password", fresh, obj{"current_password": adminPass, "new_password": adminPass + "!"}), http.StatusOK)["token"].(string)
	e.works(fresh)
	e.works(a.refresh())
	b.refused()

	// Dondurma ve şifre sıfırlama bu cihazı da düşürür.
	repo := repository.New(testDB).Repo(t.Context())
	require.NoError(t, repo.SetUserDisabled(u.ID, true, e.clock.Now()))
	key := a.cookie
	a.refused()
	require.NoError(t, repo.SetUserDisabled(u.ID, false, e.clock.Now()))
	a.cookie = key
	a.refused()
	e.dropped(fresh)
}

func TestSessionCookieRoutesNeedOwnOrigin(t *testing.T) {
	e := newAdm(t)
	u := makeAdmin(t, uniqueEmail("orig"), adminPass)
	b := newBrowser(e)
	tok := b.signIn(u.Email, true)
	for _, o := range []string{"", "null", "https://evil.sorla.test", "http://sorla.test"} {
		b.origin = o
		for _, p := range []string{"/auth/refresh", "/auth/logout"} {
			errCode(t, b.post(p, obj{}), http.StatusForbidden, "forbidden")
		}
	}
	e.works(tok)
	b.origin = siteOrigin
	for _, v := range []string{"x", "sst_" + strings.Repeat("a", 43), uuid.NewString()} {
		b.cookie = &http.Cookie{Name: "sorla_studio", Value: v}
		b.refused()
	}
}
