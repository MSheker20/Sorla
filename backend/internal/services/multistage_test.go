package services

import (
	"sync"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// Faz 2 parça 2d: çok etaplı ilerleme senaryoları (PC §4.3 finalize/reopen_stage, §6.5, §6.6, E31, E41).

// playQ bir soruyu gösterip verilen gruplara (grup -> şık indeksi) cevap verdirerek revealed yapar.
func playQ(t *testing.T, e *env, choices map[int]int) {
	t.Helper()
	revealWith(t, e, choices)
}

func stageTeams(t *testing.T, e *env, stage int) []models.StageTeam {
	t.Helper()
	var sts []models.StageTeam
	require.NoError(t, e.db.Where("stage_id = ?", e.stages[stage].ID).Order("position").Find(&sts).Error)
	return sts
}

func stageTeamOf(t *testing.T, e *env, stage, team int) models.StageTeam {
	t.Helper()
	var st models.StageTeam
	require.NoError(t, e.db.Where("stage_id = ? AND team_id = ?", e.stages[stage].ID, e.teams[team].ID).Take(&st).Error)
	return st
}

func stageStatus(t *testing.T, e *env, stage int) string {
	t.Helper()
	st, err := testStore.Repo(e.ctx).FindStage(e.stages[stage].ID)
	require.NoError(t, err)
	return st.Status
}

func compStatus(t *testing.T, e *env) string {
	t.Helper()
	c, err := testStore.Repo(e.ctx).FindCompetition(e.comp.ID)
	require.NoError(t, err)
	return c.Status
}

func allEvents(t *testing.T, e *env) []models.ScoreEvent {
	t.Helper()
	var evs []models.ScoreEvent
	require.NoError(t, e.db.Where("stage_id IN ?", []uuid.UUID{e.stages[0].ID, e.stages[len(e.stages)-1].ID}).Order("seq").Find(&evs).Error)
	return evs
}

// 4 grup puan dağılımı 30/20/10/0: 3 soru; grup0 hepsi, grup1 ilk ikisi, grup2 ilk soru.
func playDistinct(t *testing.T, e *env) {
	t.Helper()
	playQ(t, e, map[int]int{0: 0, 1: 0, 2: 0, 3: 1})
	playQ(t, e, map[int]int{0: 0, 1: 0, 2: 1, 3: 1})
	playQ(t, e, map[int]int{0: 0, 1: 1, 2: 1, 3: 1})
}

func TestTwoStageAdvanceCarryOff(t *testing.T) {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two, carry: false})
	e.open(0)
	playDistinct(t, e)
	res := e.must(ActionEndStage)
	require.Nil(t, res.Results.Tie)
	fin := e.must(ActionFinalize)
	require.Equal(t, models.StatusFinished, fin.Session.Status)

	sts := stageTeams(t, e, 0)
	require.Len(t, sts, 4)
	wantStatus := []string{models.StageTeamAdvanced, models.StageTeamAdvanced, models.StageTeamEliminated, models.StageTeamEliminated}
	for i, st := range sts {
		require.Equal(t, wantStatus[i], st.Status, "grup %d", i)
		require.NotNil(t, st.FinalRank)
		require.EqualValues(t, i+1, *st.FinalRank)
	}
	require.Equal(t, models.StageCompleted, stageStatus(t, e, 0))
	require.Equal(t, models.CompetitionLive, compStatus(t, e))

	next := stageTeams(t, e, 1)
	require.Len(t, next, 2)
	require.Equal(t, e.teams[0].ID, next[0].TeamID)
	require.Equal(t, e.teams[1].ID, next[1].TeamID)
	for _, n := range next {
		require.Equal(t, models.EntryAdvanced, n.Entry)
		require.Equal(t, models.StageTeamActive, n.Status)
		require.Nil(t, n.FinalRank)
	}

	e.open(1)
	require.EqualValues(t, 0, e.countEvents("stage_id = ? AND kind = 'carry_in'", e.stages[1].ID), "carry_points kapalı")
	r, err := e.g.Results(e.ctx, e.sid)
	require.NoError(t, err)
	require.Len(t, r.Ranking, 2)
	for _, row := range r.Ranking {
		require.Equal(t, 0, row.Total)
	}
	// Etap 2'de yalnız grup 1 doğru: toplam 10 (taşıma yok).
	playQ(t, e, map[int]int{0: 1, 1: 0})
	r, err = e.g.Results(e.ctx, e.sid)
	require.NoError(t, err)
	require.Equal(t, e.teams[1].ID, r.Ranking[0].TeamID)
	require.Equal(t, 10, r.Ranking[0].Total)
	require.Equal(t, 0, r.Ranking[1].Total)
}

