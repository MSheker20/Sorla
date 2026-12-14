package services

import (
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Eşitlik turu (PC §4.3 start_tiebreak, §4.7, §6.6, E51–E54).

// tieEnv: grup0 20, grup1 10, grup2 10, grup3 0 → 2. sıra eşit (grup1, grup2), 1 slot; stage_results'ta.
func tieEnv(t *testing.T, pool int) *env {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two, questions: 4, pool: pool})
	e.open(0)
	playQ(t, e, map[int]int{0: 0, 1: 0, 2: 1, 3: 1})
	playQ(t, e, map[int]int{0: 0, 1: 1, 2: 0, 3: 1})
	res := e.must(ActionEndStage)
	require.NotNil(t, res.Results.Tie)
	return e
}

func TestTiebreakRoundResolvesTie(t *testing.T) {
	e := tieEnv(t, 2)
	e.must(ActionStartTiebreak)
	sq := e.currentSQ()
	assert.Equal(t, e.pool[0].ID, sq.GameQuestionID, "havuzun ilk sorusu")
	assert.ElementsMatch(t, []string{e.teams[1].ID.String(), e.teams[2].ID.String()}, []string(sq.TiebreakTeamIDs))
	assert.EqualValues(t, 3, sq.Ordinal)

	// Turda eşit kümede olmayan grup cevap veremez; play görünümü bunu bilir.
	e.must(ActionStartTimer)
	_, err := e.answer(0, 0)
	require.ErrorIs(t, err, ErrNotInTiebreak)
	_, err = e.g.SubmitHostAnswer(e.ctx, HostAnswerRequest{SessionID: e.sid, TeamID: e.teams[3].ID, SQID: sq.ID,
		OptionID: e.opts[sq.GameQuestionID][0].ID, RequestID: uuid.New(), HostSessionID: e.host})
	require.ErrorIs(t, err, ErrNotInTiebreak)
	for team, may := range map[int]bool{0: false, 1: true} {
		v, err := e.g.PublicState(e.ctx, PublicViewRequest{SessionID: e.sid, Audience: AudiencePlay, TeamID: e.teams[team].ID})
		require.NoError(t, err)
		require.NotNil(t, v.Tie)
		assert.ElementsMatch(t, []uuid.UUID{e.teams[1].ID, e.teams[2].ID}, v.Tie.TeamIDs)
		assert.Equal(t, 1, v.Tie.Round)
		assert.Equal(t, may, v.PlayerMayAnswer)
	}
	_, err = e.answer(1, 0)
	require.NoError(t, err)
	_, err = e.answer(2, 1)
	require.NoError(t, err)
	e.must(ActionReveal)

	// Tur içinde başka soru, slayt ya da skor tablosu açılmaz.
	for _, a := range []string{ActionShowQuestion, ActionShowSlide, ActionShowScoreboard} {
		_, err := e.act(a)
		require.ErrorIs(t, err, ErrInvalidTransition, a)
	}

	res := e.must(ActionEndStage)
	require.Nil(t, res.Results.Tie, "eşitlik turu çözdü")
	byTeam := map[uuid.UUID]RankRow{}
	for _, r := range res.Results.Ranking {
		byTeam[r.TeamID] = r
	}
	assert.Equal(t, 10, byTeam[e.teams[1].ID].Total, "eşitlik puanı toplama girmez")
	assert.Equal(t, 1, byTeam[e.teams[1].ID].Correct, "eşitlik sorusu doğru sayısına girmez")
	assert.Equal(t, 10, byTeam[e.teams[1].ID].Tiebreak)
	assert.Equal(t, 2, byTeam[e.teams[1].ID].Rank)
	assert.Equal(t, 3, byTeam[e.teams[2].ID].Rank)

	_, err = e.act(ActionReopenStage)
	require.ErrorIs(t, err, ErrTiebreakStarted)
	_, err = e.act(ActionStartTiebreak)
	require.ErrorIs(t, err, ErrNoTie)

	e.must(ActionFinalize)
	assert.Equal(t, models.StageTeamAdvanced, stageTeamOf(t, e, 0, 1).Status)
	assert.Equal(t, models.StageTeamEliminated, stageTeamOf(t, e, 0, 2).Status)
}

func TestTiebreakSkipAndPoolExhaustion(t *testing.T) {
	e := tieEnv(t, 2)
	e.must(ActionStartTiebreak)
	res := e.must(ActionSkip)
	assert.Equal(t, models.StatusStageResults, res.Session.Status, "eşitlik sorusu atlanınca sonuçlara dönülür")
	require.NotNil(t, res.Results.Tie)

	hv, err := e.g.HostState(e.ctx, e.sid)
	require.NoError(t, err)
	require.NotNil(t, hv.Tiebreak)
	assert.Equal(t, 1, hv.Tiebreak.QuestionsLeft, "atlanan soru kullanılmış sayılır")
	require.NotNil(t, hv.NextQuestion)
	assert.Equal(t, e.pool[1].ID, hv.NextQuestion.GameQuestionID, "host sıradaki havuz sorusunu önizler")

	// İkinci tur: iki grup da doğru → eşitlik sürer.
	e.must(ActionStartTiebreak)
	assert.Equal(t, e.pool[1].ID, e.currentSQ().GameQuestionID)
	e.must(ActionStartTimer)
	for _, team := range []int{1, 2} {
		_, err := e.answer(team, 0)
		require.NoError(t, err)
	}
	e.must(ActionReveal)
	res = e.must(ActionEndStage)
	require.NotNil(t, res.Results.Tie, "E53: eşitlik sürer")
	_, err = e.act(ActionStartTiebreak)
	require.ErrorIs(t, err, ErrNoTiebreakQuestions, "E51: havuz bitti")
	e.must(ActionFinalize, func(r *ActionRequest) { r.TieResolution = []uuid.UUID{e.teams[2].ID} })
	assert.Equal(t, models.StageTeamAdvanced, stageTeamOf(t, e, 0, 2).Status)
}

func TestStartTiebreakPreconditions(t *testing.T) {
	e := tieEnv(t, 0)
	_, err := e.act(ActionStartTiebreak)
	require.ErrorIs(t, err, ErrNoTiebreakQuestions, "havuzsuz oyun")
	hv, err := e.g.HostState(e.ctx, e.sid)
	require.NoError(t, err)
	assert.Nil(t, hv.Tiebreak)
}
