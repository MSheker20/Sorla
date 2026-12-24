package repository

import (
	"fmt"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm/clause"
)

// Bu dosya tema yönetimi sorgularıdır (PC §3.4, §8.7). Tema okuma (FindTheme, ListThemeAssets) access.go'dadır.

// ThemeNameKey tema adı benzersizlik kısıtının adıdır (models/schema_extras.go).
const ThemeNameKey = "themes_name_key"

// ListThemes owner'ın temalarını ve sistem temalarını ada göre sıralı döner (tema sayısı küçüktür;
// sayfalama yok).
func (r *Repo) ListThemes(owner uuid.UUID, limit int) ([]models.Theme, error) {
	var out []models.Theme
	if err := r.db.Where("owner_id IS NULL OR owner_id = ?", owner).Order("lower(name), id").Limit(limit).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list themes: %w", err)
	}
	return out, nil
}

// SystemThemeByStyle stilin sistem temasını döner (seed sound-packs; stil başına bir tanedir).
func (r *Repo) SystemThemeByStyle(style string) (*models.Theme, error) {
	var t models.Theme
	if err := r.db.Where("owner_id IS NULL AND style = ?", style).Order("created_at, id").Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// ThemeAssetsFor verilen temaların tüm varlıklarını döner.
func (r *Repo) ThemeAssetsFor(themeIDs []uuid.UUID) ([]models.ThemeAsset, error) {
	if len(themeIDs) == 0 {
		return nil, nil
	}
	var out []models.ThemeAsset
	if err := r.db.Where("theme_id IN ?", themeIDs).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("theme assets for: %w", err)
	}
	return out, nil
}

// ThemeUsageCounts temaları kullanan quiz, yarışma ve açık oyun sayılarını döner (kullanılmayan tema haritada yoktur).
func (r *Repo) ThemeUsageCounts(themeIDs []uuid.UUID) (map[uuid.UUID]int, error) {
	out := map[uuid.UUID]int{}
	if len(themeIDs) == 0 {
		return out, nil
	}
	var rows []struct {
		ID uuid.UUID
		N  int
	}
	err := r.db.Raw(`SELECT id, count(*) AS n FROM (SELECT theme_id AS id, id AS holder FROM quizzes WHERE theme_id IN @ids
  UNION SELECT theme_id, quiz_id FROM questions WHERE theme_id IN @ids
  UNION SELECT theme_id, quiz_id FROM quiz_slides WHERE theme_id IN @ids
  UNION SELECT theme_id, id FROM competitions WHERE theme_id IN @ids
  UNION SELECT theme_id, id FROM games WHERE status = 'open' AND theme_id IN @ids
  UNION SELECT gq.theme_id, gq.game_id FROM game_questions gq JOIN games g ON g.id = gq.game_id
    WHERE g.status = 'open' AND gq.theme_id IN @ids
  UNION SELECT gs.theme_id, gs.game_id FROM game_slides gs JOIN games g ON g.id = gs.game_id
    WHERE g.status = 'open' AND gs.theme_id IN @ids) u GROUP BY id`, map[string]any{"ids": themeIDs}).
		Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("theme usage counts: %w", err)
	}
	for _, row := range rows {
		out[row.ID] = row.N
	}
	return out, nil
}

// LockTheme tema satırını kilitler. strength "UPDATE" (silme) ya da "NO KEY UPDATE" (güncelleme)
// olabilir; FK ile tema bağlayan eşzamanlı yarışma yazımı KEY SHARE alır ve "UPDATE"i bekler.
func (r *Repo) LockTheme(id uuid.UUID, strength string) (*models.Theme, error) {
	var t models.Theme
	if err := r.db.Clauses(clause.Locking{Strength: strength}).Where("id = ?", id).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// CreateTheme temayı yazar.
func (r *Repo) CreateTheme(t *models.Theme) error {
	if err := r.db.Create(t).Error; err != nil {
		return fmt.Errorf("create theme: %w", err)
	}
	return nil
}

// UpdateTheme tema alanlarını yazar.
func (r *Repo) UpdateTheme(id uuid.UUID, fields map[string]any) error {
	if err := r.db.Model(&models.Theme{}).Where("id = ?", id).Updates(fields).Error; err != nil {
		return fmt.Errorf("update theme: %w", err)
	}
	return nil
}

// ReplaceThemeAssets temanın varlık kümesini verilenle tamamen değiştirir.
func (r *Repo) ReplaceThemeAssets(themeID uuid.UUID, assets []models.ThemeAsset) error {
	if err := r.db.Where("theme_id = ?", themeID).Delete(&models.ThemeAsset{}).Error; err != nil {
		return fmt.Errorf("delete theme assets: %w", err)
	}
	if len(assets) == 0 {
		return nil
	}
	if err := r.db.Create(&assets).Error; err != nil {
		return fmt.Errorf("create theme assets: %w", err)
	}
	return nil
}

// DeleteTheme temayı siler (varlık satırları FK CASCADE ile gider).
func (r *Repo) DeleteTheme(id uuid.UUID) error {
	if err := r.db.Where("id = ?", id).Delete(&models.Theme{}).Error; err != nil {
		return fmt.Errorf("delete theme: %w", err)
	}
	return nil
}

// OpenGamesUsingTheme temayı (kendisi, bir sorusu ya da bir slaydı) kullanan açık oyunların kimliklerini döner.
func (r *Repo) OpenGamesUsingTheme(themeID uuid.UUID) ([]uuid.UUID, error) {
	var ids []uuid.UUID
	err := r.db.Model(&models.Game{}).Where("status = ? AND (theme_id = ? OR id IN (SELECT game_id FROM game_questions WHERE theme_id = ? UNION SELECT game_id FROM game_slides WHERE theme_id = ?))",
		models.GameOpen, themeID, themeID, themeID).
		Pluck("id", &ids).Error
	if err != nil {
		return nil, fmt.Errorf("open games using theme: %w", err)
	}
	return ids, nil
}
