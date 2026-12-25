package services

import (
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// gfEnv büyük finali açık tek etaplı oyundur; saat her soruda ilerler.
func gfEnv(t *testing.T, o envOpts) *env {
	e := newEnv(t, o)
	require.NoError(t, e.db.Model(&models.Game{}).Where("id = ?", e.game.ID).Update("grand_final", true).Error)
	return e
}

// gfPlay sıradaki soruyu oynar; right doğru bilen gruplardır.
func gfPlay(t *testing.T, e *env, right ...int) {
	t.Helper()
	e.clock.Advance(time.Second)
	e.must(ActionShowQuestion)
	gfAnswer(t, e, right...)
}

func gfAnswer(t *testing.T, e *env, right ...int) {
	t.Helper()
	e.clock.Advance(time.Second)
	e.must(ActionStartTimer)
	for _, team := range right {
		_, err := e.answer(team, 0)
		require.NoError(t, err)
	}
	e.clock.Advance(time.Second)
	e.must(ActionReveal)
}

func (e *env) public(aud Audience, team int) *PublicView {
	e.t.Helper()
	v, err := e.g.PublicState(e.ctx, PublicViewRequest{SessionID: e.sid, Audience: aud, TeamID: e.teams[team].ID})
	require.NoError(e.t, err)
	return v
}

func (e *env) hostView() *HostView {
	e.t.Helper()
	v, err := e.g.HostState(e.ctx, e.sid)
	require.NoError(e.t, err)
	return v
}

// ceremony törenin perdeden podyuma kadarki adımlarını host düğmesi gibi ilerletir; her adımda açık grup sayısı.
func (e *env) ceremony() (steps []string, open []int) {
	e.t.Helper()
	for {
		v := e.public(AudienceDisplay, 0)
		steps, open = append(steps, v.FinalView), append(open, len(v.Standings))
		next := e.hostView().NextFinalView
		if next == "" {
			return steps, open
		}
		e.must(ActionSetFinalView, view(next))
	}
}

func setEnabled(on bool) func(*ActionRequest) { return func(r *ActionRequest) { r.Enabled = &on } }

// TestScoresCloseAt: 10 ve üstü puanlı soruda son 3, azında son 1 soru kapalıdır. "Sonra sor" denen
// soru sayılır; iptal edilen sayılmaz ve kapanmış puanı yeniden açmaz.
func TestScoresCloseAt(t *testing.T) {
	for _, tc := range []struct{ questions, open int }{{1, 0}, {2, 1}, {9, 8}, {10, 7}, {12, 9}} {
		e := gfEnv(t, envOpts{questions: tc.questions})
		e.open(0)
		for i := 0; i < tc.questions; i++ {
			gfPlay(t, e, 0)
			require.Equal(t, i >= tc.open, e.public(AudienceDisplay, 0).ScoresClosed, "%d soruda %d. soru", tc.questions, i+1)
			require.Equal(t, i >= tc.open, e.hostView().ScoresClosed)
		}
	}

	e := gfEnv(t, envOpts{questions: 10})
	e.open(0)
	e.must(ActionShowQuestion)
	e.must(ActionSkip) // sonra sorulacak: geriye 10 soru kalır
	for i := 0; i < 7; i++ {
		gfPlay(t, e, 0)
		require.False(t, e.public(AudiencePlay, 0).ScoresClosed, "soru %d", i+2)
	}
	gfPlay(t, e, 0)
	require.True(t, e.public(AudiencePlay, 0).ScoresClosed)
	at := *e.session().ScoresClosedAt
	e.must(ActionVoidQuestion) // 9 soru kaldı: kural son 1'e döner ama puanlar açılmaz
	require.True(t, e.public(AudiencePlay, 0).ScoresClosed)
	require.True(t, at.Equal(*e.session().ScoresClosedAt))
}

// TestScoresStayOpen: ara etapta, ayar kapalıyken ve yarıda bitirilen oyunda gizleme ve tören yoktur.
func TestScoresStayOpen(t *testing.T) {
	two := int16(2)
	e := gfEnv(t, envOpts{stages: 2, advance: &two, questions: 1})
	e.open(0)
	gfPlay(t, e, 0, 1)
	e.must(ActionEndStage)
	require.False(t, e.public(AudienceDisplay, 0).ScoresClosed)

	e = newEnv(t, envOpts{questions: 1})
	e.open(0)
	gfPlay(t, e, 0)
	e.must(ActionEndStage)
	require.False(t, e.public(AudienceDisplay, 0).ScoresClosed)
	e.must(ActionFinalize)
	require.Equal(t, models.FinalPodium, e.public(AudienceDisplay, 0).FinalView)

	e = gfEnv(t, envOpts{questions: 2})
	e.open(0)
	gfPlay(t, e, 0, 1)
	gfPlay(t, e)
	require.True(t, e.public(AudienceDisplay, 0).ScoresClosed)
	e.must(ActionFinishGame, func(r *ActionRequest) { r.Results = true })
	v := e.public(AudienceDisplay, 0)
	require.False(t, v.ScoresClosed, "yarıda bitirilen oyun doğrudan podyuma düşer")
	require.Equal(t, models.FinalPodium, v.FinalView)
	require.Equal(t, 1, v.Standings[1].Rank, "ortak birincilik")
}

// TestGrandFinalToggle: host kapanıştan sonra kapatırsa puanlar hemen görünür ve yeniden gizlenemez.
func TestGrandFinalToggle(t *testing.T) {
	e := gfEnv(t, envOpts{questions: 2})
	e.open(0)
	_, err := e.act(ActionSetGrandFinal, func(r *ActionRequest) { r.Enabled = nil })
	require.ErrorIs(t, err, ErrValidation)
	e.must(ActionSetGrandFinal, setEnabled(false))
	e.must(ActionSetGrandFinal, setEnabled(true))
	gfPlay(t, e, 0)
	gfPlay(t, e, 0)
	require.True(t, e.public(AudienceDisplay, 0).ScoresClosed)
	e.must(ActionSetGrandFinal, setEnabled(false))
	v := e.public(AudienceDisplay, 0)
	require.False(t, v.ScoresClosed)
	require.Equal(t, 20, v.Standings[0].Total)
	require.True(t, e.hostView().GrandFinalLocked)
	_, err = e.act(ActionSetGrandFinal, setEnabled(true))
	require.ErrorIs(t, err, ErrInvalidTransition)

	// Etap erken bitince sonuç ekranı kapalıdır; geri dönülürse açılır, orada kapatılan ayar geri gelmez.
	e = gfEnv(t, envOpts{questions: 5})
	e.open(0)
	gfPlay(t, e, 0)
	e.must(ActionEndStage)
	require.True(t, e.public(AudienceDisplay, 0).ScoresClosed)
	e.must(ActionReopenStage)
	require.False(t, e.public(AudienceDisplay, 0).ScoresClosed)
	e.must(ActionEndStage)
	e.must(ActionSetGrandFinal, setEnabled(false))
	require.False(t, e.public(AudienceDisplay, 0).ScoresClosed)
	_, err = e.act(ActionSetGrandFinal, setEnabled(true))
	require.ErrorIs(t, err, ErrInvalidTransition)
}

// TestReopenAfterClosing: puanlar son sorularda kapandıysa etaba dönmek onları açmaz (kalan soru olsa da).
func TestReopenAfterClosing(t *testing.T) {
	e := gfEnv(t, envOpts{questions: 10})
	e.open(0)
	for range 8 {
		gfPlay(t, e, 0)
	}
	require.True(t, e.public(AudienceDisplay, 0).ScoresClosed)
	e.must(ActionEndStage)
	e.must(ActionReopenStage)
	for _, aud := range []Audience{AudienceDisplay, AudiencePlay} {
		require.True(t, e.public(aud, 0).ScoresClosed)
	}
	gfPlay(t, e, 0)
	require.True(t, e.public(AudienceDisplay, 0).ScoresClosed)
}

// TestFirstPlaceTieWithVotes: puanlı sorusu da olan oyunda birincilik eşitliği sorulur; yalnız oylamada sorulmaz.
func TestFirstPlaceTieWithVotes(t *testing.T) {
	for _, mixed := range []bool{true, false} {
		e := versusEnv(t, 2, envOpts{questions: 2})
		require.NoError(t, e.db.Model(&models.Game{}).Where("id = ?", e.game.ID).Update("grand_final", true).Error)
		e.must(ActionShowQuestion)
		e.playMatch(0)
		if mixed {
			gfPlay(t, e, 0, 1)
		}
		res := e.must(ActionEndStage)
		require.Equal(t, mixed, res.Results.Tie != nil)
		require.Equal(t, mixed, e.public(AudienceDisplay, 0).ScoresClosed)
		e.must(ActionFinalize)
		v := e.public(AudienceDisplay, 0)
		require.Equal(t, mixed, v.FinalView == models.FinalCurtain)
		require.Equal(t, !mixed, v.Champion != nil)
		if !mixed {
			require.False(t, e.public(AudiencePlay, 0).Won, "yalnız oylamada kazanan grup yoktur")
		}
	}
}

// TestCeremonySteps: adımlar yalnız ileri gider; olmayan sıra atlanır, aynı sıradakiler birlikte ve
// 4. ve sonrası ilk açılan sırayla görünür.
func TestCeremonySteps(t *testing.T) {
	for _, tc := range []struct {
		name  string
		teams int
		right [][]int // soru başına bilenler; son soru kapalıdır
		steps []string
		open  []int
	}{
		{"beş grup", 5, [][]int{{0, 1, 2, 3}, {0, 1, 2}, {0, 1}, {0}}, []string{"curtain", "race", "third", "second", "first", "podium"}, []int{0, 0, 3, 4, 5, 5}},
		{"ikincilik eşit", 4, [][]int{{0, 1, 2}, {0}, {0}}, []string{"curtain", "race", "second", "first", "podium"}, []int{0, 0, 3, 4, 4}},
		{"ortak birincilik", 3, [][]int{{0, 1}, {0, 1}}, []string{"curtain", "race", "third", "first", "podium"}, []int{0, 0, 1, 3, 3}},
		{"dört ortak birinci", 5, [][]int{{0, 1, 2, 3}, {0, 1, 2, 3}}, []string{"curtain", "race", "first", "podium"}, []int{0, 0, 5, 5}},
		{"iki grup", 2, [][]int{{0}, {0}}, []string{"curtain", "race", "second", "first", "podium"}, []int{0, 0, 1, 2, 2}},
		{"tek puanlı soru", 2, [][]int{{0}}, []string{"curtain", "second", "first", "podium"}, []int{0, 1, 2, 2}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			e := gfEnv(t, envOpts{teams: tc.teams, questions: len(tc.right)})
			e.open(0)
			for _, right := range tc.right {
				gfPlay(t, e, right...)
			}
			e.must(ActionEndStage)
			e.must(ActionFinalize)
			for _, v := range []string{"first", "hardest", "yok"} { // sıra atlanmaz
				_, err := e.act(ActionSetFinalView, view(v))
				require.ErrorIs(t, err, ErrValidation, v)
			}
			require.Nil(t, e.public(AudiencePlay, 0).OwnSummary)
			require.False(t, e.public(AudiencePlay, 0).Won)
			steps, open := e.ceremony()
			require.Equal(t, tc.steps, steps)
			require.Equal(t, tc.open, open)
			_, err := e.act(ActionSetFinalView, view("first"))
			require.ErrorIs(t, err, ErrValidation, "podyumdan törene dönülmez")
			require.NotNil(t, e.public(AudiencePlay, 0).OwnSummary)
			for i := range e.teams {
				own := e.public(AudiencePlay, i)
				require.Equal(t, *own.OwnSummary.Rank == 1, own.Won)
			}
		})
	}

	// "Podyuma geç" her adımdan çalışır.
	e := gfEnv(t, envOpts{questions: 1})
	e.open(0)
	gfPlay(t, e, 0)
	e.must(ActionEndStage)
	e.must(ActionFinalize)
	e.must(ActionSetFinalView, view(models.FinalPodium))
	require.False(t, e.public(AudienceDisplay, 0).ScoresClosed)
}

