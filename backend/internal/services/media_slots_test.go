package services

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestNewMediaDecodeSlots(t *testing.T) {
	t.Parallel()
	if got := NewMedia(MediaOptions{}).proc.Capacity(); got != DefaultMediaDecodeSlots {
		t.Fatalf("varsayılan yuva = %d, want 1", got)
	}
	if got := NewMedia(MediaOptions{DecodeSlots: 3}).proc.Capacity(); got != 3 {
		t.Fatalf("ayarlı yuva = %d, want 3", got)
	}
}

// TestAcquireSlotBoundsHeavyWork: yuva doluyken ikinci iş bekler; istek iptal edilirse vazgeçer.
func TestAcquireSlotBoundsHeavyWork(t *testing.T) {
	t.Parallel()
	m := NewMedia(MediaOptions{})
	release, err := m.AcquireSlot(context.Background())
	require.NoError(t, err)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, err = m.AcquireSlot(ctx)
	require.ErrorIs(t, err, context.Canceled)
	release()
	release, err = m.AcquireSlot(context.Background())
	require.NoError(t, err)
	release()
}
