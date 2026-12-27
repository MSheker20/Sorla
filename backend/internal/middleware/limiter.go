package middleware

import (
	"container/list"
	"log/slog"
	"math"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/MSheker20/Sorla/backend/pkg/netkey"
	"github.com/gin-gonic/gin"
)

// Limiter bellek içi token bucket ve ardışık başarısızlık engelleyicisidir (PC §9.5).
// Dış bağımlılık yok; API tek replica olduğu için süreç içi durum yeterlidir. Anahtarlar
// çağıranın verdiği dizgelerdir (ör. "join:ip:1.2.3.4"); eski kayıtlar düzenli süpürülür.
//
// Bellek sınırlıdır: her harita en çok `capacity` anahtar tutar. Dolunca yeni anahtar REDDEDİLMEZ
// (aksi hâlde anahtar seli sınırı ve kilidi herkes için devre dışı bırakırdı); en az yakın kullanılan
// anahtar atılır (LRU). Başarısızlık haritasında önce engelli olmayan en eski kayıt atılır; böylece
// sel, engellenmiş bir saldırganın kilidini kolayca sildiremez. Doluluk eşiği aşılınca dakikada en
// çok bir kez uyarı loglanır (anahtar/IP yazılmaz).
type Limiter struct {
	mu        sync.Mutex
	now       func() time.Time
	buckets   *lru[bucket]
	fails     *lru[failState]
	lastSweep time.Time
	lastWarn  time.Time
	evicted   int // son uyarıdan beri atılan anahtar sayısı
}

type bucket struct {
	tokens float64
	last   time.Time
	full   time.Time // kovanın dolacağı an; önce süpürülürse yavaş dolan sınır sıfırlanırdı
}

type failState struct {
	times        []time.Time // pencere içindeki başarısızlıklar
	blockedUntil time.Time
	expires      time.Time // bundan sonra kayıt süpürülebilir (son başarısızlık + pencere)
}

const (
	sweepEvery     = time.Minute
	bucketIdle     = 10 * time.Minute
	maxTrackers    = 100000
	warnEvery      = time.Minute
	warnFillPct    = 90 // doluluk yüzdesi; aşılınca uyarı
	evictScanLimit = 16 // engelli olmayan kurban ararken bakılan en eski kayıt sayısı
)

// NewLimiter now nil ise gerçek saati kullanır.
func NewLimiter(now func() time.Time) *Limiter { return newLimiter(now, maxTrackers) }

func newLimiter(now func() time.Time, capacity int) *Limiter {
	if now == nil {
		now = time.Now
	}
	return &Limiter{now: now, buckets: newLRU[bucket](capacity), fails: newLRU[failState](capacity)}
}

// size iki haritadaki toplam anahtar sayısıdır (testler için).
func (l *Limiter) size() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.buckets.len() + l.fails.len()
}

// Allow anahtar için bir jeton harcar. rate saniyedeki jeton, burst kovanın kapasitesidir.
// Reddedilirse bir sonraki jetona kalan süreyi döner.
func (l *Limiter) Allow(key string, rate float64, burst int) (bool, time.Duration) {
	ok, wait, warn := l.allow(key, rate, burst)
	l.warn(warn)
	return ok, wait
}

func (l *Limiter) allow(key string, rate float64, burst int) (bool, time.Duration, *capacityWarning) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	l.sweepLocked(now)
	b, ok := l.buckets.get(key)
	if !ok {
		var ev bool
		b, ev = l.buckets.add(key, bucket{tokens: float64(burst), last: now}, nil)
		if ev {
			l.evicted++
		}
	}
	warn := l.checkCapacityLocked(now)
	b.tokens = math.Min(float64(burst), b.tokens+now.Sub(b.last).Seconds()*rate)
	b.last = now
	allowed := b.tokens >= 1
	if allowed {
		b.tokens--
	}
	b.full = now.Add(time.Duration((float64(burst) - b.tokens) / rate * float64(time.Second)))
	if allowed {
		return true, 0, warn
	}
	wait := time.Duration((1 - b.tokens) / rate * float64(time.Second))
	return false, wait, warn
}

