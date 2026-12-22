package services

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/pkg/contrast"
	"github.com/google/uuid"
)

// Bu dosya tema yönetimidir (PC §3.4, §8.7). Sunucu temayı yalnızca doğrular; renk düzeltmez.

// Tema hata kodları.
var (
	ErrThemeNameTaken = newErr("theme_name_taken")
	ErrThemeInUse     = newErr("theme_in_use")
	// ErrThemeContrastTooLow ThemeContrastError'ın kararlı kodudur.
	ErrThemeContrastTooLow = newErr("theme_contrast_too_low")
)

// ThemeInUseError silinmek istenen temayı kullanan yarışma sayısını taşır (409 theme_in_use + usage_count).
type ThemeInUseError struct{ UsageCount int }

func (e *ThemeInUseError) Error() string { return ErrThemeInUse.Code }

// Unwrap errors.Is(err, ErrThemeInUse) ve Code eşlemesini sağlar.
func (e *ThemeInUseError) Unwrap() error { return ErrThemeInUse }

// ContrastFailure sağlanamayan bir kontrast eşiğidir (details gövdesi).
type ContrastFailure struct {
	Rule  string    `json:"rule"` // S1 | S2 | S3
	Pair  [2]string `json:"pair"` // ön plan, arka plan renk anahtarları
	Ratio float64   `json:"ratio"`
	Min   float64   `json:"min"`
}

// ThemeContrastError kontrast eşiğini geçemeyen çiftleri taşır (400 theme_contrast_too_low + details).
type ThemeContrastError struct{ Failures []ContrastFailure }

func (e *ThemeContrastError) Error() string { return ErrThemeContrastTooLow.Code }

// Unwrap errors.Is(err, ErrThemeContrastTooLow) ve Code eşlemesini sağlar.
func (e *ThemeContrastError) Unwrap() error { return ErrThemeContrastTooLow }

const (
	// MinThemeContrast sunucuda zorunlu üç eşiğin ortak alt sınırıdır (PC §3.4: S1, S2, S3).
	MinThemeContrast  = 4.5
	maxThemeNameRunes = 80
	// maxThemes liste üst sınırıdır (tema kütüphanesi küçüktür).
	maxThemes = 500

	fontSystem   = "system"
	fontSystemUI = "system_ui"
	fontCustom   = "custom"
	// fontTheme yalnız soruda geçerlidir: temanın yazı tipi.
	fontTheme = "theme"

	assetFontRegular = "font_regular"
)

// themeAssetKinds ThemeAsset.kind değerleri ve beklenen medya türleridir (PC §3.4).
var themeAssetKinds = map[string]string{
	"logo": "image", "background_image": "image", "font_regular": "font", "font_bold": "font",
	"sound_join": "audio", "sound_question": "audio", "sound_start": "audio", "sound_tick": "audio",
	"sound_tick_end": "audio", "sound_lock": "audio", "sound_answer": "audio", "sound_correct": "audio",
	"sound_wrong": "audio", "sound_board": "audio", "sound_stage": "audio", "sound_final": "audio",
	"sound_offline": "audio",
}

// ThemeColors altı renk anahtarıdır (tümü zorunlu; bilinmeyen anahtar JSON çözümünde reddedilir).
type ThemeColors struct {
	Background string `json:"background"`
	Surface    string `json:"surface"`
	Text       string `json:"text"`
	Primary    string `json:"primary"`
	OnPrimary  string `json:"on_primary"`
	Accent     string `json:"accent"`
}

// ThemeInput POST /themes gövdesidir.
type ThemeInput struct {
	Name       string               `json:"name"`
	Colors     ThemeColors          `json:"colors"`
	FontFamily string               `json:"font_family"`
	Style      string               `json:"style"`
	Assets     map[string]uuid.UUID `json:"assets"`
}

// ThemePatch PATCH /themes/:id gövdesidir. Gönderilen alan olduğu gibi değiştirir: `colors` altı
// anahtarın tamamını, `assets` tam kümeyi içerir ({} tüm varlıkları kaldırır); gönderilmeyen alan değişmez.
type ThemePatch struct {
	Name       *string              `json:"name"`
	Colors     *ThemeColors         `json:"colors"`
	FontFamily *string              `json:"font_family"`
	Style      *string              `json:"style"`
	Assets     map[string]uuid.UUID `json:"assets"`
}

