package repository

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm/clause"
)

// mediaColumns medya listeleme/okuma sütunlarıdır.
const mediaColumns = "id, kind, mime, storage_key, size_bytes, sha256, width, height, original_name, label, owner_id, created_at"

// CreateMedia medya kaydını yazar.
func (r *Repo) CreateMedia(m *models.MediaAsset) error {
	if err := r.db.Create(m).Error; err != nil {
		return fmt.Errorf("create media: %w", err)
	}
	return nil
}

// MediaBytes sahibin medyasının toplam boyutudur.
func (r *Repo) MediaBytes(owner uuid.UUID) (int64, error) {
	var n int64
	if err := r.db.Model(&models.MediaAsset{}).Select("coalesce(sum(size_bytes), 0)").Where("owner_id = ?", owner).Scan(&n).Error; err != nil {
		return 0, fmt.Errorf("media bytes: %w", err)
	}
	return n, nil
}

// FindMedia medya kaydını döner; yoksa ErrNotFound.
func (r *Repo) FindMedia(id uuid.UUID) (*models.MediaAsset, error) {
	var m models.MediaAsset
	if err := r.db.Select(mediaColumns).Where("id = ?", id).Take(&m).Error; err != nil {
		return nil, notFound(err)
	}
	return &m, nil
}

// FindMediaBySHA sahibin aynı içerikli (SHA-256) medyasını döner; yoksa ErrNotFound.
func (r *Repo) FindMediaBySHA(owner uuid.UUID, kind, sha string) (*models.MediaAsset, error) {
	var m models.MediaAsset
	if err := r.db.Select(mediaColumns).Where("owner_id = ? AND kind = ? AND sha256 = ?", owner, kind, sha).
		Order("created_at, id").Limit(1).Take(&m).Error; err != nil {
		return nil, notFound(err)
	}
	return &m, nil
}

// LockMedia medya satırını FOR UPDATE ile kilitler (silme). Referans veren eşzamanlı ekleme
// FK denetiminde KEY SHARE kilidi alır ve bu kilidi bekler; sayım ile silme arası yarış kapanır.
func (r *Repo) LockMedia(id uuid.UUID) (*models.MediaAsset, error) {
	var m models.MediaAsset
	if err := r.db.Clauses(clause.Locking{Strength: "UPDATE"}).Select(mediaColumns).Where("id = ?", id).Take(&m).Error; err != nil {
		return nil, notFound(err)
	}
	return &m, nil
}

// ListMedia medyayı created_at DESC, id DESC sırasıyla (imleçten sonra) döner; kind boşsa tümü.
func (r *Repo) ListMedia(owner uuid.UUID, kind string, afterTime *time.Time, afterID *uuid.UUID, limit int) ([]models.MediaAsset, error) {
	q := r.db.Model(&models.MediaAsset{}).Select(mediaColumns).Where("owner_id = ?", owner)
	if kind != "" {
		q = q.Where("kind = ?", kind)
	}
	if afterTime != nil && afterID != nil {
		q = q.Where("(created_at, id) < (?, ?)", *afterTime, *afterID)
	}
	var out []models.MediaAsset
	if err := q.Order("created_at DESC, id DESC").Limit(limit).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list media: %w", err)
	}
	return out, nil
}

// MediaUsageCounts medya kimliklerinin referans sayılarını döner (soru sesi/görseli, şık sesi,
// quiz ve yarışma kapakları, grup logosu, oyun kopyaları, tema varlığı; PC §3.10). Referansı olmayan kimlik haritada yoktur.
func (r *Repo) MediaUsageCounts(ids []uuid.UUID) (map[uuid.UUID]int, error) {
	out := map[uuid.UUID]int{}
	if len(ids) == 0 {
		return out, nil
	}
	var rows []struct {
		ID uuid.UUID
		N  int
	}
	err := r.db.Raw(`SELECT id, count(*) AS n FROM (
  SELECT audio_asset_id AS id FROM questions WHERE audio_asset_id IN @ids
  UNION ALL SELECT image_asset_id FROM questions WHERE image_asset_id IN @ids
  UNION ALL SELECT audio_asset_id FROM options WHERE audio_asset_id IN @ids
  UNION ALL SELECT audio_asset_id FROM game_questions WHERE audio_asset_id IN @ids
  UNION ALL SELECT image_asset_id FROM game_questions WHERE image_asset_id IN @ids
  UNION ALL SELECT image_asset_id FROM question_entries WHERE image_asset_id IN @ids
  UNION ALL SELECT image_asset_id FROM game_entries WHERE image_asset_id IN @ids
  UNION ALL SELECT image_asset_id FROM quiz_slides WHERE image_asset_id IN @ids
  UNION ALL SELECT image_asset_id FROM game_slides WHERE image_asset_id IN @ids
  UNION ALL SELECT audio_asset_id FROM game_options WHERE audio_asset_id IN @ids
  UNION ALL SELECT logo_asset_id FROM competition_teams WHERE logo_asset_id IN @ids
  UNION ALL SELECT logo_asset_id FROM game_teams WHERE logo_asset_id IN @ids
  UNION ALL SELECT cover_asset_id FROM competitions WHERE cover_asset_id IN @ids
  UNION ALL SELECT cover_asset_id FROM quizzes WHERE cover_asset_id IN @ids
  UNION ALL SELECT media_asset_id FROM theme_assets WHERE media_asset_id IN @ids
) u GROUP BY id`, map[string]any{"ids": ids}).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("media usage counts: %w", err)
	}
	for _, row := range rows {
		out[row.ID] = row.N
	}
	return out, nil
}

