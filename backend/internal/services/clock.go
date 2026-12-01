package services

import (
	"sort"
	"sync"
	"time"
)

// Clock iş kurallarındaki tek zaman kaynağıdır (CODING_RULES §3.7). Zamanlayıcı da saat
// üzerinden kurulur; böylece testler sahte saatle gerçek bekleme olmadan çalışır.
type Clock interface {
	Now() time.Time
	AfterFunc(d time.Duration, f func()) Timer
}

// Timer durdurulabilir bir zamanlayıcıdır.
type Timer interface {
	Stop() bool
}

// RealClock sistem saatidir; zamanları UTC üretir.
type RealClock struct{}

// Now UTC şimdiki zamanı döner.
func (RealClock) Now() time.Time { return time.Now().UTC() }

// AfterFunc time.AfterFunc'u sarar.
func (RealClock) AfterFunc(d time.Duration, f func()) Timer { return time.AfterFunc(d, f) }

// FakeClock elle ilerletilen test saatidir. Advance, vadesi gelen zamanlayıcıları
// vade sırasıyla ve saat kilidi bırakılmış hâlde, çağıran goroutine'de çalıştırır.
type FakeClock struct {
	mu     sync.Mutex
	now    time.Time
	seq    int
	timers []*fakeTimer
}

type fakeTimer struct {
	c       *FakeClock
	when    time.Time
	seq     int
	f       func()
	stopped bool
	fired   bool
}

// NewFakeClock verilen anda başlayan sahte saat üretir.
func NewFakeClock(start time.Time) *FakeClock { return &FakeClock{now: start.UTC()} }

// Now sahte şimdiki zamanı döner.
func (c *FakeClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

// AfterFunc d sonra f'yi çalıştıracak sahte zamanlayıcı kurar.
func (c *FakeClock) AfterFunc(d time.Duration, f func()) Timer {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.seq++
	t := &fakeTimer{c: c, when: c.now.Add(d), seq: c.seq, f: f}
	c.timers = append(c.timers, t)
	return t
}

// Stop zamanlayıcıyı durdurur; tetiklenmemişse true döner.
func (t *fakeTimer) Stop() bool {
	t.c.mu.Lock()
	defer t.c.mu.Unlock()
	if t.stopped || t.fired {
		return false
	}
	t.stopped = true
	return true
}

// Advance saati d kadar ilerletir ve vadesi gelen zamanlayıcıları çalıştırır.
func (c *FakeClock) Advance(d time.Duration) {
	c.mu.Lock()
	target := c.now.Add(d)
	c.mu.Unlock()
	for {
		c.mu.Lock()
		var due *fakeTimer
		sort.Slice(c.timers, func(i, j int) bool {
			if c.timers[i].when.Equal(c.timers[j].when) {
				return c.timers[i].seq < c.timers[j].seq
			}
			return c.timers[i].when.Before(c.timers[j].when)
		})
		kept := c.timers[:0]
		for _, t := range c.timers {
			if t.stopped || t.fired {
				continue
			}
			kept = append(kept, t)
		}
		c.timers = kept
		if len(c.timers) > 0 && !c.timers[0].when.After(target) {
			due = c.timers[0]
			due.fired = true
			if due.when.After(c.now) {
				c.now = due.when
			}
		} else {
			c.now = target
		}
		c.mu.Unlock()
		if due == nil {
			return
		}
		due.f()
	}
}

// PendingTimers durdurulmamış ve tetiklenmemiş zamanlayıcı sayısını döner (testler).
func (c *FakeClock) PendingTimers() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	n := 0
	for _, t := range c.timers {
		if !t.stopped && !t.fired {
			n++
		}
	}
	return n
}
