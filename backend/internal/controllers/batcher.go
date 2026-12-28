package controllers

import (
	"context"
	"fmt"
	"runtime/debug"
	"sync"
	"time"
)

// batchTimeout paylaşılan hesabın üst süresidir; hesap tek bir isteğin iptaline bağlı değildir.
const batchTimeout = 10 * time.Second

// batcher aynı anahtarla aynı anda gelen istekleri tek hesapta toplar. Sonuç saklanmaz: her çağıran,
// kendisi geldikten SONRA başlayan bir hesabın sonucunu alır (süren hesaba katılmaz, sıradakini bekler).
// Böylece bayat durum verilmez ve geçersiz kılma gerekmez. Sıfır değeri kullanıma hazırdır.
type batcher[K comparable, V any] struct {
	mu   sync.Mutex
	next map[K]*batch[V] // anahtar varsa o anahtarda süren hesap vardır; değer sıradaki hesaptır (yoksa nil)
}

type batch[V any] struct {
	done chan struct{}
	run  func() (V, error)
	val  V
	err  error
}

// Do key için paylaşılan sonucu döner. fn'e verilen bağlam çağıranın değerlerini taşır ama iptalini taşımaz.
// Dönen değer başka isteklerle paylaşılır, değiştirilmemelidir.
func (b *batcher[K, V]) Do(ctx context.Context, key K, fn func(context.Context) (V, error)) (V, error) {
	b.mu.Lock()
	if b.next == nil {
		b.next = map[K]*batch[V]{}
	}
	c, running := b.next[key]
	if c == nil {
		c = &batch[V]{done: make(chan struct{}), run: func() (V, error) {
			fctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), batchTimeout)
			defer cancel()
			return fn(fctx)
		}}
		if running {
			b.next[key] = c
		} else {
			b.next[key] = nil
			go b.loop(key, c)
		}
	}
	b.mu.Unlock()

	select {
	case <-c.done:
		return c.val, c.err
	case <-ctx.Done():
		var zero V
		return zero, ctx.Err()
	}
}

func (b *batcher[K, V]) loop(key K, c *batch[V]) {
	for c != nil {
		c.exec()
		b.mu.Lock()
		if c = b.next[key]; c == nil {
			delete(b.next, key)
		} else {
			b.next[key] = nil
		}
		b.mu.Unlock()
	}
}

// exec hesabı çalıştırır. Panik burada hataya çevrilir: istek dışı goroutine'de gin'in kurtarması yoktur.
func (c *batch[V]) exec() {
	defer close(c.done)
	defer func() {
		if p := recover(); p != nil {
			c.err = fmt.Errorf("shared state panic: %v\n%s", p, debug.Stack())
		}
	}()
	c.val, c.err = c.run()
}