func TestTwoStageAdvanceCarryOn(t *testing.T) {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two, carry: true})
	e.open(0)
	playDistinct(t, e)
	e.must(ActionEndStage)
	e.must(ActionFinalize)

	// Etap 1 olayları: finalize sonrası kopyası; carry_in sonradan eklenir, eskiler değişmez.
	before := allEvents(t, e)
	require.NotEmpty(t, before)

	e.open(1)
	carry := []models.ScoreEvent{}
	require.NoError(t, e.db.Where("stage_id = ? AND kind = 'carry_in'", e.stages[1].ID).Order("seq").Find(&carry).Error)
	require.Len(t, carry, 2)
	got := map[uuid.UUID]int{}
	for _, c := range carry {
		got[c.TeamID] = c.Delta
		require.Equal(t, e.session().ID, c.SessionID)
		require.Equal(t, models.ActorSystem, c.ActorType)
		require.Equal(t, "carry:"+e.stages[1].ID.String()+":"+c.TeamID.String(), c.IdempotencyKey)
	}
	require.Equal(t, map[uuid.UUID]int{e.teams[0].ID: 30, e.teams[1].ID: 20}, got)

	// Değişmez log: önceki olaylar aynen kalır; yeni olaylar yalnızca eklenir (seq artar).
	after := allEvents(t, e)
	require.Len(t, after, len(before)+2)
	for i, ev := range before {
		require.Equal(t, ev, after[i], "olay satırı değişmemeli")
	}

	// Etap 2'de grup 1 bir soru kazanır: 20+10 = 30; grup 0 30 → eşit, doğru sayısı ayırır.
	playQ(t, e, map[int]int{0: 1, 1: 0})
	r, err := e.g.Results(e.ctx, e.sid)
	require.NoError(t, err)
	require.Len(t, r.Ranking, 2)
	for _, row := range r.Ranking {
		require.Equal(t, 30, row.Total)
	}
	require.Equal(t, e.teams[1].ID, r.Ranking[0].TeamID, "doğru sayısı 1 > 0")
	require.Equal(t, 1, r.Ranking[0].Rank)
	require.Equal(t, 2, r.Ranking[1].Rank)
}

func TestCarryZeroTotalWritesNoEvent(t *testing.T) {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 3, advance: &two, carry: true})
	e.open(0)
	// Herkes yanlış: toplam 0, herkes eşit; kesme (2/3) eşitlikte → karar ver.
	playQ(t, e, map[int]int{0: 1, 1: 1, 2: 1})
	e.must(ActionEndStage)
	e.must(ActionFinalize, func(r *ActionRequest) { r.TieResolution = []uuid.UUID{e.teams[0].ID, e.teams[2].ID} })
	e.open(1)
	require.EqualValues(t, 0, e.countEvents("stage_id = ? AND kind = 'carry_in'", e.stages[1].ID), "toplam 0 ise olay yazılmaz")
	sts := stageTeams(t, e, 1)
	require.Len(t, sts, 2)
}

