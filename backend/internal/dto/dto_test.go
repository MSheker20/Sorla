package dto

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Servis hatalı biçimde Reveal doldursa bile oturum revealed değilse DTO doğru cevabı taşımaz.
func TestRevealGateIsDoubleChecked(t *testing.T) {
	correct, team := uuid.New(), uuid.New()
	view := func(status string) *services.PublicView {
		return &services.PublicView{ServerNow: time.Now(), Status: status, ContentLocale: "tr",
			Standings: []services.Standing{{TeamID: team, Rank: 1}},
			OwnAnswer: &services.OwnAnswer{OptionID: &correct, Correct: ptr(true)},
			Question: &services.PublicQuestion{SQID: uuid.New(), Text: services.ResolvedText{Text: "s", Locale: "tr"},
				Options: []services.PublicOption{{ID: correct, Text: services.ResolvedText{Text: "a", Locale: "tr"}}},
				Reveal:  &services.PublicReveal{CorrectOptionID: &correct, Explanation: &services.ResolvedText{Text: "gizli", Locale: "tr"}}}}
	}
	dir := &services.Directory{DefaultLocale: "tr", Teams: []services.TeamInfo{{ID: team, Number: 1, Name: models.LocalizedText{"tr": "G"}}}}
	self := dir.Teams[0]
	for _, status := range []string{models.StatusQuestionShown, models.StatusAnswering, models.StatusLocked, models.StatusScoreboard} {
		play, err := json.Marshal(NewPlayState(PlayInput{View: view(status), Dir: dir, Self: self, TeamID: team}))
		require.NoError(t, err)
		disp, err := json.Marshal(NewDisplayState(DisplayInput{View: view(status), Dir: dir}))
		require.NoError(t, err)
		for _, body := range [][]byte{play, disp} {
			assert.NotContains(t, string(body), "correct_option_id", status)
			assert.NotContains(t, string(body), "explanation", status)
			assert.NotContains(t, string(body), "gizli", status)
			assert.NotContains(t, string(body), `"correct"`, status)
		}
	}
	play, err := json.Marshal(NewPlayState(PlayInput{View: view(models.StatusRevealed), Dir: dir, Self: self, TeamID: team}))
	require.NoError(t, err)
	assert.Contains(t, string(play), "correct_option_id")
	assert.Contains(t, string(play), `"correct":true`)
}

func ptr[T any](v T) *T { return &v }
