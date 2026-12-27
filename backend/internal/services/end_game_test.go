package services

import (
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func andFinalize(r *ActionRequest) { r.Finalize = true }

// TestEndStageAndFinalize: tek adımda bitirme oyunu kesinleştirir, iki geçişi de yazar ve tekrarlanan
// istek ile eski sürümden gelen ikinci host hiçbir şeyi değiştirmez.
func TestEndStageAndFinalize(t *testing.T) {
	e := gfEnv(t, envOpts{questions: 1})
	e.open(0)
	gfPlay(t, e, 0)
	req := e.request(ActionEndStage, andFinalize)
	res, err := e.g.Act(e.ctx, req)
	require.NoError(t, err)
	require.True(t, res.Applied)
	require.Equal(t, models.StatusFinished, res.Session.Status)
	require.Equal(t, models.FinalCurtain, res.Session.FinalView, "tören perdeden başlar")
	require.Equal(t, req.FromVersion+2, res.Session.Version)

	var g models.Game
	require.NoError(t, e.db.First(&g, "id = ?", e.game.ID).Error)
	require.Equal(t, models.GameFinished, g.Status)

	again, err := e.g.Act(e.ctx, req)
	require.NoError(t, err)
	require.True(t, again.Replayed)
	other := req
	other.RequestID = uuid.New()
	late, err := e.g.Act(e.ctx, other)
	require.NoError(t, err)
	require.False(t, late.Applied)
	require.Equal(t, res.Session.Version, late.Session.Version)
}

// TestEndStageAndFinalizeStopsAtTie: birincilik eşitse karar host'a kalır.
func TestEndStageAndFinalizeStopsAtTie(t *testing.T) {
	e := newEnv(t, envOpts{questions: 1})
	e.open(0)
	gfPlay(t, e, 0, 1)
	res := e.must(ActionEndStage, andFinalize)
	require.Equal(t, models.StatusStageResults, res.Session.Status)
	require.NotNil(t, res.Results.Tie)
	require.Equal(t, 1, e.hostView().StageCount)
}