// ThemeAssetRef bir tema varlığının medya kimliği ve URL'sidir.
type ThemeAssetRef struct {
	MediaID uuid.UUID `json:"media_id"`
	URL     string    `json:"url"`
}

// ThemeView tema, varlıkları ve kullanan yarışma sayısıdır (yalnızca admin yanıtları).
type ThemeView struct {
	Theme      models.Theme
	Assets     map[string]ThemeAssetRef
	UsageCount int
}

// normalize renkleri doğrular ve küçük harfe çevirir.
func (c ThemeColors) normalize() (ThemeColors, error) {
	fields := []*string{&c.Background, &c.Surface, &c.Text, &c.Primary, &c.OnPrimary, &c.Accent}
	for _, f := range fields {
		if _, err := contrast.ParseHex(*f); err != nil {
			return c, ErrValidation
		}
		*f = strings.ToLower(*f)
	}
	return c, nil
}

// CheckContrast PC §3.4'teki üç zorunlu eşiği denetler: S1 text/background, S2 text/surface,
// S3 on_primary/primary (hepsi ≥ 4.5). Renkler normalize edilmiş olmalıdır.
func (c ThemeColors) CheckContrast() error {
	rules := []struct{ rule, fg, bg, fgKey, bgKey string }{
		{"S1", c.Text, c.Background, "text", "background"},
		{"S2", c.Text, c.Surface, "text", "surface"},
		{"S3", c.OnPrimary, c.Primary, "on_primary", "primary"},
	}
	var fails []ContrastFailure
	for _, r := range rules {
		ratio, err := contrast.Ratio(r.fg, r.bg)
		if err != nil {
			return ErrValidation
		}
		if ratio < MinThemeContrast {
			fails = append(fails, ContrastFailure{Rule: r.rule, Pair: [2]string{r.fgKey, r.bgKey},
				Ratio: contrast.Round2(ratio), Min: MinThemeContrast})
		}
	}
	if len(fails) > 0 {
		return &ThemeContrastError{Failures: fails}
	}
	return nil
}

// presetFonts temada da soruda da seçilebilen hazır yazı tipleridir (DESIGN §3.2).
var presetFonts = map[string]bool{"nunito": true, "lexend": true, "lora": true, "fredoka": true}

func validThemeFont(f string) bool {
	return f == fontSystem || f == fontSystemUI || f == fontCustom || presetFonts[f]
}

func normalizeThemeName(s string) (string, error) {
	s = strings.TrimSpace(s)
	if s == "" || !utf8.ValidString(s) || utf8.RuneCountInString(s) > maxThemeNameRunes {
		return "", ErrValidation
	}
	for _, r := range s {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
			return "", ErrValidation
		}
	}
	return s, nil
}

