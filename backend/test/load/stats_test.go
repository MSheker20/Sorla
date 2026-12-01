package main

import (
	"testing"
	"time"
)

func TestPercentileNearestRank(t *testing.T) {
	var s series
	for i := 100; i >= 1; i-- {
		s.add(time.Duration(i) * time.Millisecond)
	}
	m := s.summary()
	cases := []struct {
		name      string
		got, want time.Duration
	}{
		{"min", m.Min, time.Millisecond},
		{"p50", m.P50, 50 * time.Millisecond},
		{"p95", m.P95, 95 * time.Millisecond},
		{"p99", m.P99, 99 * time.Millisecond},
		{"max", m.Max, 100 * time.Millisecond},
	}
	for _, c := range cases {
		if c.got != c.want {
			t.Errorf("%s = %v, want %v", c.name, c.got, c.want)
		}
	}
	if m.N != 100 {
		t.Errorf("n = %d", m.N)
	}
}

func TestPercentileEdges(t *testing.T) {
	if got := percentile(nil, 95); got != 0 {
		t.Errorf("empty = %v", got)
	}
	one := []time.Duration{7}
	for _, p := range []float64{0, 50, 99, 100} {
		if got := percentile(one, p); got != 7 {
			t.Errorf("p%v of single = %v", p, got)
		}
	}
	if got := percentile([]time.Duration{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20}, 95); got != 19 {
		t.Errorf("p95 of 20 = %v, want 19", got)
	}
}
