package services

import (
	"fmt"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/assert"
)

// Ölü kilit/serileştirme hatası tek yerde (Code) kararlı `version_conflict` koduna eşlenir: 500 değil 409.
func TestCodeMapsTxConflictToVersionConflict(t *testing.T) {
	assert.Equal(t, "version_conflict", Code(fmt.Errorf("finalize: %w", repository.ErrTxConflict)))
	assert.Equal(t, "version_conflict", Code(&pgconn.PgError{Code: "40P01"}))
	assert.Equal(t, "version_conflict", Code(fmt.Errorf("x: %w", &pgconn.PgError{Code: "40001"})))
	assert.Equal(t, "", Code(&pgconn.PgError{Code: "23505"}))
	assert.Equal(t, "not_found", Code(ErrNotFound))
}