// themeAssetChecks anahtarları (sıralı, deterministik) ve `custom` için font_regular'ı denetler.
func themeAssetChecks(font string, assets map[string]uuid.UUID) ([]assetCheck, error) {
	keys := make([]string, 0, len(assets))
	for k := range assets {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	checks := make([]assetCheck, 0, len(keys))
	for _, kind := range keys {
		id := assets[kind]
		want, ok := themeAssetKinds[kind]
		if !ok || id == uuid.Nil {
			return nil, ErrValidation
		}
		checks = append(checks, assetCheck{id: &id, kind: want})
	}
	if font == fontCustom {
		if _, ok := assets[assetFontRegular]; !ok {
			return nil, ErrValidation
		}
	}
	return checks, nil
}

// themeValidation PC §3.4 sırasını uygular: biçim + olmayan medya (validation_failed) →
// kontrast (theme_contrast_too_low) → medya türü (asset_kind_mismatch). colors nil ise kontrast atlanır.
func themeValidation(r *repository.Repo, owner uuid.UUID, font string, assets map[string]uuid.UUID, colors *ThemeColors) error {
	var checks []assetCheck
	var kinds map[uuid.UUID]string
	if assets != nil {
		var err error
		if checks, err = themeAssetChecks(font, assets); err != nil {
			return err
		}
		if kinds, err = lookupAssetKinds(r, owner, checks); err != nil {
			return err
		}
		if err := assetsExist(kinds, checks); err != nil {
			return err
		}
	}
	if colors != nil {
		if err := colors.CheckContrast(); err != nil {
			return err
		}
	}
	return assetKindsMatch(kinds, checks)
}

// strongLook güçlü stilin (Sorla dışı) değişmez görünümüdür: sistem temasının rengi, yazı tipi ve sesleri.
type strongLook struct {
	raw    models.JSON
	colors ThemeColors
	font   string
	sounds map[string]uuid.UUID
}

func loadStrongLook(r *repository.Repo, style string) (*strongLook, error) {
	t, err := r.SystemThemeByStyle(style)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, ErrThemeStyleInvalid // sistem teması kurulmamış: stil kullanılamaz
	}
	if err != nil {
		return nil, err
	}
	l := &strongLook{raw: t.Colors, font: t.FontFamily, sounds: map[string]uuid.UUID{}}
	if err := json.Unmarshal(t.Colors, &l.colors); err != nil {
		return nil, fmt.Errorf("unmarshal theme colors: %w", err)
	}
	rows, err := r.ListThemeAssets(t.ID)
	if err != nil {
		return nil, err
	}
	for _, a := range rows {
		l.sounds[a.Kind] = a.MediaAssetID
	}
	return l, nil
}

// apply istekteki görünümü denetler (nil/boş = gönderilmedi) ve tam varlık kümesini döner: hesabın logosu
// ve kapak görseli + stilin sesleri. Farklı renk, yazı tipi ya da ses ErrThemeLocked. Bilinmeyen tür
// kümede kalır; themeValidation reddeder.
func (l *strongLook) apply(colors *ThemeColors, font string, assets map[string]uuid.UUID) (map[string]uuid.UUID, error) {
	if (colors != nil && *colors != l.colors) || (font != "" && font != l.font) {
		return nil, ErrThemeLocked
	}
	out := maps.Clone(l.sounds)
	for kind, id := range assets {
		if _, known := themeAssetKinds[kind]; known && !themeImageKind(kind) && l.sounds[kind] != id {
			return nil, ErrThemeLocked
		}
		out[kind] = id
	}
	return out, nil
}

func themeImageKind(kind string) bool { return themeAssetKinds[kind] == "image" }

func marshalColors(c ThemeColors) (models.JSON, error) {
	b, err := json.Marshal(c)
	if err != nil {
		return nil, fmt.Errorf("marshal theme colors: %w", err)
	}
	return models.JSON(b), nil
}

func themeAssetRows(themeID uuid.UUID, assets map[string]uuid.UUID) []models.ThemeAsset {
	kinds := make([]string, 0, len(assets))
	for k := range assets {
		kinds = append(kinds, k)
	}
	sort.Strings(kinds)
	rows := make([]models.ThemeAsset, 0, len(kinds))
	for _, k := range kinds {
		rows = append(rows, models.ThemeAsset{ThemeID: themeID, Kind: k, MediaAssetID: assets[k]})
	}
	return rows
}

// buildThemeViews temaları varlık URL'leri ve kullanım sayısıyla birleştirir.
func buildThemeViews(r *repository.Repo, themes []models.Theme) ([]ThemeView, error) {
	ids := make([]uuid.UUID, len(themes))
	for i, t := range themes {
		ids[i] = t.ID
	}
	rows, err := r.ThemeAssetsFor(ids)
	if err != nil {
		return nil, err
	}
	mediaIDs := make([]uuid.UUID, len(rows))
	for i, a := range rows {
		mediaIDs[i] = a.MediaAssetID
	}
	media, err := r.ListMediaAssets(mediaIDs)
	if err != nil {
		return nil, err
	}
	keys := make(map[uuid.UUID]string, len(media))
	for _, m := range media {
		keys[m.ID] = m.StorageKey
	}
	usage, err := r.ThemeUsageCounts(ids)
	if err != nil {
		return nil, err
	}
	byTheme := map[uuid.UUID]map[string]ThemeAssetRef{}
	for _, a := range rows {
		if byTheme[a.ThemeID] == nil {
			byTheme[a.ThemeID] = map[string]ThemeAssetRef{}
		}
		byTheme[a.ThemeID][a.Kind] = ThemeAssetRef{MediaID: a.MediaAssetID, URL: MediaURL(keys[a.MediaAssetID])}
	}
	out := make([]ThemeView, len(themes))
	for i, t := range themes {
		assets := byTheme[t.ID]
		if assets == nil {
			assets = map[string]ThemeAssetRef{}
		}
		out[i] = ThemeView{Theme: t, Assets: assets, UsageCount: usage[t.ID]}
	}
	return out, nil
}

