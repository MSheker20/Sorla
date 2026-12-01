package controllers

import (
	"log/slog"
	"net/http"

	"github.com/gin-gonic/gin"
)

// requestIDHeader istek kimliği başlığıdır (middleware.RequestID ile aynı).
const requestIDHeader = "X-Request-ID"

type successEnvelope struct {
	Success bool `json:"success"`
	Data    any  `json:"data"`
}

type errorEnvelope struct {
	Success bool   `json:"success"`
	Error   string `json:"error"`
}

// Respond başarı zarfını yazar: {"success":true,"data":...}.
func Respond(c *gin.Context, status int, data any) {
	c.JSON(status, successEnvelope{Success: true, Data: data})
}

// RespondError hata zarfını yazar; code kararlı bir snake_case koddur (insan metni değil).
func RespondError(c *gin.Context, status int, code string) {
	c.JSON(status, errorEnvelope{Success: false, Error: code})
}

// RespondInternal beklenmeyen hatayı istek kimliğiyle loglar; istemciye yalnızca
// 500 internal_error döner (ayrıntı sızmaz).
func RespondInternal(c *gin.Context, err error) {
	slog.ErrorContext(c.Request.Context(), "internal error",
		"request_id", c.Writer.Header().Get(requestIDHeader),
		"method", c.Request.Method,
		"path", c.Request.URL.Path,
		"err", err,
	)
	RespondError(c, http.StatusInternalServerError, "internal_error")
}
