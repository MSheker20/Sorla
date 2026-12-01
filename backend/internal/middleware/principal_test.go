package middleware

import (
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"syscall"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
)

// Kimlik bağlam yardımcıları ve principal'a göre hız sınırı anahtarı.
func TestPrincipalHelpersAndKeys(t *testing.T) {
	gin.SetMode(gin.TestMode)
	ctx := func() *gin.Context {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodGet, "/", nil)
		c.Request.RemoteAddr = "203.0.113.9:1234"
		return c
	}
	c := ctx()
	assert.Nil(t, HostFrom(c))
	assert.Nil(t, PlayerFrom(c))
	assert.Nil(t, DisplayFrom(c))
	assert.Equal(t, "", PrincipalID(c))
	assert.Equal(t, "state:ip:203.0.113.9", ByPrincipal("state")(c), "kimlik yoksa IP'ye düşer")

	hid, did, kid := uuid.New(), uuid.New(), uuid.New()
	c = ctx()
	c.Set(ctxHost, &services.HostPrincipal{SessionID: hid})
	assert.Equal(t, hid, HostFrom(c).SessionID)
	assert.Equal(t, "h:"+hid.String(), PrincipalID(c))
	assert.Equal(t, "act:tok:h:"+hid.String(), ByPrincipal("act")(c))

	c = ctx()
	c.Set(ctxPlayer, &services.PlayerPrincipal{DeviceID: did})
	assert.Equal(t, did, PlayerFrom(c).DeviceID)
	assert.Equal(t, "p:"+did.String(), PrincipalID(c))

	c = ctx()
	c.Set(ctxDisplay, &services.DisplayPrincipal{KeyID: kid})
	assert.Equal(t, kid, DisplayFrom(c).KeyID)
	assert.Equal(t, "d:"+kid.String(), PrincipalID(c))

	// Yanlış tipte bağlam değeri nil döner (panik yok).
	c = ctx()
	c.Set(ctxHost, "x")
	assert.Nil(t, HostFrom(c))
}

func TestIsDBUnavailableVariants(t *testing.T) {
	assert.True(t, IsDBUnavailable(&net.OpError{Op: "dial", Err: errors.New("x")}))
	assert.True(t, IsDBUnavailable(fmt.Errorf("w: %w", syscall.ECONNREFUSED)))
	assert.True(t, IsDBUnavailable(errors.New("sql: database is closed")))
	assert.True(t, IsDBUnavailable(errors.New("driver: bad connection")))
	assert.False(t, IsDBUnavailable(errors.New("syntax error")))
	l := NewLimiter(nil)
	ok, _ := l.Allow("k", 1, 1)
	assert.True(t, ok)
	_, wait := l.Allow("k", 1, 1)
	assert.Greater(t, wait, time.Duration(0))
}
