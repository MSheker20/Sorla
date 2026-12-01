package services

import (
	"sync"
	"time"

	"github.com/google/uuid"
)

// timerMap oturum başına tek bir zamanlayıcı tutar (CODING_RULES §3.4). Mutex yalnızca
// harita içindir; tutulurken DB çağrısı, log ya da başka kilit alınmaz.
type timerMap struct {
	clock  Clock
	mu     sync.Mutex
	m      map[uuid.UUID]*timerEntry
	closed bool
	wg     sync.WaitGroup
}

type timerEntry struct {
	t Timer
}

func newTimerMap(c Clock) *timerMap {
	return &timerMap{clock: c, m: map[uuid.UUID]*timerEntry{}}
}

// set oturumun zamanlayıcısını d sonra f'yi çalıştıracak biçimde (yeniden) kurar.
func (t *timerMap) set(id uuid.UUID, d time.Duration, f func()) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.closed {
		return
	}
	if old, ok := t.m[id]; ok {
		old.t.Stop()
	}
	e := &timerEntry{}
	// e.t kilit altında atanır; geri çağrı enter'da aynı kilidi beklediği için yarış yoktur.
	e.t = t.clock.AfterFunc(d, func() {
		if !t.enter(id, e) {
			return
		}
		defer t.wg.Done()
		f()
	})
	t.m[id] = e
}

// enter tetiklenen zamanlayıcının hâlâ geçerli olduğunu doğrular ve haritadan çıkarır.
func (t *timerMap) enter(id uuid.UUID, self *timerEntry) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.closed {
		return false
	}
	// İptal edilmiş ya da yenisiyle değiştirilmiş (Stop geç kalmış) zamanlayıcı çalışmaz.
	if cur, ok := t.m[id]; !ok || cur != self {
		return false
	}
	delete(t.m, id)
	t.wg.Add(1)
	return true
}

// cancel oturumun zamanlayıcısını durdurur ve haritadan siler.
func (t *timerMap) cancel(id uuid.UUID) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if old, ok := t.m[id]; ok {
		old.t.Stop()
		delete(t.m, id)
	}
}

// has oturum için kurulu zamanlayıcı olup olmadığını döner.
func (t *timerMap) has(id uuid.UUID) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	_, ok := t.m[id]
	return ok
}

// stopAll tüm zamanlayıcıları durdurur ve çalışan geri çağrıları bekler (kapanış).
func (t *timerMap) stopAll() {
	t.mu.Lock()
	t.closed = true
	for id, tm := range t.m {
		tm.t.Stop()
		delete(t.m, id)
	}
	t.mu.Unlock()
	t.wg.Wait()
}
