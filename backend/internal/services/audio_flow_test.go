package services

import (
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/require"
)

// addAudio oyundaki bütün sorulara ses bağlar ve medya kimliğini döner.
func (e *env) addAudio(t *testing.T) string {
	t.Helper()
	m := models.MediaAsset{Kind: "audio", Mime: "audio/mpeg", StorageKey: randHex(32), SizeBytes: 1, SHA256: randHex(64), OriginalName: "x"}
	require.NoError(t, e.db.Create(&m).Error)
	require.NoError(t, e.db.Exec(`UPDATE game_questions SET audio_asset_id = ?, audio_start_sec = 5, audio_end_sec = 9 WHERE game_id = ?`, m.ID, e.game.ID).Error)
	return m.ID.String()
}

// TestAudioPlayback: ses soru gösterilince kendiliğinden ya da host'un komutuyla başlar, durum geçişinde
// sürer; durumu display ve host görür, play hiç almaz (PC §5.1).
func TestAudioPlayback(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	asset := e.addAudio(t)
	require.NoError(t, e.db.Exec(`UPDATE game_questions SET audio_manual = true WHERE id = ?`, e.qs[0][1].ID).Error)
	require.NoError(t, e.db.Exec(`UPDATE game_questions SET audio_asset_id = NULL WHERE id = ?`, e.qs[0][2].ID).Error)

	e.must(ActionShowQuestion)
	require.True(t, e.session().AudioPlaying, "varsayılan: kendiliğinden başlar")
	dv, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.Equal(t, &QuestionAudio{StartSec: ptr(5), EndSec: ptr(9), Playing: true}, dv.Question.Audio)
	pv, pj := publicJSON(t, e, AudiencePlay, 0)
	require.Nil(t, pv.Question.Audio)
	require.NotContains(t, pj, asset)

	e.must(ActionStartTimer)
	require.True(t, e.session().AudioPlaying, "süre başlayınca ses kesilmez")
	e.must(ActionSetAudioPlaying, func(r *ActionRequest) { r.Playing = ptr(false) })
	require.False(t, e.session().AudioPlaying)
	_, err := e.act(ActionSetAudioPlaying, func(r *ActionRequest) { r.Playing = nil })
	require.ErrorIs(t, err, ErrValidation)

	e.must(ActionReveal)
	e.must(ActionShowQuestion)
	require.False(t, e.session().AudioPlaying, "host başlatır")
	e.must(ActionSetAudioPlaying)
	require.True(t, e.session().AudioPlaying)

	e.must(ActionStartTimer)
	e.must(ActionReveal)
	e.must(ActionShowQuestion)
	require.False(t, e.session().AudioPlaying)
	_, err = e.act(ActionSetAudioPlaying)
	require.ErrorIs(t, err, ErrNoAudio)
}

// TestAudioTracks: host tek tek ses seçer; aralık şıkla gider, olmayan sesin isteği reddedilir.
func TestAudioTracks(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	asset := e.addAudio(t)
	require.NoError(t, e.db.Exec(`UPDATE game_options SET audio_asset_id = ?, audio_start_sec = 2, audio_end_sec = 4 WHERE game_question_id = ? AND position = 1`, asset, e.qs[0][0].ID).Error)
	e.must(ActionShowQuestion)
	require.Nil(t, e.session().AudioTrack, "kendiliğinden: soru, sonra şıklar")

	track := func(n int16) func(*ActionRequest) { return func(r *ActionRequest) { r.Track = &n } }
	e.must(ActionSetAudioPlaying, track(2))
	dv, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.Equal(t, ptr(int16(2)), dv.Question.Audio.Track)
	require.Equal(t, []*int{ptr(2), ptr(4)}, []*int{dv.Question.Options[1].AudioStartSec, dv.Question.Options[1].AudioEndSec})
	e.must(ActionSetAudioPlaying, func(r *ActionRequest) { r.Playing = ptr(false) })
	require.Equal(t, ptr(int16(2)), e.session().AudioTrack, "durdurunca seçim kalır: kaldığı yerden sürer")
	for _, n := range []int16{-1, 1, 7} {
		_, err := e.act(ActionSetAudioPlaying, track(n))
		require.ErrorIs(t, err, ErrNoAudio, "ses %d", n)
	}
	e.must(ActionSetAudioPlaying, track(0))
	e.must(ActionStartTimer)
	e.must(ActionReveal)
	e.must(ActionShowQuestion)
	require.Nil(t, e.session().AudioTrack, "yeni soruda seçim sıfırlanır")
}

