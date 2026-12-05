package controllers_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/controllers"
	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
)

const (
	adminSecret = "controllers-test-jwt-secret-0123456789abcdef"
	adminPass   = "correct horse battery"
	testCost    = 4 // bcrypt.MinCost: testler hızlı kalsın
)

// newAuthSvc test admin servisi (düşük bcrypt maliyeti). clock nil ise gerçek saat.
func newAuthSvc(t *testing.T, clock services.Clock) *services.Auth {
	t.Helper()
	a, err := services.NewAuth(services.AuthOptions{Store: repository.New(testDB), Clock: clock, Secret: adminSecret, BcryptCost: testCost})
	require.NoError(t, err)
	return a
}

// resetUsers yalnızca test şemasındaki users tablosunu boşaltır.
func resetUsers(t *testing.T) {
	t.Helper()
	require.NoError(t, testDB.Where("1 = 1").Delete(&models.User{}).Error)
}

// makeAdmin doğrudan DB'ye yönetici yazar; tek yönetici kuralı (users_single_row) gereği önceki
// hesabı siler.
func makeAdmin(t *testing.T, email, pass string) models.User {
	t.Helper()
	resetUsers(t)
	h, err := bcrypt.GenerateFromPassword([]byte(pass), testCost)
	require.NoError(t, err)
	u := models.User{Email: email, Name: "Test", PasswordHash: string(h), TokenVersion: 1}
	require.NoError(t, testDB.Create(&u).Error)
	return u
}

// admEnv yalnızca admin uçlarını taşıyan küçük bir yönlendiricidir.
type admEnv struct {
	t     *testing.T
	r     *gin.Engine
	auth  *services.Auth
	clock *services.FakeClock
	lim   *middleware.Limiter
}

func newAdm(t *testing.T) *admEnv {
	t.Helper()
	resetUsers(t)
	clock := services.NewFakeClock(time.Now().UTC().Truncate(time.Second))
	auth := newAuthSvc(t, clock)
	lim := middleware.NewLimiter(clock.Now)
	r := gin.New()
	r.Use(middleware.RequestID(), middleware.RequestLog(), middleware.Recovery(), middleware.BodyLimit(middleware.DefaultBodyLimit))
	r.NoRoute(func(c *gin.Context) { controllers.RespondError(c, http.StatusNotFound, "not_found") })
	controllers.RegisterAdmin(r.Group("/api/v1"), controllers.Deps{Auth: auth, Limiter: lim})
	return &admEnv{t: t, r: r, auth: auth, clock: clock, lim: lim}
}

func (e *admEnv) do(method, path, token string, body any) *httptest.ResponseRecorder {
	e.t.Helper()
	var rd *bytes.Reader
	switch b := body.(type) {
	case nil:
		rd = bytes.NewReader(nil)
	case string:
		rd = bytes.NewReader([]byte(b))
	default:
		raw, err := json.Marshal(b)
		require.NoError(e.t, err)
		rd = bytes.NewReader(raw)
	}
	req := httptest.NewRequest(method, "/api/v1"+path, rd)
	req.Header.Set("Content-Type", "application/json")
	req.RemoteAddr = "10.1.2.3:1234"
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	e.r.ServeHTTP(rec, req)
	return rec
}

// login başarılı giriş yapıp token ve kullanıcı kimliğini döner.
func (e *admEnv) login(email, pass string) (token, id string) {
	e.t.Helper()
	d := data(e.t, e.do(http.MethodPost, "/auth/login", "", obj{"email": email, "password": pass}), http.StatusOK)
	tok, _ := d["token"].(string)
	user, _ := d["user"].(obj)
	uid, _ := user["id"].(string)
	require.NotEmpty(e.t, tok)
	return tok, uid
}

func uniqueEmail(prefix string) string { return fmt.Sprintf("%s-%s@example.test", prefix, randHex(6)) }
