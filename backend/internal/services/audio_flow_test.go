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
