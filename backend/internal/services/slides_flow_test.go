package services

import (
	"strings"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/require"
)

// TestSlideFlow: lobide baş slayt, ilk sorudan sonra iki ara slayt sırayla açılır; slayt yalnız
// display'e gider (play almaz), soru sayacını etkilemez; slayt videosu host'tan oynatılır.
func TestSlideFlow(t *testing.T) {
	e := newEnv(t, envOpts{slides: true})
	e.open(0)

	hv, err := e.g.HostState(e.ctx, e.sid)
	require.NoError(t, err)
	require.NotNil(t, hv.NextSlide)
	require.Equal(t, e.slides[0].ID, hv.NextSlide.ID)

	e.must(ActionShowSlide)
	require.Equal(t, models.StatusSlideShown, e.session().Status)
	dv, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.NotNil(t, dv.Slide)
	require.Equal(t, "Slayt 0", dv.Slide.Title["tr"])
	pv, pj := publicJSON(t, e, AudiencePlay, 0)
	require.Nil(t, pv.Slide)
	require.False(t, strings.Contains(pj, "Slayt"), "play slayt içeriği almaz")
	_, err = e.act(ActionShowSlide)
	require.ErrorIs(t, err, ErrNoSlidesLeft, "baştaki tek slayt gösterildi")

	e.must(ActionShowQuestion)
	require.Nil(t, e.session().CurrentSlideID, "soru açılınca slayt kapanır")
	dv, _ = publicJSON(t, e, AudienceDisplay, 0)
	require.EqualValues(t, 1, dv.Ordinal)
	require.Nil(t, dv.Slide)

	e.must(ActionStartTimer)
	e.must(ActionClose)
	e.must(ActionReveal)
	require.NoError(t, e.db.Exec(`UPDATE game_slides SET video_id = 'dQw4w9WgXcQ', video_autoplay = true WHERE id = ?`, e.slides[1].ID).Error)
	e.must(ActionShowSlide)
	require.Equal(t, e.slides[1].ID, *e.session().CurrentSlideID)
	require.True(t, e.session().VideoPlaying, "otomatik oynatmalı slayt videosu başlar")
	dv, _ = publicJSON(t, e, AudienceDisplay, 0)
	require.NotNil(t, dv.Slide.Video)
	require.True(t, dv.Slide.Video.Playing)
	e.must(ActionSetVideoPlaying, func(r *ActionRequest) { r.Playing = ptr(false) })
	require.False(t, e.session().VideoPlaying)

	e.must(ActionShowSlide)
	require.Equal(t, e.slides[2].ID, *e.session().CurrentSlideID)
	_, err = e.act(ActionSetVideoPlaying)
	require.ErrorIs(t, err, ErrNoVideo, "videosuz slayt")
	hv, err = e.g.HostState(e.ctx, e.sid)
	require.NoError(t, err)
	require.Nil(t, hv.NextSlide)
	require.NotNil(t, hv.Slide)

	// Belirli slayt yeniden gösterilebilir; başka etabın slaytı bulunamaz sayılır.
	e.must(ActionShowSlide, func(r *ActionRequest) { r.SlideID = &e.slides[0].ID })
	require.Equal(t, e.slides[0].ID, *e.session().CurrentSlideID)
	e.must(ActionShowQuestion)
	dv, _ = publicJSON(t, e, AudienceDisplay, 0)
	require.EqualValues(t, 2, dv.Ordinal, "slaytlar soru numarasını kaydırmaz")
}
