package services

import (
	"context"
	"errors"
	"sync"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type contentRecorder struct {
	mu  sync.Mutex
	ids []uuid.UUID
}

func (c *contentRecorder) ContentChanged(id uuid.UUID) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.ids = append(c.ids, id)
}

func (c *contentRecorder) got() []uuid.UUID {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]uuid.UUID(nil), c.ids...)
}

var okColors = ThemeColors{Background: "#F5F0E1", Surface: "#EAE4D2", Text: "#1A1A1A", Primary: "#B3361B", OnPrimary: "#FFFFFF", Accent: "#B3361B"}

func themeMedia(t *testing.T, kind string) uuid.UUID {
	t.Helper()
	m := models.MediaAsset{Kind: kind, Mime: "x/y", StorageKey: randHex(32), SizeBytes: 1, SHA256: randHex(64), OriginalName: "x"}
	require.NoError(t, testStore.DB().Create(&m).Error)
	return m.ID
}

func newThemeName() string { return "tema-" + randHex(8) }

func TestPatchThemeNotifiesOnlyLiveCompetitions(t *testing.T) {
	ctx := context.Background()
	rec := &contentRecorder{}
	s := NewStudio(StudioOptions{Store: testStore, Notifier: rec})
	th, err := s.CreateTheme(ctx, ThemeInput{Name: newThemeName(), Colors: okColors})
	require.NoError(t, err)

	mk := func(status string) models.Competition {
		c := models.Competition{Title: models.LocalizedText{"tr": "Y"}, Status: status, ContentLocales: models.StringArray{"tr"},
			DefaultLocale: "tr", AnswerMode: models.ModePlayers, PlayersEnabled: true, ThemeID: &th.Theme.ID}
		require.NoError(t, testStore.DB().Create(&c).Error)
		return c
	}
	live, ready := mk(models.CompetitionLive), mk(models.CompetitionReady)
	other := models.Competition{Title: models.LocalizedText{"tr": "Y"}, Status: models.CompetitionLive, ContentLocales: models.StringArray{"tr"},
		DefaultLocale: "tr", AnswerMode: models.ModePlayers, PlayersEnabled: true}
	require.NoError(t, testStore.DB().Create(&other).Error)

	name := newThemeName()
	_, err = s.PatchTheme(ctx, th.Theme.ID, ThemePatch{Name: &name})
	require.NoError(t, err)
	assert.Equal(t, []uuid.UUID{live.ID}, rec.got(), "yalnızca temayı kullanan live yarışmaya changed gider")

	// Başarısız güncelleme bildirim üretmez.
	bad := ThemeColors{Background: "#ffffff", Surface: "#ffffff", Text: "#ffffff", Primary: "#ffffff", OnPrimary: "#ffffff", Accent: "#ffffff"}
	_, err = s.PatchTheme(ctx, th.Theme.ID, ThemePatch{Colors: &bad})
	require.ErrorIs(t, err, ErrThemeContrastTooLow)
	assert.Len(t, rec.got(), 1)
	_ = ready
}

func TestThemeAssetsValidationAndReplace(t *testing.T) {
	ctx := context.Background()
	s := NewStudio(StudioOptions{Store: testStore})
	img, snd, fnt := themeMedia(t, "image"), themeMedia(t, "audio"), themeMedia(t, "font")

	_, err := s.CreateTheme(ctx, ThemeInput{Name: newThemeName(), Colors: okColors, Assets: map[string]uuid.UUID{"logo": snd}})
	assert.ErrorIs(t, err, ErrAssetKindMismatch)
	_, err = s.CreateTheme(ctx, ThemeInput{Name: newThemeName(), Colors: okColors, Assets: map[string]uuid.UUID{"sound_join": img}})
	assert.ErrorIs(t, err, ErrAssetKindMismatch)
	_, err = s.CreateTheme(ctx, ThemeInput{Name: newThemeName(), Colors: okColors, Assets: map[string]uuid.UUID{"font_bold": img}})
	assert.ErrorIs(t, err, ErrAssetKindMismatch)
	_, err = s.CreateTheme(ctx, ThemeInput{Name: newThemeName(), Colors: okColors, Assets: map[string]uuid.UUID{"logo": uuid.New()}})
	assert.ErrorIs(t, err, ErrValidation, "olmayan medya")
	_, err = s.CreateTheme(ctx, ThemeInput{Name: newThemeName(), Colors: okColors, Assets: map[string]uuid.UUID{"video": img}})
	assert.ErrorIs(t, err, ErrValidation, "bilinmeyen slot")
	_, err = s.CreateTheme(ctx, ThemeInput{Name: newThemeName(), Colors: okColors, FontFamily: "custom"})
	assert.ErrorIs(t, err, ErrValidation, "custom için font_regular zorunlu")

	th, err := s.CreateTheme(ctx, ThemeInput{Name: newThemeName(), Colors: okColors, FontFamily: "custom",
		Assets: map[string]uuid.UUID{"font_regular": fnt, "logo": img, "sound_tick_end": snd}})
	require.NoError(t, err)
	assert.Len(t, th.Assets, 3)
	assert.Contains(t, th.Assets["logo"].URL, "/uploads/")

	// font_regular'ı kaldıran varlık kümesi custom ile birlikte reddedilir; hiçbir şey değişmez.
	_, err = s.PatchTheme(ctx, th.Theme.ID, ThemePatch{Assets: map[string]uuid.UUID{"logo": img}})
	assert.ErrorIs(t, err, ErrValidation)
	// custom'dan system'e geçip font_regular'ı bırakmak serbesttir.
	sys := "system"
	got, err := s.PatchTheme(ctx, th.Theme.ID, ThemePatch{FontFamily: &sys, Assets: map[string]uuid.UUID{"logo": img}})
	require.NoError(t, err)
	assert.Len(t, got.Assets, 1)
	assert.Equal(t, "system", got.Theme.FontFamily)
	// Varlık göndermeyen PATCH mevcut varlıkları korur; boş harita temizler.
	n := newThemeName()
	got, err = s.PatchTheme(ctx, th.Theme.ID, ThemePatch{Name: &n})
	require.NoError(t, err)
	assert.Len(t, got.Assets, 1)
	got, err = s.PatchTheme(ctx, th.Theme.ID, ThemePatch{Assets: map[string]uuid.UUID{}})
	require.NoError(t, err)
	assert.Empty(t, got.Assets)
}

