package repository

import (
	"fmt"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Bu dosya Keşfet'in sorgularıdır. Görünürlük kuralı yalnız exploreVisible'dadır; liste, önizleme, cevaplar, kopyalama,
// bildirme ve demo aynısını kullanır.

// ownerShares quiz sahibinin (users) geçerli share yetkisidir: süresi dolmamış süreli istisna, yoksa kalıcı istisna, yoksa
// paket. services.effectiveCapabilities'in SQL karşılığıdır; TestOwnerSharesMatchesCapabilities ikisini karşılaştırır.
const ownerShares = `COALESCE(
  (SELECT o.value FROM account_overrides o WHERE o.user_id = users.id AND o.capability = 'share' AND o.expires_at > @now),
  (SELECT o.value FROM account_overrides o WHERE o.user_id = users.id AND o.capability = 'share' AND o.expires_at IS NULL),
  CASE users.plan WHEN 'limited' THEN 0 ELSE 1 END) = 1`

const exploreVisible = `quizzes.visibility = 'public' AND users.disabled_at IS NULL AND ` + ownerShares

// ExploreRow Keşfet kartının satırıdır. Visible görünürlük kuralının sonucudur.
type ExploreRow struct {
	QuizListRow `gorm:"embedded"`
	AccountName string
	Visible     bool
}

func (r *Repo) exploreRows(now time.Time) *gorm.DB {
	return r.db.Model(&models.Quiz{}).
		Select(quizListSelect+`, users.name AS account_name, (`+exploreVisible+`) AS visible`, map[string]any{"now": now}).
		Joins("JOIN users ON users.id = quizzes.owner_id")
}

// FindExploreRow quiz'i görünürlüğünden bağımsız döner; kapsamı çağıran denetler.
func (r *Repo) FindExploreRow(id uuid.UUID, now time.Time) (*ExploreRow, error) {
	var out []ExploreRow
	if err := r.exploreRows(now).Where("quizzes.id = ?", id).Limit(1).Scan(&out).Error; err != nil {
		return nil, fmt.Errorf("find explore row: %w", err)
	}
	if len(out) == 0 {
		return nil, ErrNotFound
	}
	return &out[0], nil
}

// FindVisibleQuiz yalnız görünürlük kuralına uyan quiz'i döner; ötekiler yokmuş gibi ErrNotFound'dur.
func (r *Repo) FindVisibleQuiz(id uuid.UUID, now time.Time) (*ExploreRow, error) {
	row, err := r.FindExploreRow(id, now)
	if err == nil && !row.Visible {
		return nil, ErrNotFound
	}
	return row, err
}

// OwnerShares hesabın paylaşımlarının görünüp görünmediğini döner (geçerli share yetkisi).
func (r *Repo) OwnerShares(owner uuid.UUID, now time.Time) (bool, error) {
	var ok bool
	if err := r.db.Raw(`SELECT `+ownerShares+` FROM users WHERE users.id = @id`, map[string]any{"now": now, "id": owner}).Scan(&ok).Error; err != nil {
		return false, fmt.Errorf("owner shares: %w", err)
	}
	return ok, nil
}

// ExploreAfter imlecin gösterdiği son öğedir; Copies yalnız most_added sıralamasında kullanılır.
type ExploreAfter struct {
	Copies   int
	SharedAt time.Time
	ID       uuid.UUID
}

// ExploreFilter Keşfet listesinin süzgecidir; boş alan süzmez.
type ExploreFilter struct {
	Search, Category, Audience, Locale string
	MostAdded                          bool
	After                              *ExploreAfter
}

// ListExplore görünen quiz'leri sıralı ve sayfalı döner.
func (r *Repo) ListExplore(f ExploreFilter, now time.Time, limit int) ([]ExploreRow, error) {
	q := r.exploreRows(now).Where(exploreVisible, map[string]any{"now": now})
	if f.Search != "" {
		like := likePattern(f.Search)
		q = q.Where("(users.name ILIKE ? OR EXISTS (SELECT 1 FROM jsonb_each_text(quizzes.title) t WHERE t.value ILIKE ?))", like, like)
	}
	if f.Category != "" {
		q = q.Where("quizzes.category = ?", f.Category)
	}
	if f.Audience != "" {
		q = q.Where("quizzes.audience = ?", f.Audience)
	}
	if f.Locale != "" {
		q = q.Where("? = ANY(quizzes.content_locales)", f.Locale)
	}
	order := "quizzes.shared_at DESC, quizzes.id DESC"
	if f.MostAdded {
		order = "copy_count DESC, " + order
	}
	if a := f.After; a != nil && f.MostAdded {
		q = q.Where("("+quizCopyCount+", quizzes.shared_at, quizzes.id) < (?, ?, ?)", a.Copies, a.SharedAt, a.ID)
	} else if a != nil {
		q = q.Where("(quizzes.shared_at, quizzes.id) < (?, ?)", a.SharedAt, a.ID)
	}
	var out []ExploreRow
	if err := q.Order(order).Limit(limit).Scan(&out).Error; err != nil {
		return nil, fmt.Errorf("list explore: %w", err)
	}
	return out, nil
}

// likePattern arama metnini ILIKE kalıbına çevirir; % ve _ düz karakterdir.
func likePattern(s string) string {
	return "%" + strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(s) + "%"
}

// SystemThemes verilen kimliklerden sistem teması olanları döner.
func (r *Repo) SystemThemes(ids []uuid.UUID) (map[uuid.UUID]bool, error) {
	out := map[uuid.UUID]bool{}
	if len(ids) == 0 {
		return out, nil
	}
	var found []uuid.UUID
	if err := r.db.Model(&models.Theme{}).Where("owner_id IS NULL AND id IN ?", ids).Pluck("id", &found).Error; err != nil {
		return nil, fmt.Errorf("system themes: %w", err)
	}
	for _, id := range found {
		out[id] = true
	}
	return out, nil
}

// UpdateQuizSharing paylaşım alanlarını yazar. updated_at ilerlemez: stüdyo listesinin sırası değişmez.
func (r *Repo) UpdateQuizSharing(id uuid.UUID, fields map[string]any) error {
	if err := r.db.Model(&models.Quiz{}).Where("id = ?", id).UpdateColumns(fields).Error; err != nil {
		return fmt.Errorf("update quiz sharing: %w", err)
	}
	return nil
}

// RemovedQuizRow site sahibinin kaldırılmış quiz listesidir.
type RemovedQuizRow struct {
	ID            uuid.UUID
	Title         models.LocalizedText `gorm:"type:jsonb"`
	DefaultLocale string
	AccountName   string
	RemovedAt     time.Time
	RemovedByName string
	RemovedReason string
	RemovedNote   *string
}

// ListRemovedQuizzes kilitli quiz'leri kaldırılma zamanına göre yeniden eskiye döner.
func (r *Repo) ListRemovedQuizzes(afterTime *time.Time, afterID *uuid.UUID, limit int) ([]RemovedQuizRow, error) {
	q := r.db.Model(&models.Quiz{}).
		Select("quizzes.id, quizzes.title, quizzes.default_locale, users.name AS account_name, quizzes.removed_at, b.name AS removed_by_name, quizzes.removed_reason, quizzes.removed_note").
		Joins("JOIN users ON users.id = quizzes.owner_id JOIN users b ON b.id = quizzes.removed_by").Where("quizzes.removed_at IS NOT NULL")
	if afterTime != nil && afterID != nil {
		q = q.Where("(quizzes.removed_at, quizzes.id) < (?, ?)", *afterTime, *afterID)
	}
	var out []RemovedQuizRow
	if err := q.Order("quizzes.removed_at DESC, quizzes.id DESC").Limit(limit).Scan(&out).Error; err != nil {
		return nil, fmt.Errorf("list removed quizzes: %w", err)
	}
	return out, nil
}

// QuizMediaIDs quiz'in ve oyunlarının andığı medyadır (tema varlıkları hariç).
func (r *Repo) QuizMediaIDs(quiz uuid.UUID) ([]uuid.UUID, error) {
	var out []uuid.UUID
	err := r.db.Raw(`WITH qs AS (SELECT * FROM questions WHERE quiz_id = @q), g AS (SELECT id FROM games WHERE quiz_id = @q),
gq AS (SELECT * FROM game_questions WHERE game_id IN (SELECT id FROM g))
SELECT id FROM (
  SELECT cover_asset_id AS id FROM quizzes WHERE id = @q
  UNION SELECT audio_asset_id FROM qs UNION SELECT image_asset_id FROM qs
  UNION SELECT audio_asset_id FROM options WHERE question_id IN (SELECT id FROM qs)
  UNION SELECT image_asset_id FROM question_entries WHERE question_id IN (SELECT id FROM qs)
  UNION SELECT image_asset_id FROM quiz_slides WHERE quiz_id = @q
  UNION SELECT audio_asset_id FROM gq UNION SELECT image_asset_id FROM gq
  UNION SELECT audio_asset_id FROM game_options WHERE game_question_id IN (SELECT id FROM gq)
  UNION SELECT image_asset_id FROM game_entries WHERE game_question_id IN (SELECT id FROM gq)
  UNION SELECT image_asset_id FROM game_slides WHERE game_id IN (SELECT id FROM g)
  UNION SELECT logo_asset_id FROM game_teams WHERE game_id IN (SELECT id FROM g)
) m WHERE id IS NOT NULL`, map[string]any{"q": quiz}).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("quiz media: %w", err)
	}
	return out, nil
}

