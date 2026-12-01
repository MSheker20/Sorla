package middleware

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// DefaultBodyLimit genel istek gövdesi sınırıdır (64 KiB).
const DefaultBodyLimit int64 = 64 << 10

// BodyLimit gövdeyi max bayta sınırlar. Content-Length sınırı aşıyorsa gövde
// okunmadan 413 body_too_large döner; bilinmeyen uzunlukta okuma MaxBytesReader
// ile kesilir (gövdeyi okuyan controller *http.MaxBytesError'u 413'e çevirir).
func BodyLimit(max int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.ContentLength > max {
			c.AbortWithStatusJSON(http.StatusRequestEntityTooLarge,
				gin.H{"success": false, "error": "body_too_large"})
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, max)
		c.Next()
	}
}