// TestOptionsWithTimer: ayar açıkken şıklar (metin ve ses) süre başlayana dek display'e gitmez; host soru
// ekrandayken açıp kapatabilir. Gizli şıkkın sesi çalınmaz.
func TestOptionsWithTimer(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	asset := e.addAudio(t)
	require.NoError(t, e.db.Exec(`UPDATE game_options SET audio_asset_id = ? WHERE game_question_id = ? AND position = 0`, asset, e.qs[0][0].ID).Error)
	set := func(on bool) {
		e.must(ActionSetOptionsWithTimer, func(r *ActionRequest) { r.Enabled = &on })
	}
	optionID := e.opts[e.qs[0][0].ID][0].ID.String()
	shown := func(want bool, msg string) {
		t.Helper()
		v, j := publicJSON(t, e, AudienceDisplay, 0)
		require.Equal(t, !want, v.Question.OptionsHidden, msg)
		require.Equal(t, want, len(v.Question.Options) > 0, msg)
		if !want {
			require.NotContains(t, j, optionID, msg)
		}
	}
	set(true)
	e.must(ActionShowQuestion)
	shown(false, "süre başlamadı")
	pv, _ := publicJSON(t, e, AudiencePlay, 0)
	require.NotEmpty(t, pv.Question.Options, "play harfleri değişmez")
	_, err := e.act(ActionSetAudioPlaying, func(r *ActionRequest) { r.Track = ptr(int16(1)) })
	require.ErrorIs(t, err, ErrNoAudio)

	set(false)
	shown(true, "host kapatınca hemen gelir")
	e.must(ActionSetAudioPlaying, func(r *ActionRequest) { r.Track = ptr(int16(1)) })
	set(true)
	shown(false, "yeniden gizlenir")
	require.False(t, e.session().AudioPlaying, "gizlenen şıkkın sesi durur")
	e.must(ActionStartTimer)
	shown(true, "süreyle gelir")
	_, err = e.act(ActionSetOptionsWithTimer, func(r *ActionRequest) { r.Enabled = nil })
	require.ErrorIs(t, err, ErrValidation)
}

// TestOptionsWithTimerSetting: ayar quiz'den ve yarışmadan oyuna geçer.
func TestOptionsWithTimerSetting(t *testing.T) {
	se := newStudioEnv(t, 1, 2)
	on := true
	q, err := se.studio.PatchQuiz(se.ctx, se.quiz, QuizPatch{OptionsWithTimer: &on})
	require.NoError(t, err)
	require.True(t, q.Row.OptionsWithTimer)
	c, err := se.studio.PatchCompetition(se.ctx, se.competition, CompetitionInput{OptionsWithTimer: &on})
	require.NoError(t, err)
	require.True(t, c.OptionsWithTimer)
	r := testStore.Repo(se.ctx)
	quiz, err := r.FindQuiz(se.quiz)
	require.NoError(t, err)
	plan, err := quickPlan(r, quiz)
	require.NoError(t, err)
	require.True(t, plan.game.OptionsWithTimer)
	comp, err := r.FindCompetition(se.competition)
	require.NoError(t, err)
	plan, err = competitionPlan(r, &comp.Competition, false)
	require.NoError(t, err)
	require.True(t, plan.game.OptionsWithTimer)
}
