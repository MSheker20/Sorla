package dto

import (
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/assert"
)

// TestPlayStateTeamNamesFollowPlayLocale: grup adları play'in seçtiği dile (PublicView.Locale) çözülür;
// eksik çeviride varsayılan dile düşer (PC §3.1, §10.3).
func TestPlayStateTeamNamesFollowPlayLocale(t *testing.T) {
	f := newFixture()
	v := publicView(f, models.StatusScoreboard)
	v.ContentLocale = "tr"
	v.Locale = "en"
	ps := NewPlayState(PlayInput{View: v, Dir: f.dir, Self: f.dir.Teams[0], Media: f.media, TeamID: f.team1})
	assert.Equal(t, Text{Text: "One", Locale: "en"}, ps.Team.Name)
	assert.Equal(t, Text{Text: "One", Locale: "en"}, ps.Scoreboard[0].Name)
	assert.Equal(t, Text{Text: "İki", Locale: "tr"}, ps.Scoreboard[1].Name, "en yok: varsayılan dile düşer")
	assert.Equal(t, "tr", ps.Session.ContentLocale, "oturum dili değişmez")
}

// TestPlayStateNoSessionLang: oturum yokken lang yalnızca content_locales içindeyse uygulanır.
func TestPlayStateNoSessionLang(t *testing.T) {
	f := newFixture()
	self := f.dir.Teams[0]
	en := NewPlayState(PlayInput{Now: time.Unix(1, 0), Dir: f.dir, Self: self, Lang: "en"})
	assert.Equal(t, Text{Text: "One", Locale: "en"}, en.Team.Name)

	f.dir.ContentLocales = []string{"tr"}
	ignored := NewPlayState(PlayInput{Now: time.Unix(1, 0), Dir: f.dir, Self: self, Lang: "en"})
	assert.Equal(t, Text{Text: "Bir", Locale: "tr"}, ignored.Team.Name)
}