// TestFirstPlaceTie: son etapta birincilik eşitse kesinleştirme açık bir karar ister; eşitliği yalnız
// host görür. Elle seçilen birinci bütün sonuçlarda aynıdır.
func TestFirstPlaceTie(t *testing.T) {
	tied := func(pool int) *env {
		e := newEnv(t, envOpts{teams: 4, questions: 2, pool: pool}) // büyük final kapalıyken de çalışır
		e.open(0)
		gfPlay(t, e, 0, 1, 2)
		res := e.must(ActionEndStage)
		require.True(t, res.Results.Tie.Final)
		return e
	}
	decide := func(ids ...uuid.UUID) func(*ActionRequest) {
		return func(r *ActionRequest) { r.TieResolution = ids }
	}
	e := tied(0)
	for _, aud := range []Audience{AudienceDisplay, AudiencePlay} {
		v := e.public(aud, 0)
		require.Nil(t, v.Tie)
		require.False(t, v.Stage.TiePending)
	}
	_, err := e.act(ActionStartTiebreak)
	require.ErrorIs(t, err, ErrNoTiebreakQuestions)
	_, err = e.act(ActionFinalize, decide())
	require.ErrorIs(t, err, ErrTieUnresolved)
	for _, bad := range [][]uuid.UUID{{}, {e.teams[3].ID}, {e.teams[0].ID, e.teams[1].ID}, {e.teams[0].ID, e.teams[0].ID, e.teams[1].ID}} {
		_, err = e.act(ActionFinalize, decide(bad...))
		require.ErrorIs(t, err, ErrValidation)
	}
	e.must(ActionFinalize, decide(e.teams[1].ID))
	want := map[uuid.UUID]int{e.teams[1].ID: 1, e.teams[0].ID: 2, e.teams[2].ID: 2, e.teams[3].ID: 4}
	ranks := map[uuid.UUID]int{}
	for i, row := range e.public(AudienceDisplay, 0).Standings {
		ranks[row.TeamID] = row.Rank
		if i == 0 {
			require.Equal(t, e.teams[1].ID, row.TeamID)
		}
	}
	require.Equal(t, want, ranks)
	exported, err := gameResults(testStore.Repo(e.ctx), e.game.ID)
	require.NoError(t, err)
	for _, row := range exported.Stages[0].Ranking {
		require.Equal(t, want[row.TeamID], *row.Rank)
	}
	for i := range e.teams {
		require.Equal(t, want[e.teams[i].ID], *e.public(AudiencePlay, i).OwnSummary.Rank)
		require.EqualValues(t, want[e.teams[i].ID], *stageTeamOf(t, e, 0, i).FinalRank)
	}
	require.Nil(t, e.hostView().Results.Tie)

	// Kimse puan alamadıysa da eşitlik host'a sorulur.
	zero := newEnv(t, envOpts{teams: 2, questions: 1})
	zero.open(0)
	gfPlay(t, zero)
	tie := zero.must(ActionEndStage).Results.Tie
	require.True(t, tie != nil && tie.Final)
	require.Len(t, tie.TeamIDs, 2)
	_, err = zero.act(ActionFinalize, decide())
	require.ErrorIs(t, err, ErrTieUnresolved)

	// Ortak birincilik sıralamayı değiştirmez.
	e = tied(0)
	e.must(ActionFinalize, decide(e.teams[0].ID, e.teams[1].ID, e.teams[2].ID))
	require.Equal(t, 1, e.public(AudienceDisplay, 0).Standings[2].Rank)

	// Eşitlik turu: yalnız eşitler cevaplar, kazanan tek birinci olur, puanı toplama girmez.
	e = tied(2)
	require.Equal(t, e.pool[0].ID, e.hostView().NextQuestion.GameQuestionID)
	e.must(ActionStartTiebreak)
	require.Len(t, e.public(AudiencePlay, 3).Tie.TeamIDs, 3)
	gfAnswer(t, e, 1, 2)
	res := e.must(ActionEndStage)
	require.ElementsMatch(t, []uuid.UUID{e.teams[1].ID, e.teams[2].ID}, res.Results.Tie.TeamIDs, "tur tekrarlanabilir")
	e.must(ActionStartTiebreak)
	gfAnswer(t, e, 2)
	res = e.must(ActionEndStage)
	require.Nil(t, res.Results.Tie)
	require.Equal(t, e.teams[2].ID, res.Results.Ranking[0].TeamID)
	require.Equal(t, 10, res.Results.Ranking[0].Total)
	e.must(ActionFinalize)
	require.Empty(t, e.session().TieResolution)
}

