package services

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func publicJSON(t *testing.T, e *env, aud Audience, team int) (*PublicView, string) {
	t.Helper()
	v, err := e.g.PublicState(e.ctx, PublicViewRequest{SessionID: e.sid, Audience: aud, TeamID: e.teams[team].ID, Locale: "en"})
	require.NoError(t, err)
	b, err := json.Marshal(v)
	require.NoError(t, err)
	return v, string(b)
}

// TestLeakGateBeforeReveal: reveal öncesi her durumda play ve display görünümünde doğru cevap,
// doğruluk ve açıklama bulunmaz; doğru cevabı veren fonksiyon ErrNotRevealed döner.
func TestLeakGateBeforeReveal(t *testing.T) {
	for _, status := range []string{models.StatusLobby, models.StatusQuestionShown, models.StatusAnswering, models.StatusPaused, models.StatusLocked} {
		t.Run(status, func(t *testing.T) {
			e := newEnv(t, envOpts{})
			e.driveTo(status)
			if status == models.StatusAnswering {
				_, err := e.answer(0, 0) // doğru cevap verilmiş olsa da sızmamalı
				require.NoError(t, err)
			}
			explanation := e.qs[0][0].Explanation["tr"]
			for _, aud := range []Audience{AudienceDisplay, AudiencePlay} {
				v, raw := publicJSON(t, e, aud, 0)
				for _, bad := range []string{"correct", "is_correct", "explanation", explanation, "reveal"} {
					require.NotContains(t, raw, bad, "aud=%d", aud)
				}
				if v.Question != nil {
					require.Nil(t, v.Question.Reveal)
				}
				require.Nil(t, v.TeamChoices)
				require.Nil(t, v.OptionCounts)
				require.Nil(t, v.QuestionDeltas)
				// L3: gelecek soruların kimliği/metni yok.
				for _, q := range e.qs[0][1:] {
					require.NotContains(t, raw, q.ID.String())
					require.NotContains(t, raw, q.Text["tr"])
					for _, o := range e.opts[q.ID] {
						require.NotContains(t, raw, o.ID.String())
					}
				}
				if aud == AudiencePlay && v.Question != nil {
					for _, o := range v.Question.Options {
						require.Nil(t, o.AudioAssetID, "play ses almaz")
					}
				}
			}
			_, err := e.g.PublicCorrectAnswer(e.ctx, e.sid)
			require.ErrorIs(t, err, ErrNotRevealed)

			// Host her durumda doğru cevabı görür.
			hv, err := e.g.HostState(e.ctx, e.sid)
			require.NoError(t, err)
			if status != models.StatusLobby {
				require.Equal(t, &e.opts[e.qs[0][0].ID][0].ID, hv.Question.CorrectOptionID)
			}
			require.NotNil(t, hv.NextQuestion)
			require.NotNil(t, hv.NextQuestion.CorrectOptionID)
			require.NotEmpty(t, hv.NextQuestion.Options)
		})
	}
}

func TestLeakGateRevealedAndAfter(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	_, err := e.answer(0, 0)
	require.NoError(t, err)
	_, err = e.answer(1, 1)
	require.NoError(t, err)
	e.must(ActionReveal)
	correct := e.opts[e.qs[0][0].ID][0].ID

	got, err := e.g.PublicCorrectAnswer(e.ctx, e.sid)
	require.NoError(t, err)
	require.Equal(t, correct, got)

	dv, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.NotNil(t, dv.Question.Reveal)
	require.Equal(t, &correct, dv.Question.Reveal.CorrectOptionID)
	require.NotNil(t, dv.Question.Reveal.Explanation)
	require.Equal(t, 2, len(dv.TeamChoices))
	require.Equal(t, 10, dv.QuestionDeltas[e.teams[0].ID])

	pv, _ := publicJSON(t, e, AudiencePlay, 1)
	require.NotNil(t, pv.OwnAnswer)
	require.False(t, *pv.OwnAnswer.Correct)
	require.Nil(t, pv.TeamChoices, "play başka grupların seçimini görmez")
	require.Empty(t, pv.AnsweredTeamIDs)
	require.Equal(t, ResolvedText{}, pv.Question.Text, "play soru metni almaz")
	require.Nil(t, pv.Question.Reveal.Explanation, "play açıklama almaz")

	// scoreboard: soru içeriği ve doğru cevap yeniden kapanır.
	e.must(ActionShowScoreboard)
	_, err = e.g.PublicCorrectAnswer(e.ctx, e.sid)
	require.ErrorIs(t, err, ErrNotRevealed)
	for _, aud := range []Audience{AudienceDisplay, AudiencePlay} {
		v, raw := publicJSON(t, e, aud, 0)
		require.Nil(t, v.Question)
		require.NotContains(t, raw, "correct")
	}
}

