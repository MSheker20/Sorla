package controllers

import (
	"context"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// waiting anahtarda süren hesap dışında bekleyen bir hesap var mı.
func (b *batcher[K, V]) waiting(key K) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.next[key] != nil
}

// Süren hesap sırasında gelenler o hesabı değil, kendilerinden sonra başlayan tek hesabı paylaşır:
// başlangıçtan sonra değişen durum kimseye bayat verilmez.
func TestBatcherSharesOnlyLaterRuns(t *testing.T) {
	var b batcher[string, int64]
	var runs atomic.Int64
	release, started := make(chan struct{}), make(chan struct{}, 2)
	fn := func(context.Context) (int64, error) {
		n := runs.Add(1)
		started <- struct{}{}
		<-release
		return n, nil
	}
	var wg sync.WaitGroup
	ask := func(want int64) {
		wg.Go(func() {
			got, err := b.Do(t.Context(), "k", fn)
			assert.NoError(t, err)
			assert.Equal(t, want, got)
		})
	}
	ask(1)
	<-started
	for range 50 {
		ask(2)
	}
	require.Eventually(t, func() bool { return b.waiting("k") }, time.Second, time.Millisecond)
	time.Sleep(50 * time.Millisecond) // 50 istek de sıraya girsin
	close(release)
	wg.Wait()
	assert.Equal(t, int64(2), runs.Load())
	require.Eventually(t, func() bool { b.mu.Lock(); defer b.mu.Unlock(); return len(b.next) == 0 }, time.Second, time.Millisecond, "biten anahtar silinir")
}

// Hesabı başlatan istek koparsa paylaşan öteki istekler etkilenmez.
func TestBatcherCallerCancel(t *testing.T) {
	var b batcher[string, int]
	first, second := make(chan struct{}), make(chan struct{})
	go func() {
		_, _ = b.Do(context.Background(), "k", func(context.Context) (int, error) { close(first); <-second; return 1, nil })
	}()
	<-first
	ctx, cancel := context.WithCancel(context.Background())
	gone := make(chan error, 1)
	go func() {
		_, err := b.Do(ctx, "k", func(ctx context.Context) (int, error) { return 2, ctx.Err() })
		gone <- err
	}()
	require.Eventually(t, func() bool { return b.waiting("k") }, time.Second, time.Millisecond)
	cancel()
	require.ErrorIs(t, <-gone, context.Canceled)
	stay := make(chan int, 1)
	go func() {
		v, err := b.Do(context.Background(), "k", func(context.Context) (int, error) { return 3, nil })
		assert.NoError(t, err)
		stay <- v
	}()
	time.Sleep(20 * time.Millisecond)
	close(second)
	assert.Equal(t, 2, <-stay)
}

// Panik süreci düşürmez, hata olarak döner; anahtar kullanılmaya devam eder.
func TestBatcherPanic(t *testing.T) {
	var b batcher[string, int]
	_, err := b.Do(t.Context(), "k", func(context.Context) (int, error) { panic("boom") })
	require.ErrorContains(t, err, "boom")
	v, err := b.Do(t.Context(), "k", func(context.Context) (int, error) { return 7, nil })
	require.NoError(t, err)
	assert.Equal(t, 7, v)
}
