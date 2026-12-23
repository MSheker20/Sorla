package services

import (
	"fmt"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services/scoring"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestFixedRule(t *testing.T) {
	a, b, c, w := uuid.New(), uuid.New(), uuid.New(), uuid.New()
	correct, wrong := uuid.New(), uuid.New()
	in := scoring.Input{QuestionPoints: 10, CorrectOptionIDs: []uuid.UUID{correct}, Teams: []uuid.UUID{a, b, c},
		Answers: []scoring.AnswerView{{TeamID: a, OptionID: &correct, Source: "player"}, {TeamID: b, OptionID: &wrong},
			{TeamID: w, OptionID: &correct}, {TeamID: c, OptionID: &correct, Source: "host"}}}
	d, err := scoring.Fixed{}.Score(in)
	require.NoError(t, err)
	require.Equal(t, []scoring.Delta{{TeamID: a, Points: 10}, {TeamID: c, Points: 10}}, d, "çekilen grup (w) puan almaz; yanlış 0")
	require.Equal(t, "fixed@1", scoring.Fixed{}.ID())
	reg := scoring.DefaultRegistry()
	r, ok := reg.Get("fixed")
	require.True(t, ok)
	require.Equal(t, "fixed@1", r.ID())
	require.Equal(t, []string{"fixed"}, reg.Keys())
}

// revealWith: 0 ve 1. gruplar doğru (şık 0), 2. grup yanlış (şık 1), varsa diğerleri cevapsız.
func revealWith(t *testing.T, e *env, choices map[int]int) *models.SessionQuestion {
	t.Helper()
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	for team, opt := range choices {
		_, err := e.answer(team, opt)
		require.NoError(t, err)
	}
	e.must(ActionReveal)
	return e.currentSQ()
}

func TestRevealWritesScoreEventsImmutably(t *testing.T) {
	e := newEnv(t, envOpts{teams: 4})
	e.open(0)
	sq := revealWith(t, e, map[int]int{0: 0, 1: 0, 2: 1})
	require.Equal(t, models.SQRevealed, sq.Status)
	require.EqualValues(t, 1, sq.ScoringGeneration)
	require.NotNil(t, sq.RevealedAt)

	var events []models.ScoreEvent
	require.NoError(t, e.db.Where("sq_id = ?", sq.ID).Order("seq").Find(&events).Error)
	require.Len(t, events, 2)
	var keys []string
	for _, ev := range events {
		require.Equal(t, models.ScoreKindAnswer, ev.Kind)
		require.Equal(t, 10, ev.Delta)
		require.Equal(t, "fixed@1", *ev.RuleID)
		require.Equal(t, models.ActorSystem, ev.ActorType)
		keys = append(keys, ev.IdempotencyKey)
	}
	require.ElementsMatch(t, []string{
		fmt.Sprintf("answer:%s:%s:g1", sq.ID, e.teams[0].ID),
		fmt.Sprintf("answer:%s:%s:g1", sq.ID, e.teams[1].ID),
	}, keys)
	// Reveal transaction'ı close'u ayrı geçiş olarak yazdı.
	var actions []string
	require.NoError(t, e.db.Model(&models.SessionTransition{}).Where("session_id = ?", e.sid).Order("version_after").Pluck("action", &actions).Error)
	require.Equal(t, []string{"create_session", ActionShowQuestion, ActionStartTimer, ActionClose, ActionReveal}, actions)

	// Değişmezlik: UPDATE ve DELETE veritabanında reddedilir.
	require.ErrorContains(t, e.db.Exec(`UPDATE score_events SET delta = 1 WHERE id = ?`, events[0].ID).Error, "append-only")
	require.ErrorContains(t, e.db.Exec(`DELETE FROM score_events WHERE id = ?`, events[0].ID).Error, "append-only")

	res, err := e.g.Results(e.ctx, e.sid)
	require.NoError(t, err)
	require.Equal(t, 10, res.Ranking[0].Total)
	require.Equal(t, 1, res.Ranking[0].Rank)
	require.Equal(t, 1, res.Ranking[1].Rank)
	require.Equal(t, 3, res.Ranking[2].Rank)
	require.Equal(t, 0, res.Ranking[3].Total)
}

