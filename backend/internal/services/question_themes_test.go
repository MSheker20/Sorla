package services

import (
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func (se *studioEnv) newTheme() uuid.UUID {
	se.t.Helper()
	th, err := se.studio.CreateTheme(se.ctx, testOwner, ThemeInput{Name: newThemeName(), Colors: okColors})
	require.NoError(se.t, err)
	return th.Theme.ID
}

func (se *studioEnv) questionThemes() []*uuid.UUID {
	se.t.Helper()
	vs, err := se.studio.ListQuestions(se.ctx, se.quiz)
	require.NoError(se.t, err)
	out := make([]*uuid.UUID, len(vs))
	for i, v := range vs {
		out[i] = v.Question.ThemeID
	}
	return out
}

func (se *studioEnv) setThemes(ids []uuid.UUID, th *uuid.UUID) error {
	items := make([]QuestionValues, len(ids))
	for i, id := range ids {
		items[i] = QuestionValues{ID: id, ThemeID: Opt[*uuid.UUID]{Set: true, Val: th}}
	}
	_, err := se.studio.SetQuestionValues(se.ctx, se.quiz, items)
	return err
}

func TestSetQuestionThemes(t *testing.T) {
	se := newStudioEnv(t, 3, 0)
	th := se.newTheme()
	ids := []uuid.UUID{se.qs[1].Question.ID, se.qs[2].Question.ID}
	err := se.setThemes(ids, &th)
	require.NoError(t, err)
	assert.Equal(t, []*uuid.UUID{nil, &th, &th}, se.questionThemes())

	// Otomatik kayıt (PUT) temaya dokunmaz; çoğaltma ve taşıma temayı götürür.
	_, err = se.studio.UpdateQuestion(se.ctx, ids[0], mcq("Yeni", 0, 3))
	require.NoError(t, err)
	_, err = se.studio.DuplicateQuestion(se.ctx, ids[0])
	require.NoError(t, err)
	assert.Equal(t, []*uuid.UUID{nil, &th, &th, &th}, se.questionThemes())

	// Aynı quiz kaç sorusunda kullanırsa kullansın bir kullanım sayılır ve silmeyi engeller.
	got, err := se.studio.GetTheme(se.ctx, th)
	require.NoError(t, err)
	assert.Equal(t, 1, got.UsageCount)
	var inUse *ThemeInUseError
	require.ErrorAs(t, se.studio.DeleteTheme(se.ctx, th), &inUse)

	// Reddedilen istek hiçbir şeyi değiştirmez: yabancı soru, bilinmeyen/başkasının teması, boş ve yinelenen liste.
	other := newStudioEnv(t, 1, 0)
	stranger := models.User{Email: "qt-" + randHex(6) + "@x.test", Name: "x", PasswordHash: "x", TokenVersion: 1}
	require.NoError(t, testStore.DB().Create(&stranger).Error)
	foreign, err := se.studio.CreateTheme(se.ctx, stranger.ID, ThemeInput{Name: newThemeName(), Colors: okColors})
	require.NoError(t, err)
	missing := uuid.New()
	for name, c := range map[string]struct {
		ids   []uuid.UUID
		theme *uuid.UUID
	}{
		"başka quiz":       {[]uuid.UUID{ids[0], other.qs[0].Question.ID}, nil},
		"bilinmeyen tema":  {ids, &missing},
		"başkasının tema":  {ids, &foreign.Theme.ID},
		"boş liste":        {nil, nil},
		"yinelenen kimlik": {[]uuid.UUID{ids[0], ids[0]}, nil},
	} {
		require.ErrorIs(t, se.setThemes(c.ids, c.theme), ErrValidation, name)
	}
	assert.Equal(t, []*uuid.UUID{nil, &th, &th, &th}, se.questionThemes())

	require.NoError(t, se.setThemes(ids, nil))
	assert.Equal(t, []*uuid.UUID{nil, nil, &th, nil}, se.questionThemes())
}

func TestQuestionThemesCopiedToQuickGameOnly(t *testing.T) {
	se := newStudioEnv(t, 2, 2)
	th := se.newTheme()
	err := se.setThemes([]uuid.UUID{se.qs[1].Question.ID}, &th)
	require.NoError(t, err)
	missing := uuid.New()
	_, err = se.studio.CreateSlide(se.ctx, se.quiz, SlideInput{Title: tx("Ara", "Break"), ThemeID: &missing})
	require.ErrorIs(t, err, ErrValidation)
	sl, err := se.studio.CreateSlide(se.ctx, se.quiz, SlideInput{Title: tx("Ara", "Break"), ThemeID: &th})
	require.NoError(t, err)
	assert.Equal(t, &th, sl.ThemeID)
	slideTheme := func(game uuid.UUID) *uuid.UUID {
		var gs models.GameSlide
		require.NoError(t, testStore.DB().Where("game_id = ?", game).Take(&gs).Error)
		return gs.ThemeID
	}
	copied := func(game uuid.UUID) []*uuid.UUID {
		var gqs []models.GameQuestion
		require.NoError(t, testStore.DB().Where("game_id = ?", game).Order("position").Find(&gqs).Error)
		require.Len(t, gqs, 2)
		return []*uuid.UUID{gqs[0].ThemeID, gqs[1].ThemeID}
	}
	quick := se.quick().Game.ID
	assert.Equal(t, []*uuid.UUID{nil, &th}, copied(quick))
	assert.Equal(t, &th, slideTheme(quick))
	contest := se.open(OpenGameInput{}).Game.ID
	assert.Equal(t, []*uuid.UUID{nil, nil}, copied(contest), "yarışmada soru temaları yok sayılır")
	assert.Nil(t, slideTheme(contest), "slayt temaları da")

	// Tema düzenlenince onu yalnız bir sorusunda kullanan açık oyun da haber alır.
	name := newThemeName()
	_, err = se.studio.PatchTheme(se.ctx, th, ThemePatch{Name: &name})
	require.NoError(t, err)
	assert.Equal(t, []uuid.UUID{quick}, se.rev.snapshot(&se.rev.content))
}

func TestQuestionThemeInStates(t *testing.T) {
	th := models.Theme{Name: "t-" + randHex(8), Colors: models.JSON(`{"bg":"#000"}`), FontFamily: "system"}
	require.NoError(t, testStore.DB().Create(&th).Error)
	for status := range statusPaths {
		e := newEnv(t, envOpts{slides: true})
		require.NoError(t, e.db.Model(&models.GameQuestion{}).Where("game_id = ?", e.game.ID).Update("theme_id", th.ID).Error)
		// Baş slaytı ilk sorudan önce gösterilmiş say: yollar doğrudan soruyla başlar.
		require.NoError(t, e.db.Delete(&models.GameSlide{}, "id = ?", e.slides[0].ID).Error)
		e.driveTo(status)
		for _, aud := range []Audience{AudienceDisplay, AudiencePlay} {
			v, err := e.g.PublicState(e.ctx, PublicViewRequest{SessionID: e.sid, Audience: aud, TeamID: e.teams[0].ID, Locale: "tr"})
			require.NoError(t, err)
			switch status {
			case models.StatusLobby, models.StatusStageResults, models.StatusFinished, models.StatusAborted, models.StatusSlideShown:
				assert.Nil(t, v.ThemeID, status)
			default:
				require.NotNil(t, v.ThemeID, status)
				d, err := e.g.Directory(e.ctx, e.game.ID, uuid.Nil, false, v.ThemeID)
				require.NoError(t, err)
				require.NotNil(t, d.Theme, status)
			}
			if status == models.StatusSlideShown { // slaytta önceki sorunun değil, slaydın kendi teması
				require.NoError(t, e.db.Model(&models.GameSlide{}).Where("game_id = ?", e.game.ID).Update("theme_id", th.ID).Error)
				v, err = e.g.PublicState(e.ctx, PublicViewRequest{SessionID: e.sid, Audience: aud, TeamID: e.teams[0].ID, Locale: "tr"})
				require.NoError(t, err)
				assert.Equal(t, &th.ID, v.ThemeID)
				require.NoError(t, e.db.Model(&models.GameSlide{}).Where("game_id = ?", e.game.ID).Update("theme_id", nil).Error)
			}
		}
	}
}