// DemoMediaUse medyanın Keşfet'ten açılmış bir demoda kaç kez geçtiğidir; medyanın sahibi bu oyunu göremez.
type DemoMediaUse struct {
	ID     uuid.UUID
	GameID uuid.UUID
	N      int
}

// DemoMediaUses ids'in başka hesapların demolarındaki kullanımını döner; MediaUsageCounts bunları da sayar.
func (r *Repo) DemoMediaUses(ids []uuid.UUID) ([]DemoMediaUse, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	var out []DemoMediaUse
	err := r.db.Raw(`WITH g AS (SELECT id FROM games WHERE demo_owner_id IS NOT NULL), gq AS (SELECT * FROM game_questions WHERE game_id IN (SELECT id FROM g))
SELECT id, game_id, count(*) AS n FROM (
  SELECT audio_asset_id AS id, game_id FROM gq UNION ALL SELECT image_asset_id, game_id FROM gq
  UNION ALL SELECT o.audio_asset_id, gq.game_id FROM game_options o JOIN gq ON gq.id = o.game_question_id
  UNION ALL SELECT e.image_asset_id, gq.game_id FROM game_entries e JOIN gq ON gq.id = e.game_question_id
  UNION ALL SELECT image_asset_id, game_id FROM game_slides WHERE game_id IN (SELECT id FROM g)
) u WHERE id IN ? GROUP BY id, game_id`, ids).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("demo media uses: %w", err)
	}
	return out, nil
}

// MediaContent medyanın içeriğidir; hesapta aynısı varsa kopyalanmaz (FindMediaBySHA ile aynı anahtar).
type MediaContent struct {
	Kind   string
	SHA256 string `gorm:"column:sha256"`
}

// OwnedMediaContent shas'tan hesapta bulunan içerikleri döner.
func (r *Repo) OwnedMediaContent(owner uuid.UUID, shas []string) (map[MediaContent]bool, error) {
	out := map[MediaContent]bool{}
	if len(shas) == 0 {
		return out, nil
	}
	var rows []MediaContent
	if err := r.db.Model(&models.MediaAsset{}).Select("kind, sha256").Where("owner_id = ? AND sha256 IN ?", owner, shas).Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("owned media content: %w", err)
	}
	for _, c := range rows {
		out[c] = true
	}
	return out, nil
}

// UpdateMediaLabel etiketi yazar (nil = NULL).
func (r *Repo) UpdateMediaLabel(id uuid.UUID, label *string) error {
	res := r.db.Model(&models.MediaAsset{}).Where("id = ?", id).Update("label", label)
	if res.Error != nil {
		return fmt.Errorf("update media label: %w", res.Error)
	}
	if res.RowsAffected == 0 {
		return ErrNotFound
	}
	return nil
}

// DeleteMedia kaydı siler.
func (r *Repo) DeleteMedia(id uuid.UUID) error {
	if err := r.db.Where("id = ?", id).Delete(&models.MediaAsset{}).Error; err != nil {
		return fmt.Errorf("delete media: %w", err)
	}
	return nil
}

// IsForeignKeyViolation err'in yabancı anahtar ihlali olup olmadığını döner: 23503 (foreign_key_violation)
// ya da ON DELETE RESTRICT'in ürettiği 23001 (restrict_violation).
func IsForeignKeyViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && (pgErr.Code == "23503" || pgErr.Code == "23001")
}

// IsForeignKeyViolationOn yabancı anahtar ihlalinin kısıt adı `part` içeriyorsa true döner
// (örn. "theme": yalnız tema FK'sini yakalar, başka ihlalleri maskelemez).
func IsForeignKeyViolationOn(err error, part string) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && (pgErr.Code == "23503" || pgErr.Code == "23001") &&
		strings.Contains(pgErr.ConstraintName, part)
}

// MediaKeyRow yetim taraması için kimlik + depolama anahtarıdır.
type MediaKeyRow struct {
	ID         uuid.UUID
	StorageKey string
}

// AllMediaKeys tüm medya kayıtlarının depolama anahtarlarını döner (başlangıç taraması).
func (r *Repo) AllMediaKeys() ([]MediaKeyRow, error) {
	var out []MediaKeyRow
	if err := r.db.Model(&models.MediaAsset{}).Select("id, storage_key").Order("id").Scan(&out).Error; err != nil {
		return nil, fmt.Errorf("all media keys: %w", err)
	}
	return out, nil
}
