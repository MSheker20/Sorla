package middleware

import (
	"math"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// Limiter bellek içi token bucket ve ardışık başarısızlık engelleyicisidir (PC §9.5).
// Dış bağımlılık yok; API tek replica olduğu için süreç içi durum yeterlidir. Anahtarlar
// çağıranın verdiği dizgelerdir (ör. "join:ip:1.2.3.4"); eski kayıtlar düzenli süpürülür.
type Limiter struct {
	mu        sync.Mutex
	now       func() time.Time
	buckets   map[string]*bucket
	fails     map[string]*failState
	lastSweep time.Time
}

type bucket struct {
	tokens float64
	last   time.Time
}

type failState struct {
	times        []time.Time // pencere içindeki başarısızlıklar
	blockedUntil time.Time
}

const (
	sweepEvery  = time.Minute
	bucketIdle  = 10 * time.Minute
	maxTrackers = 100000
)

// NewLimiter now nil ise gerçek saati kullanır.
func NewLimiter(now func() time.Time) *Limiter {
	if now == nil {
		now = time.Now
	}
	return &Limiter{now: now, buckets: map[string]*bucket{}, fails: map[string]*failState{}}
}

// Allow anahtar için bir jeton harcar. rate saniyedeki jeton, burst kovanın kapasitesidir.
// Reddedilirse bir sonraki jetona kalan süreyi döner.
func (l *Limiter) Allow(key string, rate float64, burst int) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.sweepLocked(now)
	b, ok := l.buckets[key]
	if !ok {
		if len(l.buckets) >= maxTrackers {
			return false, time.Second // bellek koruması: yeni anahtar kabul edilmez
		}
		b = &bucket{tokens: float64(burst), last: now}
		l.buckets[key] = b
	}
	b.tokens = math.Min(float64(burst), b.tokens+now.Sub(b.last).Seconds()*rate)
	b.last = now
	if b.tokens >= 1 {
		b.tokens--
		return true, 0
	}
	wait := time.Duration((1 - b.tokens) / rate * float64(time.Second))
	return false, wait
}

// Blocked anahtarın şu an engelli olup olmadığını ve kalan süreyi döner.
func (l *Limiter) Blocked(key string) (time.Duration, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	f, ok := l.fails[key]
	if !ok {
		return 0, false
	}
	now := l.now()
	if now.Before(f.blockedUntil) {
		return f.blockedUntil.Sub(now), true
	}
	return 0, false
}

// Failure bir başarısızlık kaydeder: window içinde max başarısızlığa ulaşılırsa anahtar
// blockFor süre engellenir. Engellenip engellenmediğini döner.
func (l *Limiter) Failure(key string, window time.Duration, max int, blockFor time.Duration) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.sweepLocked(now)
	f, ok := l.fails[key]
	if !ok {
		if len(l.fails) >= maxTrackers {
			return false
		}
		f = &failState{}
		l.fails[key] = f
	}
	cut := now.Add(-window)
	kept := f.times[:0]
	for _, t := range f.times {
		if t.After(cut) {
			kept = append(kept, t)
		}
	}
	f.times = append(kept, now)
	if len(f.times) >= max {
		f.blockedUntil = now.Add(blockFor)
		f.times = nil
		return true
	}
	return false
}

// Reset anahtarın başarısızlık kaydını temizler (başarılı girişten sonra).
func (l *Limiter) Reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.fails, key)
}

func (l *Limiter) sweepLocked(now time.Time) {
	if now.Sub(l.lastSweep) < sweepEvery {
		return
	}
	l.lastSweep = now
	for k, b := range l.buckets {
		if now.Sub(b.last) > bucketIdle {
			delete(l.buckets, k)
		}
	}
	for k, f := range l.fails {
		if now.After(f.blockedUntil) && (len(f.times) == 0 || now.Sub(f.times[len(f.times)-1]) > bucketIdle) {
			delete(l.fails, k)
		}
	}
}

// KeyFunc isteğin hız sınırı anahtarını üretir; boş dize "sınırlama yok" demektir.
type KeyFunc func(c *gin.Context) string

// ByIP istemci IP'sine göre anahtar (güvenilen vekil ayarı Gin'dedir).
func ByIP(prefix string) KeyFunc {
	return func(c *gin.Context) string { return prefix + ":ip:" + c.ClientIP() }
}

// ByPrincipal kimlik doğrulama sonrası principal'a göre anahtar; kimlik yoksa IP'ye düşer.
func ByPrincipal(prefix string) KeyFunc {
	return func(c *gin.Context) string {
		if id := PrincipalID(c); id != "" {
			return prefix + ":tok:" + id
		}
		return prefix + ":ip:" + c.ClientIP()
	}
}

// RespondRateLimited 429 rate_limited + Retry-After yazar ve zinciri keser.
func RespondRateLimited(c *gin.Context, wait time.Duration) {
	secs := int(math.Ceil(wait.Seconds()))
	if secs < 1 {
		secs = 1
	}
	c.Header("Retry-After", strconv.Itoa(secs))
	c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{"success": false, "error": "rate_limited"})
}

// RateLimit her istek için anahtar başına bir jeton harcar; sınır aşılırsa 429.
func RateLimit(l *Limiter, key KeyFunc, rate float64, burst int) gin.HandlerFunc {
	return func(c *gin.Context) {
		k := key(c)
		if k == "" {
			c.Next()
			return
		}
		if ok, wait := l.Allow(k, rate, burst); !ok {
			RespondRateLimited(c, wait)
			return
		}
		c.Next()
	}
}