func TestLeakSkipNeverReveals(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	_, err := e.answer(0, 0)
	require.NoError(t, err)
	skipped := e.currentSQ()
	e.must(ActionSkip)
	n, err := testStore.Repo(e.ctx).CountValidAnswers(skipped.ID)
	require.NoError(t, err)
	require.Zero(t, n, "skip geçerli cevapları iptal eder")
	require.Zero(t, e.countEvents("sq_id = ?", skipped.ID), "skip puan olayı yazmaz")
	_, err = e.g.PublicCorrectAnswer(e.ctx, e.sid)
	require.ErrorIs(t, err, ErrNotRevealed)
	e.must(ActionShowQuestion) // sıradaki soru
	for _, aud := range []Audience{AudienceDisplay, AudiencePlay} {
		_, raw := publicJSON(t, e, aud, 0)
		require.NotContains(t, raw, skipped.ID.String())
		require.NotContains(t, raw, "correct")
	}
}

func TestPlayersDisabledView(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	e.must(ActionSetPlayersEnabled, func(r *ActionRequest) { r.Enabled = ptr(false) })
	e.must(ActionShowQuestion)
	v, raw := publicJSON(t, e, AudiencePlay, 0)
	require.True(t, v.PlayersDisabled)
	require.Nil(t, v.Question)
	require.False(t, strings.Contains(raw, e.qs[0][0].Text["tr"]))
	dv, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.NotNil(t, dv.Question, "display etkilenmez")
	_, err := e.g.PublicState(e.ctx, PublicViewRequest{SessionID: e.sid})
	require.ErrorIs(t, err, ErrValidation)
	_, err = e.g.PublicState(e.ctx, PublicViewRequest{SessionID: uuid.New(), Audience: AudienceDisplay})
	require.ErrorIs(t, err, ErrNotFound)
}

func TestPublicViewTimeLimitAndStage(t *testing.T) {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two, carry: true, timeLimit: 30})
	e.open(0)

	v, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.Nil(t, v.TimeLimitMS, "soru yokken süre yok")
	require.NotNil(t, v.Stage)
	require.Equal(t, "Etap 0", v.Stage.Name.Text)
	require.Equal(t, 1, v.Stage.Ordinal)
	require.Equal(t, 2, v.Stage.StageCount)
	require.NotNil(t, v.Stage.AdvanceCount)
	require.EqualValues(t, 2, *v.Stage.AdvanceCount)
	require.False(t, v.Stage.CarryIn, "ilk etapta taşınan puan yok")
	require.False(t, v.Stage.IsLast)
	require.False(t, v.Stage.TiePending)

	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	for _, aud := range []Audience{AudienceDisplay, AudiencePlay} {
		v, _ = publicJSON(t, e, aud, 0)
		require.NotNil(t, v.TimeLimitMS)
		require.Equal(t, 30000, *v.TimeLimitMS)
	}
}

func TestPublicViewTiePending(t *testing.T) {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two, carry: true})
	e.open(0)
	revealWith(t, e, map[int]int{0: 0, 1: 0, 2: 0, 3: 1})
	e.must(ActionShowScoreboard)
	v, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.False(t, v.Stage.TiePending, "etap sonuçları açılmadan karar beklenmez")
	e.must(ActionEndStage)
	v, raw := publicJSON(t, e, AudienceDisplay, 0)
	require.True(t, v.Stage.TiePending)
	require.NotContains(t, raw, "tie_resolution")
	e.must(ActionReopenStage)
	v, _ = publicJSON(t, e, AudienceDisplay, 0)
	require.False(t, v.Stage.TiePending)
}

func TestPublicViewStageCarryInAndLast(t *testing.T) {
	two := int16(2)
	e := newEnv(t, envOpts{stages: 2, teams: 4, advance: &two, carry: true})
	e.open(0)
	revealWith(t, e, map[int]int{0: 0, 1: 0, 2: 1, 3: 1})
	e.must(ActionShowScoreboard)
	e.must(ActionEndStage)
	e.must(ActionFinalize)
	e.open(1)
	v, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.Equal(t, 2, v.Stage.Ordinal)
	require.True(t, v.Stage.IsLast)
	require.True(t, v.Stage.CarryIn)
	require.Nil(t, v.Stage.AdvanceCount)
}

// Etap özeti: açılmış her soru, doğru bilen grup sayısıyla; atlanan soru listede yoktur.
func TestHostStageSummaryQuestions(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	e.must(ActionShowQuestion)
	e.must(ActionStartTimer)
	_, err := e.answer(0, 0)
	require.NoError(t, err)
	_, err = e.answer(1, 1)
	require.NoError(t, err)
	e.must(ActionReveal)
	e.must(ActionShowQuestion)
	e.must(ActionSkip)
	e.must(ActionEndStage)
	hv, err := e.g.HostState(e.ctx, e.sid)
	require.NoError(t, err)
	require.Len(t, hv.QuestionStats, 1)
	require.Equal(t, 1, hv.QuestionStats[0].Correct)
	require.Equal(t, e.qs[0][0].Text, hv.QuestionStats[0].Text)
}
