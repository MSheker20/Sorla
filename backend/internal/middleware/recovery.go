package middleware

import (
	"log/slog"
	"net/http"

	"github.com/gin-gonic/gin"
)

// Recovery panic'i yakalar, loglar ve istemciye 500 internal_error zarfı döner
// (yalnızca son savunma; istek yolunda panic kullanılmaz).
func Recovery() gin.HandlerFunc {
	return func(c *gin.Context) {
		defer func() {
			if r := recover(); r != nil {
				if r == http.ErrAbortHandler {
					panic(r) // bilinçli bağlantı kesme (yarım kalan dosya akışı); net/http sessizce kapatır
				}
				slog.ErrorContext(c.Request.Context(), "panic recovered",
					"request_id", c.GetString(RequestIDKey),
					"method", c.Request.Method,
					"path", c.Request.URL.Path,
					"panic", r,
				)
				if !c.Writer.Written() {
					c.AbortWithStatusJSON(http.StatusInternalServerError,
						gin.H{"success": false, "error": "internal_error"})
					return
				}
				c.Abort()
			}
		}()
		c.Next()
	}
}
