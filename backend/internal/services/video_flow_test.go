package services

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

// TestVideoPlayback: otomatik oynatmalı soru gösterilince video oynar; host durdurup oynatır;
// video yalnızca display görünümündedir (play hiçbir soru medyası almaz, PC §5.1).
func TestVideoPlayback(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	require.NoError(t, e.db.Exec(`UPDATE game_questions SET video_id = 'dQw4w9WgXcQ', video_start_sec = 5, video_autoplay = true WHERE id = ?`, e.qs[0][0].ID).Error)
	e.must(ActionShowQuestion)
	require.True(t, e.session().VideoPlaying, "otomatik oynatma show_question'da başlar")

	dv, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.NotNil(t, dv.Question.Video)
	require.Equal(t, "dQw4w9WgXcQ", dv.Question.Video.ID)
	require.Equal(t, 5, *dv.Question.Video.StartSec)
	require.True(t, dv.Question.Video.Playing)

	pv, pj := publicJSON(t, e, AudiencePlay, 0)
	require.Nil(t, pv.Question.Video)
	require.False(t, strings.Contains(pj, "dQw4w9WgXcQ"), "play video kimliği almaz")

	e.must(ActionSetVideoPlaying, func(r *ActionRequest) { r.Playing = ptr(false) })
	require.False(t, e.session().VideoPlaying)
	dv, _ = publicJSON(t, e, AudienceDisplay, 0)
	require.False(t, dv.Question.Video.Playing)

	_, err := e.act(ActionSetVideoPlaying, func(r *ActionRequest) { r.Playing = nil })
	require.ErrorIs(t, err, ErrValidation)

	// Videosuz soruda eylem reddedilir; yeni soru oynatma durumunu sıfırlar.
	e.must(ActionStartTimer)
	e.must(ActionReveal)
	e.must(ActionSetVideoPlaying, func(r *ActionRequest) { r.Playing = ptr(true) })
	e.must(ActionShowQuestion)
	require.False(t, e.session().VideoPlaying, "videosuz soruda oynatma kapalı başlar")
	_, err = e.act(ActionSetVideoPlaying)
	require.ErrorIs(t, err, ErrNoVideo)
}
