// Package middleware ortak HTTP ara katmanlarını içerir.
package middleware

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"regexp"

	"github.com/gin-gonic/gin"
)

// RequestIDHeader istek kimliği başlığıdır.
const RequestIDHeader = "X-Request-ID"

// RequestIDKey gin bağlamında istek kimliğinin anahtarıdır.
const RequestIDKey = "request_id"

var uuidRe = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

// RequestID istemci UUID gönderdiyse onu, değilse yeni bir UUIDv4 kullanır ve yanıta yazar.
func RequestID() gin.HandlerFunc {
	return func(c *gin.Context) {
		id := c.GetHeader(RequestIDHeader)
		if !uuidRe.MatchString(id) {
			var err error
			id, err = newUUID()
			if err != nil {
				// crypto/rand pratikte hata vermez; vermezse kimliksiz devam edilir.
				c.Next()
				return
			}
		}
		c.Set(RequestIDKey, id)
		c.Header(RequestIDHeader, id)
		c.Next()
	}
}

func newUUID() (string, error) {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", fmt.Errorf("random uuid: %w", err)
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	h := hex.EncodeToString(b[:])
	return h[0:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:], nil
}
