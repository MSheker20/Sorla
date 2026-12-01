package repository

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestInTxRetriesSerializationAndDeadlock(t *testing.T) {
	s := New(testDB)
	for _, code := range []string{"40P01", "40001"} {
		calls := 0
		err := s.InTx(context.Background(), func(r *Repo) error {
			calls++
			if calls < 3 {
				return fmt.Errorf("wrapped: %w", &pgconn.PgError{Code: code})
			}
			return nil
		})
		require.NoError(t, err, code)
		assert.Equal(t, 3, calls, code)
	}
}

func TestInTxGivesUpWithConflictError(t *testing.T) {
	s := New(testDB)
	calls := 0
	err := s.InTx(context.Background(), func(r *Repo) error {
		calls++
		return &pgconn.PgError{Code: "40P01"}
	})
	require.Error(t, err)
	assert.Equal(t, maxTxAttempts, calls, "sınırlı yeniden deneme")
	assert.True(t, errors.Is(err, ErrTxConflict))
	assert.True(t, IsTxConflict(err))
}

func TestInTxDoesNotRetryOtherErrors(t *testing.T) {
	s := New(testDB)
	calls := 0
	boom := errors.New("boom")
	err := s.InTx(context.Background(), func(r *Repo) error {
		calls++
		return boom
	})
	assert.ErrorIs(t, err, boom)
	assert.Equal(t, 1, calls)
	assert.False(t, IsTxConflict(err))
	assert.False(t, IsTxConflict(&pgconn.PgError{Code: "23505"}))
}

func TestInTxStopsRetryingOnCancelledContext(t *testing.T) {
	s := New(testDB)
	ctx, cancel := context.WithCancel(context.Background())
	calls := 0
	err := s.InTx(ctx, func(r *Repo) error {
		calls++
		cancel()
		return &pgconn.PgError{Code: "40001"}
	})
	require.Error(t, err)
	assert.Equal(t, 1, calls)
}