// TestGrandFinalSetting: ayar varsayılan açıktır; quiz ve yarışmadan oyuna geçer.
func TestGrandFinalSetting(t *testing.T) {
	se := newStudioEnv(t, 1, 2)
	q, err := se.studio.CreateQuiz(se.ctx, testOwner, QuizInput{Title: models.LocalizedText{"tr": "Yeni"}, ContentLocales: []string{"tr"}, DefaultLocale: "tr"})
	require.NoError(t, err)
	require.True(t, q.Row.GrandFinal)
	old := backupManifest{Quiz: backupQuiz{Title: models.LocalizedText{"tr": "Eski"}, ContentLocales: []string{"tr"}, DefaultLocale: "tr"}}
	restored, err := old.quiz(testOwner, t0)
	require.NoError(t, err)
	require.True(t, restored.GrandFinal, "ayarı olmayan eski yedek açık gelir")
	off := false
	old.Quiz.GrandFinal = &off
	restored, err = old.quiz(testOwner, t0)
	require.NoError(t, err)
	require.False(t, restored.GrandFinal)
	r := testStore.Repo(se.ctx)
	for _, on := range []bool{true, false} {
		_, err := se.studio.PatchQuiz(se.ctx, se.quiz, QuizPatch{GrandFinal: &on})
		require.NoError(t, err)
		quiz, err := r.FindQuiz(se.quiz)
		require.NoError(t, err)
		plan, err := quickPlan(r, quiz)
		require.NoError(t, err)
		require.Equal(t, on, plan.game.GrandFinal)
		c, err := se.studio.PatchCompetition(se.ctx, se.competition, CompetitionInput{GrandFinal: &on})
		require.NoError(t, err)
		plan, err = competitionPlan(r, &c.Competition, false)
		require.NoError(t, err)
		require.Equal(t, on, plan.game.GrandFinal)
	}
}