func TestTieCutoffScenarios(t *testing.T) {
	two := int16(2)
	// Puanlar: grup0 20, grup1 10, grup2 10, grup3 0 → 2. sıra eşit, 1 slot.
	setup := func(t *testing.T) *env {
		e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two, questions: 4})
		e.open(0)
		playQ(t, e, map[int]int{0: 0, 1: 0, 2: 1, 3: 1})
		playQ(t, e, map[int]int{0: 0, 1: 1, 2: 0, 3: 1})
		return e
	}

	t.Run("çözümsüz 409 ve geçersiz seçimler", func(t *testing.T) {
		e := setup(t)
		res := e.must(ActionEndStage)
		require.NotNil(t, res.Results.Tie)
		require.Equal(t, 2, res.Results.Tie.Rank)
		require.Equal(t, 1, res.Results.Tie.Slots)
		require.ElementsMatch(t, []uuid.UUID{e.teams[1].ID, e.teams[2].ID}, res.Results.Tie.TeamIDs)

		ver := e.session().Version
		_, err := e.act(ActionFinalize)
		require.ErrorIs(t, err, ErrTieUnresolved)
		pick := func(ids ...uuid.UUID) func(*ActionRequest) {
			return func(r *ActionRequest) { r.TieResolution = ids }
		}
		_, err = e.act(ActionFinalize, func(r *ActionRequest) { r.TieResolution = []uuid.UUID{} })
		require.ErrorIs(t, err, ErrValidation, "boş seçim")
		_, err = e.act(ActionFinalize, pick(e.teams[1].ID, e.teams[2].ID))
		require.ErrorIs(t, err, ErrValidation, "fazla seçim")
		_, err = e.act(ActionFinalize, pick(e.teams[0].ID))
		require.ErrorIs(t, err, ErrValidation, "eşit gruptan değil")
		_, err = e.act(ActionFinalize, pick(e.teams[3].ID))
		require.ErrorIs(t, err, ErrValidation, "sıralamada aşağıda")
		_, err = e.act(ActionFinalize, pick(uuid.New()))
		require.ErrorIs(t, err, ErrValidation, "bilinmeyen grup")

		// Başarısız denemeler hiçbir şey yazmamalı.
		s := e.session()
		require.Equal(t, models.StatusStageResults, s.Status)
		require.Equal(t, ver, s.Version)
		require.Empty(t, s.TieResolution)
		require.Equal(t, models.StageLive, stageStatus(t, e, 0))
		for _, st := range stageTeams(t, e, 0) {
			require.Equal(t, models.StageTeamActive, st.Status)
			require.Nil(t, st.FinalRank)
		}
		require.Empty(t, stageTeams(t, e, 1))

		fin := e.must(ActionFinalize, pick(e.teams[2].ID))
		require.NotEmpty(t, fin.Session.TieResolution)
		require.Equal(t, models.StageTeamAdvanced, stageTeamOf(t, e, 0, 2).Status)
		require.Equal(t, models.StageTeamEliminated, stageTeamOf(t, e, 0, 1).Status)
		require.EqualValues(t, 2, *stageTeamOf(t, e, 0, 2).FinalRank)
		require.EqualValues(t, 2, *stageTeamOf(t, e, 0, 1).FinalRank)
		next := stageTeams(t, e, 1)
		require.Len(t, next, 2)
		require.Equal(t, e.teams[0].ID, next[0].TeamID)
		require.Equal(t, e.teams[2].ID, next[1].TeamID)
	})

	t.Run("eşitlik sorusu reopen_stage ile çözer", func(t *testing.T) {
		e := setup(t)
		e.must(ActionEndStage)
		_, err := e.act(ActionFinalize)
		require.ErrorIs(t, err, ErrTieUnresolved)
		e.must(ActionReopenStage)
		require.Equal(t, models.StatusScoreboard, e.session().Status)
		require.Empty(t, e.session().TieResolution)
		// Yedek soru: yalnız grup 1 doğru.
		playQ(t, e, map[int]int{0: 1, 1: 0, 2: 1, 3: 1})
		res := e.must(ActionEndStage)
		require.Nil(t, res.Results.Tie)
		require.Equal(t, e.teams[1].ID, res.Results.Ranking[1].TeamID)
		require.Equal(t, 3, res.Results.Ranking[2].Rank)
		e.must(ActionFinalize)
		require.Equal(t, models.StageTeamAdvanced, stageTeamOf(t, e, 0, 1).Status)
		require.Equal(t, models.StageTeamEliminated, stageTeamOf(t, e, 0, 2).Status)
		require.Empty(t, e.session().TieResolution, "eşitlik yok → karar kaydı yok")
	})

	t.Run("yedek soru da eşit bırakırsa eşitlik sürer", func(t *testing.T) {
		e := setup(t)
		e.must(ActionEndStage)
		e.must(ActionReopenStage)
		playQ(t, e, map[int]int{0: 0, 1: 0, 2: 0, 3: 1})
		res := e.must(ActionEndStage)
		require.NotNil(t, res.Results.Tie)
		_, err := e.act(ActionFinalize)
		require.ErrorIs(t, err, ErrTieUnresolved)
	})

	t.Run("E41 rekey sonrası eşitlik yeniden hesaplanır ve karar temizlenir", func(t *testing.T) {
		e := setup(t)
		res := e.must(ActionEndStage)
		require.NotNil(t, res.Results.Tie)
		// Eski bir karar kaydının (örn. başka bir yoldan kalmış) rekey'de temizlendiğini doğrula.
		require.NoError(t, e.db.Exec(`UPDATE game_sessions SET tie_resolution = '{"advancing_team_ids":[]}'::jsonb WHERE id = ?`, e.sid).Error)
		// 2. sorunun anahtarını değiştir: şık 1 doğru → grup 1 ve 3 doğru sayılır; grup 2 ve 0 kaybeder.
		sqs, err := testStore.Repo(e.ctx).ListSQs(e.sid)
		require.NoError(t, err)
		q2 := sqs[1]
		e.must(ActionRekey, func(r *ActionRequest) {
			id := q2.ID
			r.SQID = &id
			opt := e.opts[q2.QuestionID][1].ID
			r.CorrectOptionID = &opt
		})
		require.Empty(t, e.session().TieResolution, "E41: karar temizlenir")
		r, err := e.g.Results(e.ctx, e.sid)
		require.NoError(t, err)
		// q2'de şık 1 doğru oldu: g0 10, g1 20, g2 0, g3 10 → yeniden hesaplandı.
		totals := map[uuid.UUID]int{}
		for _, row := range r.Ranking {
			totals[row.TeamID] = row.Total
		}
		require.Equal(t, 10, totals[e.teams[0].ID])
		require.Equal(t, 20, totals[e.teams[1].ID])
		require.Equal(t, 0, totals[e.teams[2].ID])
		require.Equal(t, 10, totals[e.teams[3].ID])
		require.NotNil(t, r.Tie, "g0 ve g3 2. sırada eşit")
		require.ElementsMatch(t, []uuid.UUID{e.teams[0].ID, e.teams[3].ID}, r.Tie.TeamIDs)
		// Eşit grupta olmayan g1 seçilemez.
		_, err = e.act(ActionFinalize, func(r *ActionRequest) { r.TieResolution = []uuid.UUID{e.teams[1].ID} })
		require.ErrorIs(t, err, ErrValidation)
		e.must(ActionFinalize, func(r *ActionRequest) { r.TieResolution = []uuid.UUID{e.teams[3].ID} })
		require.Equal(t, models.StageTeamAdvanced, stageTeamOf(t, e, 0, 3).Status)
		require.Equal(t, models.StageTeamAdvanced, stageTeamOf(t, e, 0, 1).Status)
	})

	t.Run("void sonrası eşitlik kalkabilir", func(t *testing.T) {
		e := setup(t)
		e.must(ActionEndStage)
		sqs, err := testStore.Repo(e.ctx).ListSQs(e.sid)
		require.NoError(t, err)
		q2 := sqs[1]
		e.must(ActionVoidQuestion, func(r *ActionRequest) { id := q2.ID; r.SQID = &id })
		// q2 iptal: yalnız q1 → g0 10, g1 10, g2 0, g3 0 → kesme 2 ile 3 arası, eşitlik yok.
		r, err := e.g.Results(e.ctx, e.sid)
		require.NoError(t, err)
		require.Nil(t, r.Tie)
		e.must(ActionFinalize)
		require.Equal(t, models.StageTeamAdvanced, stageTeamOf(t, e, 0, 0).Status)
		require.Equal(t, models.StageTeamAdvanced, stageTeamOf(t, e, 0, 1).Status)
		require.Equal(t, models.StageTeamEliminated, stageTeamOf(t, e, 0, 2).Status)
	})
}