func TestManualAndReverseIdempotent(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	sq := revealWith(t, e, map[int]int{0: 0})
	actor := HostActor(e.host)

	mreq := ManualAdjustRequest{SessionID: e.sid, TeamID: e.teams[1].ID, Delta: 5, Reason: "bonus", RequestID: uuid.New(), Actor: actor}
	m1, err := e.g.ManualAdjust(e.ctx, mreq)
	require.NoError(t, err)
	m2, err := e.g.ManualAdjust(e.ctx, mreq)
	require.NoError(t, err)
	require.True(t, m2.Replayed)
	require.Equal(t, m1.Event.ID, m2.Event.ID)
	for _, bad := range []int{0, 10001, -10001} {
		_, err = e.g.ManualAdjust(e.ctx, ManualAdjustRequest{SessionID: e.sid, TeamID: e.teams[1].ID, Delta: bad, Reason: "x", RequestID: uuid.New(), Actor: actor})
		require.ErrorIs(t, err, ErrValidation)
	}

	var ans models.ScoreEvent
	require.NoError(t, e.db.Where("sq_id = ? AND kind = 'answer'", sq.ID).Take(&ans).Error)
	rreq := ReverseRequest{SessionID: e.sid, EventID: ans.ID, Reason: "hata", RequestID: uuid.New(), Actor: actor}
	r1, err := e.g.Reverse(e.ctx, rreq)
	require.NoError(t, err)
	require.Equal(t, -10, r1.Event.Delta)
	require.Equal(t, ans.ID, *r1.Event.ReversesEventID)
	require.Equal(t, "reversal:"+ans.ID.String(), r1.Event.IdempotencyKey)

	r2, err := e.g.Reverse(e.ctx, rreq) // aynı request_id
	require.NoError(t, err)
	require.True(t, r2.Replayed)
	require.Equal(t, r1.Event.ID, r2.Event.ID)

	other := rreq // aynı request_id başka olayla: o olayın kaydı dönmez
	other.EventID = m1.Event.ID
	_, err = e.g.Reverse(e.ctx, other)
	require.ErrorIs(t, err, ErrRequestIDReused)

	rreq.RequestID = uuid.New() // başka istek
	_, err = e.g.Reverse(e.ctx, rreq)
	require.ErrorIs(t, err, ErrAlreadyReversed)

	_, err = e.g.Reverse(e.ctx, ReverseRequest{SessionID: e.sid, EventID: r1.Event.ID, Reason: "x", RequestID: uuid.New(), Actor: actor})
	require.ErrorIs(t, err, ErrCannotReverseReversal)

	require.EqualValues(t, 1, e.countEvents("reverses_event_id = ?", ans.ID))
	res, err := e.g.Results(e.ctx, e.sid)
	require.NoError(t, err)
	totals := map[uuid.UUID]int{}
	for _, r := range res.Ranking {
		totals[r.TeamID] = r.Total
	}
	require.Equal(t, 0, totals[e.teams[0].ID])
	require.Equal(t, 5, totals[e.teams[1].ID])

	// Etap kesinleşince puan olayı eklenemez.
	e.must(ActionEndStage)
	e.must(ActionFinalize)
	_, err = e.g.ManualAdjust(e.ctx, ManualAdjustRequest{SessionID: e.sid, TeamID: e.teams[1].ID, Delta: 5, Reason: "geç", RequestID: uuid.New(), Actor: actor})
	require.ErrorIs(t, err, ErrStageFinalized)
	_, err = e.g.Reverse(e.ctx, ReverseRequest{SessionID: e.sid, EventID: m1.Event.ID, Reason: "geç", RequestID: uuid.New(), Actor: actor})
	require.ErrorIs(t, err, ErrStageFinalized)
}

