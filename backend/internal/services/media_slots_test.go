package services

import "testing"

func TestNewMediaDecodeSlots(t *testing.T) {
	t.Parallel()
	if got := NewMedia(MediaOptions{}).proc.Capacity(); got != DefaultMediaDecodeSlots {
		t.Fatalf("varsayılan yuva = %d, want 1", got)
	}
	if got := NewMedia(MediaOptions{DecodeSlots: 3}).proc.Capacity(); got != 3 {
		t.Fatalf("ayarlı yuva = %d, want 3", got)
	}
}