// raceTotals karedeki toplamları grup sırasına göre döner; ilk 8'de olmayan grup -1'dir.
func (e *env) raceTotals(f RaceFrame) []int {
	out := make([]int, len(e.teams))
	for i, tm := range e.teams {
		out[i] = -1
		for _, b := range f.Bars {
			if b.TeamID == tm.ID {
				out[i] = b.Total
			}
		}
	}
	return out
}

// TestRaceFrames: düzeltme ve iptal yapıldığı anda yarışa girer, taşınan puan başlangıçtır; kapanıştan
// sonraki değişiklik yalnız açılışa yansır.
func TestRaceFrames(t *testing.T) {
	two := int16(2)
	e := gfEnv(t, envOpts{stages: 2, advance: &two, carry: true, questions: 5, pool: 1})
	e.open(0)
	gfPlay(t, e, 0, 1)
	gfPlay(t, e, 1)
	e.must(ActionEndStage)
	e.must(ActionFinalize)
	e.clock.Advance(time.Minute)
	e.open(1) // taşınan: grup 0 10, grup 1 20

	adjust := func(team, delta int) {
		t.Helper()
		e.clock.Advance(time.Second)
		_, err := e.g.ManualAdjust(e.ctx, ManualAdjustRequest{SessionID: e.sid, TeamID: e.teams[team].ID, Delta: delta, Reason: "düzeltme", RequestID: uuid.New(), Actor: HostActor(e.host)})
		require.NoError(t, err)
	}
	gfPlay(t, e, 0) // 20, 20
	first := *e.session().CurrentSQID
	gfPlay(t, e, 0, 1) // 30, 30
	adjust(1, 5)       // 2. soruda: 30, 35
	gfPlay(t, e, 0)    // 40, 35
	e.clock.Advance(time.Second)
	e.must(ActionVoidQuestion, func(r *ActionRequest) { r.SQID = &first }) // 3. soruda: 30, 35
	gfPlay(t, e)                                                           // iptalle 4 soru kaldı
	require.False(t, e.public(AudienceDisplay, 0).ScoresClosed)
	gfPlay(t, e, 0) // kapalı: 40, 35
	require.True(t, e.public(AudienceDisplay, 0).ScoresClosed)
	adjust(1, 100) // kapanıştan sonra: 40, 135
	e.must(ActionEndStage)
	e.must(ActionFinalize)
	require.Nil(t, e.public(AudienceDisplay, 0).Race, "perdede yarış verisi yok")
	e.clock.Advance(time.Second)
	started := e.clock.Now()
	e.must(ActionSetFinalView, view(models.FinalRace))
	e.clock.Advance(7 * time.Second)

	v := e.public(AudienceDisplay, 0)
	require.True(t, started.Equal(v.Race.StartedAt), "yenilenen ekran kaldığı saniyeyi bulur")
	require.Equal(t, 7*time.Second, v.ServerNow.Sub(v.Race.StartedAt))
	var ordinals []int
	var totals [][]int
	for _, f := range v.Race.Frames {
		ordinals = append(ordinals, f.Ordinal)
		totals = append(totals, e.raceTotals(f)[:2])
	}
	require.Equal(t, []int{0, 1, 2, 3, 4}, ordinals)
	require.Equal(t, [][]int{{10, 20}, {20, 20}, {30, 35}, {30, 35}, {30, 35}}, totals)
	require.Equal(t, e.teams[1].ID, v.Race.Frames[0].Bars[0].TeamID, "çubuklar o anki sırayla")
	require.Nil(t, e.public(AudiencePlay, 0).Race)
	e.must(ActionSetFinalView, view(models.FinalPodium))
	require.Equal(t, 135, e.public(AudienceDisplay, 0).Standings[0].Total)

	// Etap erken bitince kural oynanan sorulara uygulanır: 3 sorudan son 1'i yarışta yoktur. Çekilen grup da yoktur.
	e = gfEnv(t, envOpts{teams: 4, questions: 12})
	e.open(0)
	gfPlay(t, e, 0, 3)
	gfPlay(t, e, 0, 1)
	gfPlay(t, e, 1)
	_, err := NewStudio(StudioOptions{Store: testStore, Clock: e.clock}).WithdrawTeam(e.ctx, e.game.ID, e.stages[0].ID, e.teams[3].ID, "gitti")
	require.NoError(t, err)
	e.must(ActionEndStage)
	e.must(ActionFinalize)
	e.must(ActionSetFinalView, view(models.FinalRace))
	frames := e.public(AudienceDisplay, 0).Race.Frames
	require.Len(t, frames, 3)
	require.Equal(t, []int{20, 10, 0, -1}, e.raceTotals(frames[2]))
}

