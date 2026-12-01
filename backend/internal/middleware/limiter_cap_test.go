package middleware

import (
	"bytes"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Harita dolunca yeni anahtar reddedilmez: en eski (en az yakın kullanılan) atılır.
func TestLimiterEvictsLeastRecentlyUsedWhenFull(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	l := newLimiter(func() time.Time { return now }, 3)
	for _, k := range []string{"a", "b", "c"} {
		ok, _ := l.Allow(k, 1, 1)
		require.True(t, ok)
	}
	ok, _ := l.Allow("a", 1, 1) // a yakın kullanıldı (jeton yok: reddedilir ama dokunulur)
	assert.False(t, ok)
	ok, _ = l.Allow("d", 1, 1) // dolu: en eski "b" atılır, yeni anahtar KABUL edilir
	assert.True(t, ok, "dolu limiter yeni anahtarı reddetmemeli")
	assert.Equal(t, 3, l.size())
	ok, _ = l.Allow("a", 1, 1)
	assert.False(t, ok, "yakın kullanılan a atılmamalı (kovası boş kalır)")
	ok, _ = l.Allow("b", 1, 1)
	assert.True(t, ok, "b atılmıştı: yeni kova dolu başlar")
}

// Dolu harita kilidi devre dışı bırakmaz: Failure yeni anahtarı da sayar ve engeller.
func TestLimiterFailureStillBlocksWhenFull(t *testing.T) {
	now := time.Unix(1_700_000_000, 0)
	l := newLimiter(func() time.Time { return now }, 2)
	l.Failure("x1", time.Minute, 5, time.Minute)
	l.Failure("x2", time.Minute, 5, time.Minute)
	var blocked bool
	for i := 0; i < 3; i++ {
		blocked = l.Failure("attacker", time.Minute, 3, 10*time.Minute)
	}
	assert.True(t, blocked)
	wait, ok := l.Blocked("attacker")
	assert.True(t, ok)
	assert.Equal(t, 10*time.Minute, wait)
}

// Doluluk eşiği aşılınca uyarı loglanır; dakikada en çok bir kez ve anahtar (IP) yazılmadan.
func TestLimiterCapacityWarningIsRateLimitedAndAnonymous(t *testing.T) {
	var buf bytes.Buffer
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&buf, nil)))
	t.Cleanup(func() { slog.SetDefault(prev) })

	now := time.Unix(1_700_000_000, 0)
	l := newLimiter(func() time.Time { return now }, 10)
	for i := 0; i < 30; i++ {
		l.Allow(fmt.Sprintf("join:ip:198.51.100.%d", i), 1, 1)
	}
	out := buf.String()
	assert.Equal(t, 1, strings.Count(out, "rate limiter capacity high"), out)
	assert.NotContains(t, out, "198.51.100", "uyarı anahtar/IP içermez")
	now = now.Add(2 * time.Minute)
	l.Allow("join:ip:198.51.100.200", 1, 1)
	assert.Equal(t, 2, strings.Count(buf.String(), "rate limiter capacity high"))
}

// IPv6 istemciler /64 önekine göre anahtarlanır: aynı /64'teki adresler tek kovayı paylaşır.
func TestByIPGroupsIPv6Slash64(t *testing.T) {
	gin.SetMode(gin.TestMode)
	key := func(addr string) string {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodGet, "/", nil)
		c.Request.RemoteAddr = addr
		return ByIP("join")(c)
	}
	assert.Equal(t, "join:ip:2001:db8:1:2::/64", key("[2001:db8:1:2::1]:443"))
	assert.Equal(t, key("[2001:db8:1:2::1]:443"), key("[2001:db8:1:2:aaaa::9]:443"))
	assert.NotEqual(t, key("[2001:db8:1:2::1]:443"), key("[2001:db8:1:3::1]:443"))
	assert.Equal(t, "join:ip:203.0.113.9", key("203.0.113.9:1234"))
}
