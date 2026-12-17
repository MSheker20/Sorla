package services

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/MSheker20/Sorla/backend/internal/models"
)

// TestZoom: host metni ya da medyayı büyütür; medyasız soruda media reddedilir; yeni soru sıfırlar;
// büyütme ve soru boyutu yalnız display görünümündedir (play soru içeriği almaz, PC §5.1).
func TestZoom(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	require.NoError(t, e.db.Exec(`UPDATE game_questions SET video_id = 'dQw4w9WgXcQ', text_size = 'huge' WHERE id = ?`, e.qs[0][0].ID).Error)
	e.must(ActionShowQuestion)
	require.Equal(t, models.ZoomNone, e.session().Zoom)

	e.must(ActionSetZoom, func(r *ActionRequest) { r.Zoom = models.ZoomMedia })
	require.Equal(t, models.ZoomMedia, e.session().Zoom)
	dv, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.Equal(t, models.ZoomMedia, dv.Question.Zoom)
	require.Equal(t, "huge", dv.Question.TextSize)
	_, pj := publicJSON(t, e, AudiencePlay, 0)
	require.False(t, strings.Contains(pj, `"zoom"`) || strings.Contains(pj, `"text_size"`), "play büyütme/boyut almaz")

	e.must(ActionStartTimer)
	require.Equal(t, models.ZoomNone, e.session().Zoom, "süre başlayınca büyütme kapanır")
	e.must(ActionSetZoom, func(r *ActionRequest) { r.Zoom = models.ZoomText })
	require.Equal(t, models.ZoomText, e.session().Zoom)
	_, err := e.act(ActionSetZoom, func(r *ActionRequest) { r.Zoom = "big" })
	require.ErrorIs(t, err, ErrValidation)

	e.must(ActionReveal)
	e.must(ActionShowQuestion)
	require.Equal(t, models.ZoomNone, e.session().Zoom, "yeni soru büyütmeyi kapatır")
	_, err = e.act(ActionSetZoom, func(r *ActionRequest) { r.Zoom = models.ZoomMedia })
	require.ErrorIs(t, err, ErrNoMedia)
}

// TestZoomSlide: ara slaytta yalnız medya büyütülür; display slayt görünümünde zoom vardır.
func TestZoomSlide(t *testing.T) {
	e := newEnv(t, envOpts{slides: true})
	e.open(0)
	e.must(ActionShowSlide)
	_, err := e.act(ActionSetZoom, func(r *ActionRequest) { r.Zoom = models.ZoomText })
	require.ErrorIs(t, err, ErrValidation)
	require.NoError(t, e.db.Exec(`UPDATE game_slides SET video_id = 'dQw4w9WgXcQ' WHERE game_id = ?`, e.game.ID).Error)
	e.must(ActionSetZoom, func(r *ActionRequest) { r.Zoom = models.ZoomMedia })
	dv, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.Equal(t, models.ZoomMedia, dv.Slide.Zoom)
}