// Blocked anahtarın şu an engelli olup olmadığını ve kalan süreyi döner.
func (l *Limiter) Blocked(key string) (time.Duration, bool) {
	l.mu.Lock()
	defer l.mu.Unlock()
	f, ok := l.fails.get(key)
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
	blocked, warn := l.failure(key, window, max, blockFor)
	l.warn(warn)
	return blocked
}

func (l *Limiter) failure(key string, window time.Duration, max int, blockFor time.Duration) (bool, *capacityWarning) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.failureLocked(l.now(), key, window, max, blockFor)
}

// Reserve denemeyi sonucu bilinmeden başarısız sayar: anahtar engelliyse kalan süreyi ve false döner.
// Denetim ve sayma tek kilit altındadır; eşzamanlı istekler max'tan fazla deneme yapamaz. Deneme
// başarısızlık değilse Refund ya da Reset çağrılır.
func (l *Limiter) Reserve(key string, window time.Duration, max int, blockFor time.Duration) (time.Duration, bool) {
	l.mu.Lock()
	now := l.now()
	if f, ok := l.fails.get(key); ok && now.Before(f.blockedUntil) {
		l.mu.Unlock()
		return f.blockedUntil.Sub(now), false
	}
	_, warn := l.failureLocked(now, key, window, max, blockFor)
	l.mu.Unlock()
	l.warn(warn)
	return 0, true
}

// Refund Reserve ile sayılan bir denemeyi geri alır; engeli o deneme doldurmuşsa engel de kalkar.
func (l *Limiter) Refund(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if f, ok := l.fails.get(key); ok && len(f.times) > 0 {
		f.times = f.times[:len(f.times)-1]
		f.blockedUntil = time.Time{}
	}
}

func (l *Limiter) failureLocked(now time.Time, key string, window time.Duration, max int, blockFor time.Duration) (bool, *capacityWarning) {
	l.sweepLocked(now)
	f, ok := l.fails.get(key)
	if !ok {
		var ev bool
		f, ev = l.fails.add(key, failState{}, func(v *failState) bool { return !now.Before(v.blockedUntil) })
		if ev {
			l.evicted++
		}
	}
	warn := l.checkCapacityLocked(now)
	if !f.blockedUntil.IsZero() && !now.Before(f.blockedUntil) { // biten engelden sonra sayım baştan başlar
		f.times, f.blockedUntil = nil, time.Time{}
	}
	f.expires = now.Add(window)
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
		return true, warn
	}
	return false, warn
}

// Reset anahtarın başarısızlık kaydını temizler (başarılı girişten sonra).
func (l *Limiter) Reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.fails.remove(key)
}

// capacityWarning kilit dışında loglanacak doluluk uyarısıdır (mutex tutulurken log yazılmaz).
type capacityWarning struct {
	buckets, fails, capacity, evicted int
}

func (l *Limiter) checkCapacityLocked(now time.Time) *capacityWarning {
	limit := l.buckets.cap * warnFillPct / 100
	if l.evicted == 0 && l.buckets.len() < limit && l.fails.len() < limit {
		return nil
	}
	if !l.lastWarn.IsZero() && now.Sub(l.lastWarn) < warnEvery {
		return nil
	}
	l.lastWarn = now
	w := &capacityWarning{buckets: l.buckets.len(), fails: l.fails.len(), capacity: l.buckets.cap, evicted: l.evicted}
	l.evicted = 0
	return w
}

func (l *Limiter) warn(w *capacityWarning) {
	if w == nil {
		return
	}
	slog.Warn("rate limiter capacity high", "buckets", w.buckets, "fail_trackers", w.fails,
		"capacity", w.capacity, "evicted", w.evicted)
}

