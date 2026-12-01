package controllers

import (
	"context"
	"log/slog"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

// readyTimeout /health/ready içindeki veritabanı denetiminin süre sınırıdır.
const readyTimeout = 2 * time.Second

// Pinger veritabanı erişilebilirliğini denetler (*sql.DB karşılar).
type Pinger interface {
	PingContext(ctx context.Context) error
}

// BuildInfo derleme sırasında -ldflags ile verilen sürüm bilgisidir.
type BuildInfo struct {
	Version string `json:"version"`
	Commit  string `json:"commit"`
	BuiltAt string `json:"built_at"`
}

// SystemController sağlık ve sürüm uçlarını sunar.
type SystemController struct {
	db   Pinger // nil olabilir (veritabanı yok)
	info BuildInfo
}

// NewSystemController db nil ise /health/ready her zaman 503 döner.
func NewSystemController(db Pinger, info BuildInfo) *SystemController {
	return &SystemController{db: db, info: info}
}

// Health canlılık: veritabanına dokunmaz, zarfsızdır.
func (s *SystemController) Health(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}

// Ready hazırlık: veritabanı ping'i; zarfsızdır.
func (s *SystemController) Ready(c *gin.Context) {
	if s.db == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"status": "db_unavailable"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), readyTimeout)
	defer cancel()
	if err := s.db.PingContext(ctx); err != nil {
		slog.WarnContext(c.Request.Context(), "readiness check failed", "err", err)
		c.JSON(http.StatusServiceUnavailable, gin.H{"status": "db_unavailable"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "ready"})
}

// Version derleme bilgisini zarflı döner.
func (s *SystemController) Version(c *gin.Context) {
	Respond(c, http.StatusOK, s.info)
}
