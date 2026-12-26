package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/controllers"
	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Seed ile oluşan yönetici gerçek HTTP uçlarından giriş yapabilir ve token'ı /me'de kabul edilir.
func TestSeededAdminCanLogin(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db, _ := isolatedDB(t, "test_seed_login")
	in := adminEnv{present: true, email: "boss@example.com", name: "Patron", password: "seed-login-pass-2026"}
	created, err := ensureAdmin(db, in)
	require.NoError(t, err)
	require.True(t, created)

	auth, err := services.NewAuth(services.AuthOptions{Store: repository.New(db), Secret: testJWTSecret})
	require.NoError(t, err)
	r := gin.New()
	controllers.RegisterAdmin(r.Group("/api/v1"), controllers.Deps{Auth: auth, Accounts: services.NewAccounts(repository.New(db), nil), Limiter: middleware.NewLimiter(nil)})

	do := func(method, path, token string, body any) *httptest.ResponseRecorder {
		raw, err := json.Marshal(body)
		require.NoError(t, err)
		req := httptest.NewRequest(method, path, bytes.NewReader(raw))
		req.Header.Set("Content-Type", "application/json")
		if token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		}
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		return rec
	}
	bad := do(http.MethodPost, "/api/v1/auth/login", "", map[string]string{"email": in.email, "password": "wrong-password-123"})
	assert.Equal(t, http.StatusUnauthorized, bad.Code)

	rec := do(http.MethodPost, "/api/v1/auth/login", "", map[string]string{"email": "BOSS@example.com", "password": in.password})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var out struct {
		Data struct {
			Token string `json:"token"`
			User  struct {
				Email string `json:"email"`
				Name  string `json:"name"`
			} `json:"user"`
		} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &out))
	assert.Equal(t, "boss@example.com", out.Data.User.Email)
	assert.Equal(t, "Patron", out.Data.User.Name)

	me := do(http.MethodGet, "/api/v1/me", out.Data.Token, nil)
	assert.Equal(t, http.StatusOK, me.Code, me.Body.String())
}
