package services

import (
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/MSheker20/Sorla/backend/internal/models"
)

func view(v string) func(*ActionRequest) { return func(r *ActionRequest) { r.View = v } }

// TestFinalView: host bulguları sırayla gösterir; display yalnız seçileni, play yalnız kendi grubunu
// alır; oyunda olmayan bulgu reddedilir.
func TestFinalView(t *testing.T) {
	e := summaryEnv(t, envOpts{questions: 3})
	e.open(0)
	playTimed(t, e, [2]int{0, 0}, [2]int{1, 0}, [2]int{2, 0})
	playTimed(t, e, [2]int{0, 0}, [2]int{1, 2}, [2]int{2, 2}) // en zor: yalnız grup 0; C yanılttı
	playTimed(t, e, [2]int{0, 0}, [2]int{1, 0})
	sum := e.finish()
	require.Equal(t, []string{"hardest", "fastest", "streak"}, sum.Views())

	dv, dj := publicJSON(t, e, AudienceDisplay, 0)
	require.Equal(t, models.FinalPodium, dv.FinalView)
	require.Nil(t, dv.Finding, "podyumda bulgu yollanmaz")
	require.NotContains(t, dj, "own_summary")

	before := e.session()
	res := e.must(ActionSetFinalView, view("hardest"))
	require.Equal(t, before.Version+1, res.Session.Version)
	require.Equal(t, models.StatusFinished, res.Session.Status)
	dv, _ = publicJSON(t, e, AudienceDisplay, 0)
	q := dv.Finding.Question
	require.Equal(t, 1, q.Correct)
	require.Equal(t, 3, q.Teams)
	require.Equal(t, &WrongPick{Option: "C", Count: 2}, q.TopWrong)
	counts := []int{}
	for _, o := range q.Options {
		counts = append(counts, o.Count)
		require.Equal(t, o.Position == 0, o.Correct)
	}
	require.Equal(t, []int{1, 0, 2}, counts[:3])

	pv, pj := publicJSON(t, e, AudiencePlay, 0)
	require.True(t, pv.OwnSummary.KnewHardest)
	require.Equal(t, 1, pv.OwnSummary.HardestCorrect)
	require.Equal(t, 2, pv.OwnSummary.HardestOrdinal)
	require.Nil(t, pv.Finding)
	require.False(t, strings.Contains(pj, `"finding"`) || strings.Contains(pj, `"final_view"`), "play ekrandaki bulguyu almaz")

	// Aynı istek ikinci kez uygulanmaz; eski sürüm çakışmadır.
	req := e.request(ActionSetFinalView, view("streak"))
	_, err := e.g.Act(e.ctx, req)
	require.NoError(t, err)
	again, err := e.g.Act(e.ctx, req)
	require.NoError(t, err)
	require.True(t, again.Replayed)
	req.RequestID = uuid.New()
	_, err = e.g.Act(e.ctx, req)
	require.ErrorIs(t, err, ErrVersionConflict)
	dv, _ = publicJSON(t, e, AudienceDisplay, 0)
	require.Equal(t, 3, dv.Finding.Length)
	require.Len(t, dv.Finding.Teams, 1)
	require.Equal(t, e.teams[0].ID, dv.Finding.Teams[0].ID)

	_, err = e.act(ActionSetFinalView, view("easiest"))
	require.ErrorIs(t, err, ErrValidation)
}

// TestFinalViewMissingFinding: herkes her soruyu bildiyse "en zor" yoktur ve seçilemez.
func TestFinalViewMissingFinding(t *testing.T) {
	e := summaryEnv(t, envOpts{questions: 1})
	e.open(0)
	playTimed(t, e, [2]int{0, 0}, [2]int{1, 0}, [2]int{2, 0})
	sum := e.finish()
	require.Equal(t, []string{"fastest"}, sum.Views())
	pv, _ := publicJSON(t, e, AudiencePlay, 0)
	require.False(t, pv.OwnSummary.KnewHardest)
	_, err := e.act(ActionSetFinalView, view("hardest"))
	require.ErrorIs(t, err, ErrValidation)
}

// TestFinalViewOnlyLastStage: ara etap bitince özet de görünüm seçimi de yoktur.
func TestFinalViewOnlyLastStage(t *testing.T) {
	e := summaryEnv(t, envOpts{})
	require.NoError(t, e.db.Create(&models.GameStage{GameID: e.game.ID, Position: 1, Title: models.LocalizedText{"en": "Final"}, Status: models.StagePending}).Error)
	e.open(0)
	playTimed(t, e, [2]int{0, 0}, [2]int{1, 1})
	e.must(ActionEndStage)
	e.must(ActionFinalize)
	_, err := e.act(ActionSetFinalView)
	require.ErrorIs(t, err, ErrInvalidTransition)
	dv, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.Empty(t, dv.FinalView)
	pv, _ := publicJSON(t, e, AudiencePlay, 0)
	require.Nil(t, pv.OwnSummary)
}