func TestEdgeAdvanceCounts(t *testing.T) {
	t.Run("advance_count aktif gruplardan büyük veya eşit: herkes ilerler, eşitlik sorulmaz", func(t *testing.T) {
		for _, n := range []int16{4, 5, 20} {
			n := n
			e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &n})
			e.open(0)
			playQ(t, e, map[int]int{0: 1, 1: 1, 2: 1, 3: 1}) // herkes 0, tam eşitlik
			res := e.must(ActionEndStage)
			require.Nil(t, res.Results.Tie)
			e.must(ActionFinalize)
			for i := 0; i < 4; i++ {
				require.Equal(t, models.StageTeamAdvanced, stageTeamOf(t, e, 0, i).Status, "n=%d", n)
				require.EqualValues(t, 1, *stageTeamOf(t, e, 0, i).FinalRank)
			}
			require.Len(t, stageTeams(t, e, 1), 4)
		}
	})

	t.Run("advance_count 1 ve herkes eşit: 1 slot eşitlik kararı", func(t *testing.T) {
		one := int16(1)
		e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &one})
		e.open(0)
		playQ(t, e, map[int]int{0: 1, 1: 1, 2: 1, 3: 1})
		res := e.must(ActionEndStage)
		require.NotNil(t, res.Results.Tie)
		require.Equal(t, 1, res.Results.Tie.Rank)
		require.Equal(t, 1, res.Results.Tie.Slots)
		require.Len(t, res.Results.Tie.TeamIDs, 4)
		_, err := e.act(ActionFinalize)
		require.ErrorIs(t, err, ErrTieUnresolved)
		e.must(ActionFinalize, func(r *ActionRequest) { r.TieResolution = []uuid.UUID{e.teams[3].ID} })
		next := stageTeams(t, e, 1)
		require.Len(t, next, 1)
		require.Equal(t, e.teams[3].ID, next[0].TeamID)
		// Tek grup kaldı: sonraki etap açılamaz (PC §4.3 create_session ≥ 2 aktif grup).
		_, _, err = e.g.CreateSession(e.ctx, CreateSessionRequest{CompetitionID: e.comp.ID, StageID: e.stages[1].ID,
			RequestID: uuid.New(), HostSessionID: &e.host})
		require.ErrorIs(t, err, ErrNotEnoughTeams)
	})

	t.Run("advance_count boş: kimse eklenmez, kimse elenmez; sonraki etap grupsuz", func(t *testing.T) {
		e := newEnv(t, envOpts{stages: 2, teams: 4})
		e.open(0)
		playDistinct(t, e)
		e.must(ActionEndStage)
		e.must(ActionFinalize)
		for i := 0; i < 4; i++ {
			st := stageTeamOf(t, e, 0, i)
			require.Equal(t, models.StageTeamActive, st.Status)
			require.NotNil(t, st.FinalRank)
		}
		require.Empty(t, stageTeams(t, e, 1))
		_, _, err := e.g.CreateSession(e.ctx, CreateSessionRequest{CompetitionID: e.comp.ID, StageID: e.stages[1].ID,
			RequestID: uuid.New(), HostSessionID: &e.host})
		require.ErrorIs(t, err, ErrNotEnoughTeams)
	})

	t.Run("sonraki etapta elle eklenmiş grubun entry değeri korunur", func(t *testing.T) {
		two := int16(2)
		e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two})
		e.create(&models.StageTeam{StageID: e.stages[1].ID, TeamID: e.teams[0].ID, Position: 0, Entry: models.EntryManual})
		e.open(0)
		playDistinct(t, e)
		e.must(ActionEndStage)
		e.must(ActionFinalize)
		next := stageTeams(t, e, 1)
		require.Len(t, next, 2)
		require.Equal(t, models.EntryManual, next[0].Entry)
		require.Equal(t, models.EntryAdvanced, next[1].Entry)
		require.EqualValues(t, 1, next[1].Position)
	})
}

