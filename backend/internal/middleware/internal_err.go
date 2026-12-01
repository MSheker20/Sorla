package middleware

import (
	"log/slog"

	"github.com/gin-gonic/gin"
)

// RecordInternal beklenmeyen hatayı istek kimliğiyle loglar (ayrıntı istemciye gitmez).
func RecordInternal(c *gin.Context, err error) {
	slog.ErrorContext(c.Request.Context(), "internal error",
		"request_id", c.GetString(RequestIDKey),
		"method", c.Request.Method,
		"path", c.Request.URL.Path,
		"err", err,
	)
}
