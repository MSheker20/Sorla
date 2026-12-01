package services

import (
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/require"
)

func localeView(t *testing.T, e *env, aud Audience, lang string) *PublicView {
	t.Helper()
	v, err := e.g.PublicState(e.ctx, PublicViewRequest{SessionID: e.sid, Audience: aud, TeamID: e.teams[0].ID, Locale: lang})
	require.NoError(t, err)
	return v
}

// TestPublicViewPlayLocale: play ?lang= yalnızca content_locales içinden kabul edilir (PC §10.3);
// display her zaman oturum dilini kullanır; eksik çeviri varsayılan dile düşer ve locale bunu söyler (PC §3.1).
func TestPublicViewPlayLocale(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	e.must(ActionShowQuestion)

	pv := localeView(t, e, AudiencePlay, "en")
	require.Equal(t, "en", pv.Locale)
	require.Equal(t, ResolvedText{Text: "Question 0-0", Locale: "en"}, pv.Question.Text)
	require.Equal(t, ResolvedText{Text: "Şık 0", Locale: "tr"}, pv.Question.Options[0].Text, "en yok: varsayılan dile düşer")
	require.Equal(t, ResolvedText{Text: "Etap 0", Locale: "tr"}, pv.Stage.Name)

	dv := localeView(t, e, AudienceDisplay, "en")
	require.Equal(t, "tr", dv.Locale, "display istek dilini yok sayar")
	require.Equal(t, ResolvedText{Text: "Soru 0-0", Locale: "tr"}, dv.Question.Text)

	none := localeView(t, e, AudiencePlay, "")
	require.Equal(t, "tr", none.Locale, "lang yoksa oturum dili")

	// en içerik dili değilse play isteği yok sayılır (metin kayıtta dursa bile).
	require.NoError(t, e.db.Model(&models.Competition{}).Where("id = ?", e.comp.ID).
		Update("content_locales", models.StringArray{"tr"}).Error)
	pv = localeView(t, e, AudiencePlay, "en")
	require.Equal(t, "tr", pv.Locale)
	require.Equal(t, ResolvedText{Text: "Soru 0-0", Locale: "tr"}, pv.Question.Text)
}

// TestPublicViewFallbackOrder: istenen dil ve varsayılan dil boşsa sabit sıradaki (tr, en) ilk dolu dile düşer.
func TestPublicViewFallbackOrder(t *testing.T) {
	e := newEnv(t, envOpts{})
	op := e.opts[e.qs[0][0].ID][1]
	require.NoError(t, e.db.Model(&models.Option{}).Where("id = ?", op.ID).
		Update("text", models.LocalizedText{"en": "Only EN"}).Error)
	e.open(0)
	e.must(ActionShowQuestion)

	pv := localeView(t, e, AudiencePlay, "tr")
	require.Equal(t, ResolvedText{Text: "Only EN", Locale: "en"}, pv.Question.Options[1].Text)
	dv := localeView(t, e, AudienceDisplay, "")
	require.Equal(t, ResolvedText{Text: "Only EN", Locale: "en"}, dv.Question.Options[1].Text)
}