func TestWithdrawnTeamExcludedFromRankingAndAdvance(t *testing.T) {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two, carry: true})
	e.open(0)
	// Grup 0 en yüksek puanı alır, sonra çekilir.
	playQ(t, e, map[int]int{0: 0, 1: 0, 2: 0, 3: 1})
	playQ(t, e, map[int]int{0: 0, 1: 0, 2: 1, 3: 1})
	studio := NewStudio(StudioOptions{Store: testStore, Clock: e.clock})
	_, _, err := studio.WithdrawTeam(e.ctx, e.stages[0].ID, e.teams[0].ID, "çekildi", nil)
	require.NoError(t, err)
	res := e.must(ActionEndStage)
	require.Len(t, res.Results.Ranking, 3)
	for _, row := range res.Results.Ranking {
		require.NotEqual(t, e.teams[0].ID, row.TeamID)
	}
	// Kalan: g1 20, g2 10, g3 0 → ilk 2 ilerler.
	require.Nil(t, res.Results.Tie)
	e.must(ActionFinalize)
	w := stageTeamOf(t, e, 0, 0)
	require.Equal(t, models.StageTeamWithdrawn, w.Status)
	require.Nil(t, w.FinalRank, "çekilen grubun final_rank'ı NULL kalır")
	require.EqualValues(t, 1, *stageTeamOf(t, e, 0, 1).FinalRank)
	require.Equal(t, models.StageTeamAdvanced, stageTeamOf(t, e, 0, 1).Status)
	require.Equal(t, models.StageTeamAdvanced, stageTeamOf(t, e, 0, 2).Status)
	require.Equal(t, models.StageTeamEliminated, stageTeamOf(t, e, 0, 3).Status)
	next := stageTeams(t, e, 1)
	require.Len(t, next, 2)
	e.open(1)
	var ids []uuid.UUID
	require.NoError(t, e.db.Model(&models.ScoreEvent{}).Where("stage_id = ? AND kind = 'carry_in'", e.stages[1].ID).Pluck("team_id", &ids).Error)
	require.ElementsMatch(t, []uuid.UUID{e.teams[1].ID, e.teams[2].ID}, ids, "çekilen gruba carry_in yok")
}

