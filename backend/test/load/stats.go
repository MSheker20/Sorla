package main

import (
	"fmt"
	"math"
	"sort"
	"sync"
	"time"
)

// series bir ölçüm dizisidir (eşzamanlı ekleme güvenli).
type series struct {
	name string
	mu   sync.Mutex
	vals []time.Duration
}

func (s *series) add(d time.Duration) {
	s.mu.Lock()
	s.vals = append(s.vals, d)
	s.mu.Unlock()
}

// percentile en yakın sıra yöntemiyle p. yüzdeliği döner (p 0–100). Boş dizide 0.
func percentile(sorted []time.Duration, p float64) time.Duration {
	if len(sorted) == 0 {
		return 0
	}
	rank := int(math.Ceil(p / 100 * float64(len(sorted))))
	if rank < 1 {
		rank = 1
	}
	if rank > len(sorted) {
		rank = len(sorted)
	}
	return sorted[rank-1]
}

type summary struct {
	N                       int
	Min, P50, P95, P99, Max time.Duration
}

func (s *series) summary() summary {
	s.mu.Lock()
	vals := append([]time.Duration(nil), s.vals...)
	s.mu.Unlock()
	sort.Slice(vals, func(i, j int) bool { return vals[i] < vals[j] })
	out := summary{N: len(vals)}
	if len(vals) == 0 {
		return out
	}
	out.Min, out.Max = vals[0], vals[len(vals)-1]
	out.P50, out.P95, out.P99 = percentile(vals, 50), percentile(vals, 95), percentile(vals, 99)
	return out
}

func ms(d time.Duration) string { return fmt.Sprintf("%.1f", float64(d.Microseconds())/1000) }

func (s *series) line() string {
	m := s.summary()
	return fmt.Sprintf("%-34s n=%-4d min=%-7s p50=%-7s p95=%-7s p99=%-7s max=%s (ms)",
		s.name, m.N, ms(m.Min), ms(m.P50), ms(m.P95), ms(m.P99), ms(m.Max))
}