// DeleteUnusedMedia owner'ın ids içindeki medyasından hiçbir yerde kullanılmayanları siler ve dosya anahtarlarını döner.
// Satırlar sayımdan önce kilitlenir: arada başka içeriğe bağlanan medya silinmez.
func (r *Repo) DeleteUnusedMedia(owner uuid.UUID, ids []uuid.UUID) ([]string, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	var rows []models.MediaAsset
	if err := r.db.Clauses(clause.Locking{Strength: "UPDATE"}).Where("owner_id = ? AND id IN ?", owner, ids).Order("id").Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("lock media: %w", err)
	}
	used, err := r.MediaUsageCounts(ids)
	if err != nil {
		return nil, err
	}
	var keys []string
	for _, m := range rows {
		if used[m.ID] > 0 {
			continue
		}
		if err := r.DeleteMedia(m.ID); err != nil {
			return nil, err
		}
		keys = append(keys, m.StorageKey)
	}
	return keys, nil
}

// ShareLockQuiz quiz satırını okuma için kilitler: içerik düzenleme (LockQuiz) bekler, okuyanlar beklemez.
func (r *Repo) ShareLockQuiz(id uuid.UUID) (*models.Quiz, error) {
	var q models.Quiz
	if err := r.db.Clauses(clause.Locking{Strength: "SHARE"}).Where("id = ?", id).Take(&q).Error; err != nil {
		return nil, notFound(err)
	}
	return &q, nil
}

// FindQuizCopy hesabın bu istekle yaptığı kopyayı döner; yoksa ErrNotFound.
func (r *Repo) FindQuizCopy(account, request uuid.UUID) (*models.QuizCopy, error) {
	var c models.QuizCopy
	if err := r.db.Where("account_id = ? AND request_id = ?", account, request).Take(&c).Error; err != nil {
		return nil, notFound(err)
	}
	return &c, nil
}

// HasQuizCopy hesabın bu quiz'i daha önce kopyalayıp kopyalamadığını döner.
func (r *Repo) HasQuizCopy(account, source uuid.UUID) (bool, error) {
	var n int64
	if err := r.db.Model(&models.QuizCopy{}).Where("account_id = ? AND source_quiz_id = ?", account, source).Limit(1).Count(&n).Error; err != nil {
		return false, fmt.Errorf("has quiz copy: %w", err)
	}
	return n > 0, nil
}

// CreateQuizCopy kopya kaydını yazar.
func (r *Repo) CreateQuizCopy(c *models.QuizCopy) error {
	if err := r.db.Create(c).Error; err != nil {
		return fmt.Errorf("create quiz copy: %w", err)
	}
	return nil
}