func TestWithdrawnWithAdvanceAtLeastRemaining(t *testing.T) {
	three := int16(3)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &three})
	e.open(0)
	playDistinct(t, e)
	studio := NewStudio(StudioOptions{Store: testStore, Clock: e.clock})
	_, _, err := studio.WithdrawTeam(e.ctx, e.stages[0].ID, e.teams[3].ID, "çekildi", nil)
	require.NoError(t, err)
	res := e.must(ActionEndStage)
	require.Nil(t, res.Results.Tie)
	e.must(ActionFinalize)
	for i := 0; i < 3; i++ {
		require.Equal(t, models.StageTeamAdvanced, stageTeamOf(t, e, 0, i).Status)
	}
	require.Equal(t, models.StageTeamWithdrawn, stageTeamOf(t, e, 0, 3).Status)
	require.Len(t, stageTeams(t, e, 1), 3)
}

func TestLastStageFinalizeFinishesAndLocks(t *testing.T) {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two, carry: true})
	e.open(0)
	playDistinct(t, e)
	e.must(ActionEndStage)
	e.must(ActionFinalize)
	e.open(1)
	playQ(t, e, map[int]int{0: 1, 1: 0})
	e.must(ActionEndStage)
	require.Equal(t, models.CompetitionLive, compStatus(t, e))
	fin := e.must(ActionFinalize)
	require.Equal(t, models.StatusFinished, fin.Session.Status)
	require.Equal(t, models.CompetitionFinished, compStatus(t, e))
	require.Equal(t, models.StageCompleted, stageStatus(t, e, 1))
	// Son etap: advance_count boş → durumlar aktif kalır, final_rank dolar.
	for i := 0; i < 2; i++ {
		st := stageTeamOf(t, e, 1, i)
		require.NotNil(t, st.FinalRank)
	}
	require.EqualValues(t, 1, *stageTeamOf(t, e, 1, 1).FinalRank)
	// Bitmiş etapta puan eklenemez, yeni oturum açılamaz.
	_, err := e.g.ManualAdjust(e.ctx, ManualAdjustRequest{SessionID: e.sid, TeamID: e.teams[0].ID, Delta: 5, Reason: "geç",
		RequestID: uuid.New(), Actor: HostActor(e.host)})
	require.ErrorIs(t, err, ErrStageFinalized)
	_, _, err = e.g.CreateSession(e.ctx, CreateSessionRequest{CompetitionID: e.comp.ID, StageID: e.stages[1].ID,
		RequestID: uuid.New(), HostSessionID: &e.host})
	require.Error(t, err)
}

