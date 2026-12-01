package models_test

import (
	"encoding/json"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestModelHelpers(t *testing.T) {
	assert.True(t, models.IsSupportedLocale("tr"))
	assert.True(t, models.IsSupportedLocale("en"))
	assert.False(t, models.IsSupportedLocale("de"))
	assert.False(t, models.IsSupportedLocale(""))
	assert.True(t, models.GameSession{Status: models.StatusFinished}.IsTerminal())
	assert.True(t, models.GameSession{Status: models.StatusAborted}.IsTerminal())
	assert.False(t, models.GameSession{Status: models.StatusRevealed}.IsTerminal())
	assert.Equal(t, "session_questions", models.SessionQuestion{}.TableName())
	assert.Len(t, models.All(), 18)

	var j models.JSON
	require.NoError(t, j.Scan(nil))
	assert.Nil(t, j)
	require.NoError(t, j.Scan(`{"a":1}`))
	assert.JSONEq(t, `{"a":1}`, string(j))
	assert.Error(t, j.Scan(42))
	out, err := json.Marshal(struct {
		A models.JSON `json:"a"`
		B models.JSON `json:"b"`
	}{A: models.JSON(`{"x":true}`)})
	require.NoError(t, err)
	assert.JSONEq(t, `{"a":{"x":true},"b":null}`, string(out))
	_, err = models.JSON(`{bozuk`).Value()
	assert.Error(t, err)
	v, err := models.JSON(nil).Value()
	require.NoError(t, err)
	assert.Nil(t, v)
}

// Migrate boş şemada ve ikinci kez (idempotent) çalışır; IsolatedTestDB Migrate'i zaten çağırır.
func TestMigrateOnFreshSchema(t *testing.T) {
	db, err := repository.OpenIsolatedTestDB("test_models")
	require.NoError(t, err)
	require.NoError(t, models.Migrate(db))
	sqlDB, err := db.DB()
	require.NoError(t, err)
	require.NoError(t, sqlDB.Close())
}
