package main

import (
	"testing"
	"time"
)

func TestAnswerDelay(t *testing.T) {
	ms := func(n int) *int { return &n }
	for name, tc := range map[string]struct {
		spread    time.Duration
		remaining *int
		lo, hi    time.Duration
	}{
		"süresiz soru":              {15 * time.Second, nil, botMinAnswer, 15 * time.Second},
		"kısa süre cevabı öne alır": {15 * time.Second, ms(5000), botMinAnswer, 4 * time.Second},
		"hepsi aynı anda":           {0, ms(5000), 0, 0},
		"süre bitmiş":               {15 * time.Second, ms(0), 0, 0},
	} {
		t.Run(name, func(t *testing.T) {
			for range 200 {
				if d := answerDelay(tc.spread, tc.remaining); d < tc.lo || d > tc.hi {
					t.Fatalf("gecikme %s, beklenen %s–%s", d, tc.lo, tc.hi)
				}
			}
		})
	}
}