// TestRaceAtScale: 100 grup ve 200 soruda en çok 20 kare ve 8 çubuk; son kare kapanıştaki toplamdır.
func TestRaceAtScale(t *testing.T) {
	const teams, questions = 100, 200
	e := gfEnv(t, envOpts{teams: 3, questions: questions})
	extra := make([]models.GameTeam, 0, teams)
	for i := 3; i < teams; i++ {
		extra = append(extra, models.GameTeam{ID: uuid.New(), GameID: e.game.ID, Name: models.LocalizedText{"tr": "G" + uuid.NewString()}, Color: "team-1", Shape: "circle"})
	}
	e.create(&extra)
	e.teams = append(e.teams, extra...)
	sts := make([]models.StageTeam, 0, teams)
	for i := 3; i < teams; i++ {
		sts = append(sts, models.StageTeam{StageID: e.stages[0].ID, TeamID: e.teams[i].ID, Position: int16(i)})
	}
	e.create(&sts)
	e.open(0)

	// Oynanmış 197 soru doğrudan yazılır: grup i, i. sorudan başlayarak her soruda 10 alır.
	open := questions - 3
	cut := t0.Add(time.Hour)
	sqs := make([]models.SessionQuestion, open)
	var events []models.ScoreEvent
	want := make([]int, teams)
	for q := range sqs {
		at := t0.Add(time.Duration(q+1) * 10 * time.Second)
		sqs[q] = models.SessionQuestion{ID: uuid.New(), SessionID: e.sid, GameQuestionID: e.qs[0][q].ID, Ordinal: int16(q + 1), Status: models.SQRevealed,
			AnswerMode: models.ModeBoth, Points: 10, ScoringRule: "fixed", ShownAt: at, RevealedAt: &at}
		for i := 0; i < teams && i <= q; i++ {
			want[i] += 10
			events = append(events, models.ScoreEvent{SessionID: e.sid, StageID: e.stages[0].ID, TeamID: e.teams[i].ID, SQID: &sqs[q].ID,
				Kind: models.ScoreKindAnswer, Delta: 10, IdempotencyKey: uuid.NewString(), ActorType: models.ActorSystem, CreatedAt: at.Add(time.Second)})
		}
	}
	require.NoError(t, e.db.CreateInBatches(&sqs, 500).Error)
	require.NoError(t, e.db.CreateInBatches(&events, 2000).Error)
	require.NoError(t, e.db.Model(&models.GameSession{}).Where("id = ?", e.sid).
		Updates(map[string]any{"status": models.StatusFinished, "final_view": models.FinalRace, "scores_closed_at": cut}).Error)

	began := time.Now()
	race := e.public(AudienceDisplay, 0).Race
	require.Less(t, time.Since(began), 2*time.Second)
	require.Len(t, race.Frames, raceFrames)
	last := race.Frames[raceFrames-1]
	require.Equal(t, open, last.Ordinal)
	for _, f := range race.Frames {
		require.Len(t, f.Bars, raceBars)
	}
	for i, b := range last.Bars {
		require.Equal(t, RaceBar{TeamID: e.teams[i].ID, Total: want[i]}, b)
	}
}