func (l *Limiter) sweepLocked(now time.Time) {
	if now.Sub(l.lastSweep) < sweepEvery {
		return
	}
	l.lastSweep = now
	l.buckets.removeIf(func(b *bucket) bool { return now.Sub(b.last) > bucketIdle && !now.Before(b.full) })
	l.fails.removeIf(func(f *failState) bool {
		return now.After(f.blockedUntil) && now.After(f.expires)
	})
}

// lru kapasitesi sınırlı, en az yakın kullanılanı atan anahtar → değer haritasıdır. Eşzamanlılık
// güvenliği yoktur; Limiter.mu altında kullanılır.
type lru[V any] struct {
	cap int
	ll  *list.List // ön = en yeni
	m   map[string]*list.Element
}

type lruItem[V any] struct {
	key string
	val V
}

func newLRU[V any](capacity int) *lru[V] {
	if capacity < 1 {
		capacity = 1
	}
	return &lru[V]{cap: capacity, ll: list.New(), m: map[string]*list.Element{}}
}

func (c *lru[V]) len() int { return len(c.m) }

// get değeri döner ve anahtarı en yeni yapar.
func (c *lru[V]) get(key string) (*V, bool) {
	e, ok := c.m[key]
	if !ok {
		return nil, false
	}
	c.ll.MoveToFront(e)
	return &e.Value.(*lruItem[V]).val, true
}

// add yeni anahtarı ekler; dolunca bir kayıt atar (atıldıysa true). evictable verilirse en eski
// evictScanLimit kayıt içinde ona uyan ilk kayıt atılır, hiçbiri uymazsa en eski kayıt.
func (c *lru[V]) add(key string, v V, evictable func(*V) bool) (*V, bool) {
	evicted := false
	if len(c.m) >= c.cap {
		victim := c.ll.Back()
		if evictable != nil {
			for e, n := c.ll.Back(), 0; e != nil && n < evictScanLimit; e, n = e.Prev(), n+1 {
				if evictable(&e.Value.(*lruItem[V]).val) {
					victim = e
					break
				}
			}
		}
		if victim != nil {
			c.ll.Remove(victim)
			delete(c.m, victim.Value.(*lruItem[V]).key)
			evicted = true
		}
	}
	it := &lruItem[V]{key: key, val: v}
	c.m[key] = c.ll.PushFront(it)
	return &it.val, evicted
}

func (c *lru[V]) remove(key string) {
	if e, ok := c.m[key]; ok {
		c.ll.Remove(e)
		delete(c.m, key)
	}
}

func (c *lru[V]) removeIf(pred func(*V) bool) {
	for e := c.ll.Back(); e != nil; {
		prev := e.Prev()
		it := e.Value.(*lruItem[V])
		if pred(&it.val) {
			c.ll.Remove(e)
			delete(c.m, it.key)
		}
		e = prev
	}
}

// ClientKey istemci IP'sinin hız sınırı anahtarıdır: IPv4 olduğu gibi, IPv6 /64 önekine indirgenir
// (güvenilen vekil ayarı Gin'dedir).
func ClientKey(c *gin.Context) string { return netkey.ClientKey(c.ClientIP()) }

// KeyFunc isteğin hız sınırı anahtarını üretir; boş dize "sınırlama yok" demektir.
type KeyFunc func(c *gin.Context) string

// ByIP istemci IP'sine göre anahtar (güvenilen vekil ayarı Gin'dedir).
func ByIP(prefix string) KeyFunc {
	return func(c *gin.Context) string { return prefix + ":ip:" + ClientKey(c) }
}

// ByPrincipal kimlik doğrulama sonrası principal'a göre anahtar; kimlik yoksa IP'ye düşer.
func ByPrincipal(prefix string) KeyFunc {
	return func(c *gin.Context) string {
		if id := PrincipalID(c); id != "" {
			return prefix + ":tok:" + id
		}
		return prefix + ":ip:" + ClientKey(c)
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
