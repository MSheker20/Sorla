package controllers_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// PC §8.8: PIN ekranı herkese açıktır; tema (renkler, yazı tipi, görsel varlıklar) döner, sesler dönmez (S25).
func TestHostPublicInfoCarriesThemeWithoutSounds(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	rec := rw.call(http.MethodGet, "/host/competitions/"+rw.comp.ID.String()+"/public", "", nil)
	d := data(t, rec, http.StatusOK)
	assert.Equal(t, true, d["host_pin_set"])
	th, ok := d["theme"].(obj)
	require.True(t, ok, rec.Body.String())
	assert.Equal(t, "system", th["font_family"])
	assert.Equal(t, "#101010", th["colors"].(obj)["bg"])
	assets := th["assets"].(obj)
	assert.Contains(t, assets, "logo")
	assert.NotContains(t, assets, "sound_question")
	assert.NotContains(t, rec.Body.String(), rw.themeSnd)
	assert.NotContains(t, rec.Body.String(), rw.origName)
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
}
