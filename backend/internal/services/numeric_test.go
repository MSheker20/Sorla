package services

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// TestNumericEstimate: değer tahmininde doğru değer reveal'dan önce hiçbir görünümde yoktur; en yakın
// grup(lar) (eşitlikte hepsi) tam puan alır; şık gönderimi ve sayısız cevap reddedilir.
func TestNumericEstimate(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	q := e.qs[0][0]
	require.NoError(t, e.db.Exec(`DELETE FROM game_options WHERE game_question_id = ?`, q.ID).Error)
	require.NoError(t, e.db.Exec(`UPDATE game_questions SET type = 'numeric', correct_value = 42.5 WHERE id = ?`, q.ID).Error)

	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	sq := e.currentSQ()
	require.Nil(t, sq.CorrectOptionID)
	send := func(team int, v *float64, opt uuid.UUID) error {
		_, err := e.g.SubmitPlayerAnswer(e.ctx, PlayerAnswerRequest{SessionID: e.sid, TeamID: e.teams[team].ID, DeviceID: uuid.New(),
			SQID: sq.ID, OptionID: opt, Value: v, RequestID: uuid.New()})
		return err
	}
	f := func(x float64) *float64 { return &x }
	require.ErrorIs(t, send(0, nil, uuid.Nil), ErrValidation)
	require.ErrorIs(t, send(0, nil, uuid.New()), ErrOptionNotInQuestion)
	require.NoError(t, send(0, f(40), uuid.Nil))
	require.NoError(t, send(1, f(45), uuid.Nil)) // 40 ile eşit uzaklıkta
	require.NoError(t, send(2, f(100), uuid.Nil))

	for _, aud := range []Audience{AudienceDisplay, AudiencePlay} {
		_, js := publicJSON(t, e, aud, 0)
		require.NotContains(t, js, "42.5", "reveal öncesi doğru değer yok")
		require.NotContains(t, js, "correct_value")
	}
	e.must(ActionReveal)

	res, err := e.g.Results(e.ctx, e.sid)
	require.NoError(t, err)
	tot := map[uuid.UUID]int{}
	for _, r := range res.Ranking {
		tot[r.TeamID] = r.Total
	}
	require.Equal(t, 10, tot[e.teams[0].ID])
	require.Equal(t, 10, tot[e.teams[1].ID])
	require.Equal(t, 0, tot[e.teams[2].ID])

	dv, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.Equal(t, 42.5, *dv.Question.Reveal.CorrectValue)
	require.Equal(t, 100.0, dv.TeamValues[e.teams[2].ID])
	pv, _ := publicJSON(t, e, AudiencePlay, 2)
	require.False(t, *pv.OwnAnswer.Correct)
	require.Equal(t, 100.0, *pv.OwnAnswer.Value)
}
