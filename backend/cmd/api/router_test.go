package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/controllers"
	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

type fakePinger struct{ err error }

func (f fakePinger) PingContext(context.Context) error { return f.err }

func get(t *testing.T, db controllers.Pinger, path string) *httptest.ResponseRecorder {
	t.Helper()
	gin.SetMode(gin.TestMode)
	r, _, err := newRouter(db, controllers.BuildInfo{Version: "1.2.3", Commit: "abc", BuiltAt: "2026-12-01"}, nil, nil)
	require.NoError(t, err)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
	return w
}

func TestHealth(t *testing.T) {
	w := get(t, nil, "/health") // DB'ye dokunmaz: nil olsa da 200
	assert.Equal(t, http.StatusOK, w.Code)
	assert.JSONEq(t, `{"status":"ok"}`, w.Body.String())
	assert.NotEmpty(t, w.Header().Get("X-Request-ID"))
}

func TestReady(t *testing.T) {
	tests := []struct {
		name string
		db   controllers.Pinger
		code int
		body string
	}{
		{"DB yok", nil, http.StatusServiceUnavailable, `{"status":"db_unavailable"}`},
		{"ping hatası", fakePinger{errors.New("down")}, http.StatusServiceUnavailable, `{"status":"db_unavailable"}`},
		{"ping tamam", fakePinger{}, http.StatusOK, `{"status":"ready"}`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			w := get(t, tt.db, "/health/ready")
			assert.Equal(t, tt.code, w.Code)
			assert.JSONEq(t, tt.body, w.Body.String())
		})
	}
}

func TestBackupHealth(t *testing.T) {
	gin.SetMode(gin.TestMode)
	now := time.Now().UTC()
	run := func(ago time.Duration, verified, offsite bool) string {
		return fmt.Sprintf(`{"finished_at":%q,"verified":%t,"offsite":%t}`, now.Add(-ago).Format(time.RFC3339), verified, offsite)
	}
	tests := []struct {
		name, last, success string
		code                int
		status              string
	}{
		{"kayıt yok", "", "", 503, "stale"},
		{"dün gece tamam", run(time.Hour, true, true), run(time.Hour, true, true), 200, "ok"},
		{"son gece kopyalanamadı, önceki başarı taze", run(time.Hour, true, false), run(25*time.Hour, true, true), 503, "failed"},
		{"son gece doğrulanamadı", run(time.Hour, false, true), run(25*time.Hour, true, true), 503, "failed"},
		{"cron çalışmıyor", run(27*time.Hour, true, true), run(27*time.Hour, true, true), 503, "stale"},
		{"bozuk kayıt", "bozuk", "bozuk", 503, "stale"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dir := t.TempDir()
			for name, body := range map[string]string{"backup-last-run.json": tt.last, "backup-last-success.json": tt.success} {
				if body != "" {
					require.NoError(t, os.WriteFile(filepath.Join(dir, name), []byte(body), 0o600))
				}
			}
			r := gin.New()
			r.GET("/health/backup", controllers.NewSystemController(nil, controllers.BuildInfo{}, services.Site{StatusDir: dir}).Backup)
			w := httptest.NewRecorder()
			r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/health/backup", nil))
			assert.Equal(t, tt.code, w.Code)
			assert.JSONEq(t, `{"status":"`+tt.status+`"}`, w.Body.String())
		})
	}
	assert.Equal(t, http.StatusServiceUnavailable, get(t, nil, "/health/backup").Code) // rota kayıtlı
}

func TestVersion(t *testing.T) {
	w := get(t, nil, "/api/v1/version")
	assert.Equal(t, http.StatusOK, w.Code)
	assert.JSONEq(t, `{"success":true,"data":{"version":"1.2.3","commit":"abc","built_at":"2026-12-01"}}`, w.Body.String())
}

func TestUnknownRoute(t *testing.T) {
	w := get(t, nil, "/nope")
	assert.Equal(t, http.StatusNotFound, w.Code)
	assert.JSONEq(t, `{"success":false,"error":"not_found"}`, w.Body.String())
}

func TestDBEndpointsUnavailableWithoutServices(t *testing.T) {
	for _, path := range []string{"/api/v1/play/state", "/api/v1/display/state", "/api/v1/host/game/state"} {
		w := get(t, nil, path)
		assert.Equal(t, http.StatusServiceUnavailable, w.Code, path)
		assert.JSONEq(t, `{"success":false,"error":"db_unavailable"}`, w.Body.String(), path)
	}
}

// DB kurulamadığında (servisler var, bağlantı yok) kimlik gerektiren uçlar 503 db_unavailable döner;
// kimlik gerektirmeyen ve DB'ye dokunmayan uçlar etkilenmez.
func TestDBDownReturns503(t *testing.T) {
	gin.SetMode(gin.TestMode)
	gdb, err := gorm.Open(postgres.Open("postgres://x:y@127.0.0.1:1/z?sslmode=disable&connect_timeout=1"), &gorm.Config{DisableAutomaticPing: true})
	require.NoError(t, err)
	store := repository.New(gdb)
	deps := &controllers.Deps{Game: services.NewGame(services.GameOptions{Store: store}), Access: services.NewAccess(store, nil),
		Limiter: middleware.NewLimiter(nil)}
	t.Cleanup(deps.Game.Close)
	r, routes, err := newRouter(nil, controllers.BuildInfo{}, nil, deps)
	require.NoError(t, err)
	require.NotEmpty(t, routes)

	for _, tc := range []struct{ method, path, token string }{
		{http.MethodGet, "/api/v1/play/state", "spk_abc"},
		{http.MethodGet, "/api/v1/display/state", "sdk_abc"},
		{http.MethodGet, "/api/v1/host/game/state", "shk_abc"},
	} {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		req.Header.Set("Authorization", "Bearer "+tc.token)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		assert.Equal(t, http.StatusServiceUnavailable, w.Code, tc.path)
		assert.JSONEq(t, `{"success":false,"error":"db_unavailable"}`, w.Body.String(), tc.path)
	}
	// Kimlik gerektirmeyen uçlar yine yanıt verir.
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/health", nil))
	assert.Equal(t, http.StatusOK, w.Code)
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/health/ready", nil))
	assert.Equal(t, http.StatusServiceUnavailable, w.Code)
}