func TestThemeNameUniqueAndDelete(t *testing.T) {
	ctx := context.Background()
	s := NewStudio(StudioOptions{Store: testStore})
	name := newThemeName()
	a, err := s.CreateTheme(ctx, ThemeInput{Name: name, Colors: okColors})
	require.NoError(t, err)
	_, err = s.CreateTheme(ctx, ThemeInput{Name: "  " + name + " ", Colors: okColors})
	assert.ErrorIs(t, err, ErrThemeNameTaken)
	b, err := s.CreateTheme(ctx, ThemeInput{Name: newThemeName(), Colors: okColors})
	require.NoError(t, err)
	dup := name
	_, err = s.PatchTheme(ctx, b.Theme.ID, ThemePatch{Name: &dup})
	assert.ErrorIs(t, err, ErrThemeNameTaken)

	// Kullanımdaki tema (her durumda) silinemez; sayı döner. Kullanım kalkınca silinir.
	c := models.Competition{Title: models.LocalizedText{"tr": "Y"}, Status: models.CompetitionDraft, ContentLocales: models.StringArray{"tr"},
		DefaultLocale: "tr", AnswerMode: models.ModePlayers, PlayersEnabled: true, ThemeID: &a.Theme.ID}
	require.NoError(t, testStore.DB().Create(&c).Error)
	err = s.DeleteTheme(ctx, a.Theme.ID)
	var inUse *ThemeInUseError
	require.True(t, errors.As(err, &inUse))
	assert.Equal(t, 1, inUse.UsageCount)
	assert.Equal(t, "theme_in_use", Code(err))

	require.NoError(t, testStore.DB().Model(&models.Competition{}).Where("id = ?", c.ID).Update("theme_id", nil).Error)
	require.NoError(t, s.DeleteTheme(ctx, a.Theme.ID))
	_, err = s.GetTheme(ctx, a.Theme.ID)
	assert.ErrorIs(t, err, ErrNotFound)
	assert.ErrorIs(t, s.DeleteTheme(ctx, a.Theme.ID), ErrNotFound)
}

func TestThemeContrastRules(t *testing.T) {
	t.Parallel()
	c := okColors
	require.NoError(t, mustNormalize(t, c).CheckContrast())

	cases := []struct {
		name  string
		mut   func(*ThemeColors)
		rules []string
	}{
		{"S1: text/background", func(c *ThemeColors) { c.Text = "#777777"; c.Background = "#ffffff"; c.Surface = "#808080" }, []string{"S1", "S2"}},
		{"S2: text/surface", func(c *ThemeColors) { c.Surface = "#555555" }, []string{"S2"}},
		{"S3: on_primary/primary", func(c *ThemeColors) { c.OnPrimary = "#cccccc"; c.Primary = "#dddddd" }, []string{"S3"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			col := okColors
			tc.mut(&col)
			err := mustNormalize(t, col).CheckContrast()
			var ce *ThemeContrastError
			require.True(t, errors.As(err, &ce), "%v", err)
			var rules []string
			for _, f := range ce.Failures {
				rules = append(rules, f.Rule)
				assert.Less(t, f.Ratio, 4.5)
				assert.Equal(t, 4.5, f.Min)
			}
			assert.Equal(t, tc.rules, rules)
		})
	}
	// Tam eşik (4.5 ve üstü) kabul: #767676 beyaz üstünde 4.54.
	edge := okColors
	edge.Text, edge.Background, edge.Surface = "#767676", "#ffffff", "#ffffff"
	require.NoError(t, mustNormalize(t, edge).CheckContrast())
	// Kenar: 4.4781 (#777777) reddedilir.
	edge.Text = "#777777"
	require.Error(t, mustNormalize(t, edge).CheckContrast())
}

func mustNormalize(t *testing.T, c ThemeColors) ThemeColors {
	t.Helper()
	n, err := c.normalize()
	require.NoError(t, err)
	return n
}

func TestThemeColorsNormalizeRejectsBadHex(t *testing.T) {
	t.Parallel()
	for _, bad := range []string{"", "fff", "#fff", "#12345g", "#1234567", "red", " #112233"} {
		c := okColors
		c.Accent = bad
		_, err := c.normalize()
		assert.ErrorIs(t, err, ErrValidation, bad)
	}
	c := okColors
	got, err := c.normalize()
	require.NoError(t, err)
	assert.Equal(t, "#f5f0e1", got.Background, "kayıtta küçük harf")
}
