package controllers_test

import (
	"net/http"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// TestContentLocaleFlow: host set_locale display dilini belirler; play ?lang= ile kendi dilini seçer,
// lang verilmezse oturum dili kullanılır; content_locales dışındaki dil yok sayılır (PC §8.10, §10.3).
func TestContentLocaleFlow(t *testing.T) {
	w := newWorld(t)
	host := w.hostLogin()
	display := w.displayKey(host)
	p := w.join(0)
	g := w.startGame(host)
	g.act("show_question", nil)

	text := func(st obj) obj { return st["question"].(obj)["text"].(obj) }
	disp := data(t, w.call(http.MethodGet, "/display/state", display, nil), http.StatusOK)
	assert.Equal(t, "tr", disp["session"].(obj)["content_locale"])
	assert.Equal(t, "tr", text(disp)["locale"])

	// content_locales dışındaki dil play isteğinde yok sayılır (metin kayıtta dursa bile).
	setLocales := func(l ...string) {
		require.NoError(t, testDB.Model(&models.Competition{}).Where("id = ?", w.comp.ID).
			Update("content_locales", models.StringArray(l)).Error)
	}
	setLocales("tr")
	play := data(t, w.call(http.MethodGet, "/play/state?lang=en", p, nil), http.StatusOK)
	assert.Equal(t, "tr", text(play)["locale"])
	assert.Equal(t, []any{"tr"}, play["available_locales"])
	setLocales("tr", "en")

	st := g.act("set_locale", obj{"locale": "en"})
	assert.Equal(t, "en", st["session"].(obj)["content_locale"])
	disp = data(t, w.call(http.MethodGet, "/display/state", display, nil), http.StatusOK)
	assert.Equal(t, "en", disp["session"].(obj)["content_locale"])
	assert.Equal(t, obj{"text": "QUESTION-TEXT-1", "locale": "en"}, text(disp))

	play = data(t, w.call(http.MethodGet, "/play/state", p, nil), http.StatusOK)
	assert.Equal(t, "en", text(play)["locale"], "lang yok: oturum dili")
	play = data(t, w.call(http.MethodGet, "/play/state?lang=tr", p, nil), http.StatusOK)
	assert.Equal(t, "tr", text(play)["locale"], "play kendi dilini seçer")
	assert.Equal(t, "en", play["session"].(obj)["content_locale"], "play'in seçimi oturum dilini değiştirmez")
	disp = data(t, w.call(http.MethodGet, "/display/state", display, nil), http.StatusOK)
	assert.Equal(t, "en", text(disp)["locale"], "display play'in seçiminden etkilenmez")

}