func TestReopenStageThenFinalizeIsIdempotent(t *testing.T) {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two, carry: true, questions: 4})
	e.open(0)
	playQ(t, e, map[int]int{0: 0, 1: 0, 2: 0, 3: 1})
	playQ(t, e, map[int]int{0: 0, 1: 0, 2: 1, 3: 1})
	e.must(ActionEndStage)
	e.must(ActionReopenStage)
	e.must(ActionEndStage)
	e.must(ActionReopenStage)
	playQ(t, e, map[int]int{0: 0, 1: 1, 2: 1, 3: 1})
	e.must(ActionEndStage)

	req := e.request(ActionFinalize)
	first, err := e.g.Act(e.ctx, req)
	require.NoError(t, err)
	require.True(t, first.Applied)
	// Aynı request_id ile tekrar: replay, ikinci uygulama yok.
	again, err := e.g.Act(e.ctx, req)
	require.NoError(t, err)
	require.True(t, again.Replayed)
	require.Equal(t, first.Session.Version, again.Session.Version)
	// Yeni request_id ile finalize edilmiş oturumda: geçersiz geçiş / çatışma.
	_, err = e.act(ActionFinalize)
	require.ErrorIs(t, err, ErrInvalidTransition)

	next := stageTeams(t, e, 1)
	require.Len(t, next, 2, "çift StageTeam yok")
	var n int64
	require.NoError(t, e.db.Model(&models.SessionTransition{}).Where("session_id = ? AND action = ?", e.sid, ActionFinalize).Count(&n).Error)
	require.EqualValues(t, 1, n)

	e.open(1)
	require.EqualValues(t, 2, e.countEvents("stage_id = ? AND kind = 'carry_in'", e.stages[1].ID))
	e.must(ActionAbort)
	e.open(1)
	require.EqualValues(t, 2, e.countEvents("stage_id = ? AND kind = 'carry_in'", e.stages[1].ID), "carry_in çift yazılmaz")
	require.Len(t, stageTeams(t, e, 1), 2)
}

func TestConcurrentFinalizeSingleResult(t *testing.T) {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two, carry: true})
	e.open(0)
	playDistinct(t, e)
	e.must(ActionEndStage)
	ver := e.session().Version

	const n = 6
	var wg sync.WaitGroup
	results := make([]*ActionResult, n)
	errs := make([]error, n)
	start := make(chan struct{})
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			<-start
			req := e.request(ActionFinalize, func(r *ActionRequest) { r.FromVersion = ver })
			results[i], errs[i] = e.g.Act(e.ctx, req)
		}(i)
	}
	close(start)
	wg.Wait()

	applied := 0
	for i := 0; i < n; i++ {
		if errs[i] != nil {
			require.ErrorIs(t, errs[i], ErrVersionConflict, "yalnızca sürüm çatışması/geçersiz geçiş beklenir")
			continue
		}
		if results[i].Applied {
			applied++
		}
	}
	require.Equal(t, 1, applied, "tam bir finalize uygulanmalı")
	var cnt int64
	require.NoError(t, e.db.Model(&models.SessionTransition{}).Where("session_id = ? AND action = ?", e.sid, ActionFinalize).Count(&cnt).Error)
	require.EqualValues(t, 1, cnt)
	require.Len(t, stageTeams(t, e, 1), 2)
	require.Equal(t, models.StatusFinished, e.session().Status)
	e.open(1)
	require.EqualValues(t, 2, e.countEvents("stage_id = ? AND kind = 'carry_in'", e.stages[1].ID))
}
