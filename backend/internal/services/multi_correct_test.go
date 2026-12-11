package services

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// TestMultipleCorrectOptions: iki doğru şıklı soruda her iki doğruyu seçen grup puan alır; play kendi
// cevabının doğruluğunu, display tüm doğru şıkları reveal'dan sonra görür; rekey kümeyi tek şıkka indirir.
func TestMultipleCorrectOptions(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	q := e.qs[0][0]
	require.NoError(t, e.db.Exec(`UPDATE game_options SET is_correct = true WHERE id = ?`, e.opts[q.ID][1].ID).Error)

	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	dv, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.Nil(t, dv.Question.Reveal, "reveal öncesi doğru küme yok")
	for team, opt := range map[int]int{0: 0, 1: 1, 2: 2} {
		_, err := e.answer(team, opt)
		require.NoError(t, err)
	}
	e.must(ActionReveal)

	totals := func() map[uuid.UUID]int {
		res, err := e.g.Results(e.ctx, e.sid)
		require.NoError(t, err)
		out := map[uuid.UUID]int{}
		for _, r := range res.Ranking {
			out[r.TeamID] = r.Total
		}
		return out
	}
	tot := totals()
	require.Equal(t, 10, tot[e.teams[0].ID])
	require.Equal(t, 10, tot[e.teams[1].ID])
	require.Equal(t, 0, tot[e.teams[2].ID])

	dv, _ = publicJSON(t, e, AudienceDisplay, 0)
	require.ElementsMatch(t, []uuid.UUID{e.opts[q.ID][0].ID, e.opts[q.ID][1].ID}, dv.Question.Reveal.CorrectOptionIDs)
	pv, _ := publicJSON(t, e, AudiencePlay, 1)
	require.True(t, *pv.OwnAnswer.Correct)

	sq := e.currentSQ()
	only := e.opts[q.ID][1].ID
	e.must(ActionRekey, func(r *ActionRequest) { r.SQID = &sq.ID; r.CorrectOptionID = &only; r.Reason = "tek doğru" })
	tot = totals()
	require.Equal(t, 0, tot[e.teams[0].ID])
	require.Equal(t, 10, tot[e.teams[1].ID])
	_, err := e.act(ActionRekey, func(r *ActionRequest) { r.SQID = &sq.ID; r.CorrectOptionID = &only; r.Reason = "x" })
	require.ErrorIs(t, err, ErrValidation)
}