// ListThemes owner'ın temalarını ve sistem temalarını döner.
func (s *Studio) ListThemes(ctx context.Context, owner uuid.UUID) ([]ThemeView, error) {
	r := s.store.Repo(ctx)
	themes, err := r.ListThemes(owner, maxThemes)
	if err != nil {
		return nil, err
	}
	return buildThemeViews(r, themes)
}

// GetTheme tek temayı döner.
func (s *Studio) GetTheme(ctx context.Context, id uuid.UUID) (*ThemeView, error) {
	r := s.store.Repo(ctx)
	t, err := r.FindTheme(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	vs, err := buildThemeViews(r, []models.Theme{*t})
	if err != nil {
		return nil, err
	}
	return &vs[0], nil
}

// CreateTheme temayı doğrulayıp oluşturur. Güçlü stilde renk, yazı tipi ve ses sistem temasından gelir (PC §3.4).
func (s *Studio) CreateTheme(ctx context.Context, owner uuid.UUID, in ThemeInput) (*ThemeView, error) {
	name, err := normalizeThemeName(in.Name)
	if err != nil {
		return nil, err
	}
	style := cmp.Or(in.Style, models.ThemeStyleStamp)
	strong := style != models.ThemeStyleStamp
	colors, sentColors := in.Colors, in.Colors != ThemeColors{}
	if sentColors || !strong {
		if colors, err = colors.normalize(); err != nil {
			return nil, err
		}
	}
	font := cmp.Or(in.FontFamily, fontSystem)
	if !validThemeFont(font) {
		return nil, ErrValidation
	}
	if !slices.Contains(models.ThemeStyles, style) {
		return nil, ErrThemeStyleInvalid
	}
	raw, err := marshalColors(colors)
	if err != nil {
		return nil, err
	}
	t := &models.Theme{OwnerID: &owner, Name: name, Colors: raw, FontFamily: font, Style: style}
	err = s.store.InTx(ctx, func(r *repository.Repo) error {
		assets := in.Assets
		if assets == nil {
			assets = map[string]uuid.UUID{}
		}
		if strong {
			look, err := loadStrongLook(r, style)
			if err != nil {
				return err
			}
			var sent *ThemeColors
			if sentColors {
				sent = &colors
			}
			if assets, err = look.apply(sent, in.FontFamily, assets); err != nil {
				return err
			}
			colors, font = look.colors, look.font
			t.Colors, t.FontFamily = look.raw, look.font
		}
		if err := themeValidation(r, owner, font, assets, &colors); err != nil {
			return err
		}
		if err := r.CreateTheme(t); err != nil {
			return mapThemeWriteErr(err)
		}
		return mapThemeWriteErr(r.ReplaceThemeAssets(t.ID, themeAssetRows(t.ID, assets)))
	})
	if err != nil {
		return nil, err
	}
	return s.GetTheme(ctx, t.ID)
}

// mapThemeWriteErr ad çakışmasını 409 theme_name_taken'a, kaybolan medya FK ihlalini 400'e çevirir.
func mapThemeWriteErr(err error) error {
	switch {
	case err == nil:
		return nil
	case repository.IsUniqueViolation(err, repository.ThemeNameKey):
		return ErrThemeNameTaken
	case repository.IsForeignKeyViolation(err):
		return ErrValidation
	}
	return err
}

// PatchTheme temayı kısmen günceller; stil değişmez. Tema `live` yarışmaya bağlıysa değiştirilebilir (PC §3.4);
// commit sonrası bağlı canlı yarışmalara `changed` gider.
func (s *Studio) PatchTheme(ctx context.Context, id uuid.UUID, in ThemePatch) (*ThemeView, error) {
	var live []uuid.UUID
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		cur, err := r.LockTheme(id, "NO KEY UPDATE")
		if err != nil {
			return mapRepoErr(err)
		}
		if cur.OwnerID == nil {
			return ErrThemeReadOnly
		}
		fields := map[string]any{"updated_at": s.clock.Now()}
		if in.Name != nil {
			if fields["name"], err = normalizeThemeName(*in.Name); err != nil {
				return err
			}
		}
		var contrast *ThemeColors
		if in.Colors != nil {
			colors, err := in.Colors.normalize()
			if err != nil {
				return err
			}
			contrast = &colors
			if fields["colors"], err = marshalColors(colors); err != nil {
				return err
			}
		}
		font := cur.FontFamily
		if in.FontFamily != nil {
			if !validThemeFont(*in.FontFamily) {
				return ErrValidation
			}
			font = *in.FontFamily
			fields["font_family"] = font
		}
		if in.Style != nil {
			if !slices.Contains(models.ThemeStyles, *in.Style) {
				return ErrThemeStyleInvalid
			}
			if *in.Style != cur.Style {
				return ErrThemeLocked
			}
		}
		assets := in.Assets
		if assets == nil {
			// Varlıklar değişmiyor; yine de `custom` yazı tipi için font_regular korunmalı.
			rows, err := r.ListThemeAssets(id)
			if err != nil {
				return err
			}
			assets = make(map[string]uuid.UUID, len(rows))
			for _, a := range rows {
				assets[a.Kind] = a.MediaAssetID
			}
		}
		if cur.Style != models.ThemeStyleStamp {
			look, err := loadStrongLook(r, cur.Style)
			if err != nil {
				return err
			}
			if in.Assets == nil {
				maps.DeleteFunc(assets, func(kind string, _ uuid.UUID) bool { return !themeImageKind(kind) })
			}
			var sentFont string
			if in.FontFamily != nil {
				sentFont = *in.FontFamily
			}
			if assets, err = look.apply(contrast, sentFont, assets); err != nil {
				return err
			}
			// Kuraldan önce kaydedilmiş farklı görünüm de burada sistem temasına döner.
			in.Assets, font = assets, look.font
			fields["colors"], fields["font_family"] = look.raw, look.font
		}
		if font == fontCustom {
			if _, ok := assets[assetFontRegular]; !ok {
				return ErrValidation
			}
		}
		if err := themeValidation(r, *cur.OwnerID, font, in.Assets, contrast); err != nil {
			return err
		}
		if err := r.UpdateTheme(id, fields); err != nil {
			return mapThemeWriteErr(err)
		}
		if in.Assets != nil {
			if err := r.ReplaceThemeAssets(id, themeAssetRows(id, in.Assets)); err != nil {
				return mapThemeWriteErr(err)
			}
		}
		live, err = r.OpenGamesUsingTheme(id)
		return err
	})
	if err != nil {
		return nil, err
	}
	for _, gid := range live {
		s.revoker.ContentChanged(gid)
	}
	return s.GetTheme(ctx, id)
}

// DeleteTheme temayı siler; herhangi bir yarışma kullanıyorsa *ThemeInUseError (409 theme_in_use).
func (s *Studio) DeleteTheme(ctx context.Context, id uuid.UUID) error {
	return s.store.InTx(ctx, func(r *repository.Repo) error {
		cur, err := r.LockTheme(id, "UPDATE")
		if err != nil {
			return mapRepoErr(err)
		}
		if cur.OwnerID == nil {
			return ErrThemeReadOnly
		}
		counts, err := r.ThemeUsageCounts([]uuid.UUID{id})
		if err != nil {
			return err
		}
		if n := counts[id]; n > 0 {
			return &ThemeInUseError{UsageCount: n}
		}
		if err := r.DeleteTheme(id); err != nil {
			if repository.IsForeignKeyViolation(err) {
				return &ThemeInUseError{UsageCount: 1}
			}
			return err
		}
		return nil
	})
}