func TestRekeyAndVoid(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	sq := revealWith(t, e, map[int]int{0: 0, 1: 1})
	newCorrect := e.opts[sq.GameQuestionID][1].ID

	e.must(ActionShowScoreboard)
	e.must(ActionRekey, func(r *ActionRequest) {
		r.SQID = &sq.ID
		r.CorrectOptionID = &newCorrect
		r.Reason = "anahtar yanlış"
	})
	sq2, err := testStore.Repo(e.ctx).FindSQ(sq.ID)
	require.NoError(t, err)
	require.Equal(t, &newCorrect, sq2.CorrectOptionID)
	require.EqualValues(t, 2, sq2.ScoringGeneration)
	opt, err := testStore.Repo(e.ctx).FindGameOption(newCorrect)
	require.NoError(t, err)
	require.True(t, opt.IsCorrect, "içerikteki doğru şık da güncellenir")

	res, err := e.g.Results(e.ctx, e.sid)
	require.NoError(t, err)
	totals := map[uuid.UUID]int{}
	for _, r := range res.Ranking {
		totals[r.TeamID] = r.Total
	}
	require.Equal(t, 0, totals[e.teams[0].ID])
	require.Equal(t, 10, totals[e.teams[1].ID])
	require.EqualValues(t, 1, e.countEvents("idempotency_key = ?", fmt.Sprintf("answer:%s:%s:g2", sq.ID, e.teams[1].ID)))

	// Aynı şıkka rekey ve başka sorunun şıkkı reddedilir.
	_, err = e.act(ActionRekey, func(r *ActionRequest) { r.SQID = &sq.ID; r.CorrectOptionID = &newCorrect })
	require.ErrorIs(t, err, ErrValidation)
	other := e.opts[e.qs[0][1].ID][0].ID
	_, err = e.act(ActionRekey, func(r *ActionRequest) { r.SQID = &sq.ID; r.CorrectOptionID = &other })
	require.ErrorIs(t, err, ErrOptionNotInQuestion)

	e.must(ActionVoidQuestion, func(r *ActionRequest) { r.SQID = &sq.ID; r.Reason = "iptal" })
	res, err = e.g.Results(e.ctx, e.sid)
	require.NoError(t, err)
	for _, r := range res.Ranking {
		require.Zero(t, r.Total)
		require.Zero(t, r.Correct, "voided soru doğru sayısına girmez")
	}
	_, err = e.act(ActionVoidQuestion, func(r *ActionRequest) { r.SQID = &sq.ID })
	require.ErrorIs(t, err, ErrValidation, "voided soru yeniden iptal edilemez")
}

func TestRankPure(t *testing.T) {
	ids := make([]uuid.UUID, 5)
	for i := range ids {
		ids[i] = uuid.New()
	}
	in := []RankInput{
		{TeamID: ids[0], Position: 0, Total: 20, Correct: 2},
		{TeamID: ids[1], Position: 1, Total: 30, Correct: 3},
		{TeamID: ids[2], Position: 2, Total: 20, Correct: 2},
		{TeamID: ids[3], Position: 3, Total: 20, Correct: 1}, // doğru sayısı eşitliği bozar
		{TeamID: ids[4], Position: 4, Total: 5, Correct: 0},
	}
	res := Rank(in, nil)
	var ranks []int
	for _, r := range res.Ranking {
		ranks = append(ranks, r.Rank)
	}
	require.Equal(t, []int{1, 2, 2, 4, 5}, ranks)
	require.Nil(t, res.Tie)

	k := func(n int16) *int16 { return &n }
	require.Nil(t, Rank(in, k(1)).Tie)
	tie := Rank(in, k(2)).Tie // 2. ve 3. eşit (sıra 2), K=2 → 1 slot
	require.NotNil(t, tie)
	require.Equal(t, 2, tie.Rank)
	require.Equal(t, 1, tie.Slots)
	require.ElementsMatch(t, []uuid.UUID{ids[0], ids[2]}, tie.TeamIDs)
	require.Nil(t, Rank(in, k(3)).Tie, "eşitlik kesme noktasında değil")
	require.Nil(t, Rank(in, k(5)).Tie, "herkes ilerler")
	require.Nil(t, Rank(in, k(9)).Tie)
}

func TestFinalizeTieAndCarryIn(t *testing.T) {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two, carry: true})
	e.open(0)
	revealWith(t, e, map[int]int{0: 0, 1: 0, 2: 0, 3: 1}) // 0,1,2 → 10 puan, eşit
	e.must(ActionShowScoreboard)
	res := e.must(ActionEndStage)
	require.NotNil(t, res.Results.Tie)
	require.Equal(t, 1, res.Results.Tie.Rank)
	require.Equal(t, 2, res.Results.Tie.Slots)
	require.Len(t, res.Results.Tie.TeamIDs, 3)

	_, err := e.act(ActionFinalize)
	require.ErrorIs(t, err, ErrTieUnresolved)
	_, err = e.act(ActionFinalize, func(r *ActionRequest) { r.TieResolution = []uuid.UUID{e.teams[0].ID} })
	require.ErrorIs(t, err, ErrValidation, "slot sayısı tutmalı")
	_, err = e.act(ActionFinalize, func(r *ActionRequest) { r.TieResolution = []uuid.UUID{e.teams[0].ID, e.teams[3].ID} })
	require.ErrorIs(t, err, ErrValidation, "yalnızca eşit gruplardan seçilir")

	// Eşitlik sorusu yolu: reopen_stage tie'ı temizler; burada elle karar verilir.
	e.must(ActionReopenStage)
	e.must(ActionEndStage)
	// Manuel düzeltmeyle 2. gruba ek puan: taşınan toplam 10+3.
	_, err = e.g.ManualAdjust(e.ctx, ManualAdjustRequest{SessionID: e.sid, TeamID: e.teams[2].ID, Delta: -3, Reason: "ceza",
		RequestID: uuid.New(), Actor: HostActor(e.host)})
	require.NoError(t, err)
	// Artık 0 ve 1 (10 puan) önde; 2 (7) ve 3 (0) geride → eşitlik yok.
	fin := e.must(ActionFinalize)
	require.Nil(t, fin.Results.Tie)
	require.Equal(t, models.StatusFinished, fin.Session.Status)

	var sts []models.StageTeam
	require.NoError(t, e.db.Where("stage_id = ?", e.stages[0].ID).Order("position").Find(&sts).Error)
	require.Equal(t, models.StageTeamAdvanced, sts[0].Status)
	require.Equal(t, models.StageTeamAdvanced, sts[1].Status)
	require.Equal(t, models.StageTeamEliminated, sts[2].Status)
	require.Equal(t, models.StageTeamEliminated, sts[3].Status)
	require.EqualValues(t, 1, *sts[0].FinalRank)
	require.EqualValues(t, 1, *sts[1].FinalRank)
	require.EqualValues(t, 3, *sts[2].FinalRank)
	st, err := testStore.Repo(e.ctx).FindStage(e.stages[0].ID)
	require.NoError(t, err)
	require.Equal(t, models.StageCompleted, st.Status)

	var next []models.StageTeam
	require.NoError(t, e.db.Where("stage_id = ?", e.stages[1].ID).Order("position").Find(&next).Error)
	require.Len(t, next, 2)
	require.Equal(t, models.EntryAdvanced, next[0].Entry)

	// Etap 2 açılınca carry_in yazılır; iptal + yeniden açılışta tekrar yazılmaz (E32).
	e.open(1)
	require.EqualValues(t, 2, e.countEvents("stage_id = ? AND kind = 'carry_in'", e.stages[1].ID))
	e.must(ActionAbort)
	e.open(1)
	require.EqualValues(t, 2, e.countEvents("stage_id = ? AND kind = 'carry_in'", e.stages[1].ID))
	r2, err := e.g.Results(e.ctx, e.sid)
	require.NoError(t, err)
	for _, row := range r2.Ranking {
		require.Equal(t, 10, row.Total, "taşınan puan yeni oturumun sıralamasında")
	}
	// carry_in olayı yeni oturumda geri alınabilir.
	var carry models.ScoreEvent
	require.NoError(t, e.db.Where("stage_id = ? AND kind = 'carry_in'", e.stages[1].ID).Order("seq").Take(&carry).Error)
	_, err = e.g.Reverse(e.ctx, ReverseRequest{SessionID: e.sid, EventID: carry.ID, Reason: "sıfırla", RequestID: uuid.New(), Actor: HostActor(e.host)})
	require.NoError(t, err)
	r2, err = e.g.Results(e.ctx, e.sid)
	require.NoError(t, err)
	require.Equal(t, 0, r2.Ranking[len(r2.Ranking)-1].Total)
}

func TestFinalizeWithTieResolution(t *testing.T) {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two})
	e.open(0)
	revealWith(t, e, map[int]int{0: 0, 1: 0, 2: 0})
	e.must(ActionEndStage)
	pick := []uuid.UUID{e.teams[2].ID, e.teams[0].ID}
	fin := e.must(ActionFinalize, func(r *ActionRequest) { r.TieResolution = pick })
	require.NotNil(t, fin.Results.Tie)
	require.NotEmpty(t, fin.Session.TieResolution)
	var sts []models.StageTeam
	require.NoError(t, e.db.Where("stage_id = ?", e.stages[0].ID).Order("position").Find(&sts).Error)
	require.Equal(t, models.StageTeamAdvanced, sts[0].Status)
	require.Equal(t, models.StageTeamEliminated, sts[1].Status)
	require.Equal(t, models.StageTeamAdvanced, sts[2].Status)
	require.EqualValues(t, 1, *sts[1].FinalRank, "eşit gruplar aynı sırayı korur")
	comp, err := testStore.Repo(e.ctx).FindGame(e.game.ID)
	require.NoError(t, err)
	require.Equal(t, models.GameOpen, comp.Status, "son etap değil")
}

func TestLastStageFinalizeFinishesCompetition(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	revealWith(t, e, map[int]int{0: 0})
	e.must(ActionEndStage)
	e.must(ActionFinalize)
	comp, err := testStore.Repo(e.ctx).FindGame(e.game.ID)
	require.NoError(t, err)
	require.Equal(t, models.GameFinished, comp.Status)
	require.NotNil(t, e.session().EndedAt)
}
