package repository

import (
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Bu dosya yönetici hesaplarının sorgularıdır (PC §3.2, §8.2).

// FindUserByEmail e-postadan (küçük harfe çevrilmiş) kullanıcıyı döner.
func (r *Repo) FindUserByEmail(email string) (*models.User, error) {
	var u models.User
	if err := r.db.Where("email = ?", email).Take(&u).Error; err != nil {
		return nil, notFound(err)
	}
	return &u, nil
}

// FindUserByID kimlikten kullanıcıyı döner.
func (r *Repo) FindUserByID(id uuid.UUID) (*models.User, error) {
	var u models.User
	if err := r.db.Where("id = ?", id).Take(&u).Error; err != nil {
		return nil, notFound(err)
	}
	return &u, nil
}

// LockUserByID satırı FOR UPDATE ile kilitleyerek döner (transaction içinde).
func (r *Repo) LockUserByID(id uuid.UUID) (*models.User, error) {
	var u models.User
	if err := r.db.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", id).Take(&u).Error; err != nil {
		return nil, notFound(err)
	}
	return &u, nil
}

// CreateUser hesabı yazar; aynı e-posta users_email_key ile reddedilir (S42).
func (r *Repo) CreateUser(u *models.User) error {
	return r.db.Create(u).Error
}

// ResetPassword parolayı yazar, token_version'ı artırır, giriş kilidini ve bekleyen bağlantıyı temizler.
func (r *Repo) ResetPassword(id uuid.UUID, hash string, now time.Time) error {
	if err := r.DeleteAccountLink(id); err != nil {
		return err
	}
	return r.db.Exec(`UPDATE users SET password_hash = ?, password_pending = false, token_version = token_version + 1,
failed_login_count = 0, locked_until = NULL, updated_at = ? WHERE id = ?`, hash, now, id).Error
}

// SetPasswordAndBumpVersion parola özetini yazar, token_version'ı artırır ve bekleyen bağlantıyı düşürür; yeni sürümü döner.
func (r *Repo) SetPasswordAndBumpVersion(id uuid.UUID, hash string, now time.Time) (int, error) {
	var tv int
	if err := r.DeleteAccountLink(id); err != nil {
		return 0, err
	}
	err := r.db.Raw(`UPDATE users SET password_hash = ?, password_pending = false, token_version = token_version + 1, updated_at = ?
		WHERE id = ? RETURNING token_version`, hash, now, id).Scan(&tv).Error
	if err != nil {
		return 0, fmt.Errorf("set password: %w", err)
	}
	if tv == 0 {
		return 0, ErrNotFound
	}
	return tv, nil
}

// BumpTokenVersion token_version'ı artırır; yeni sürümü döner.
func (r *Repo) BumpTokenVersion(id uuid.UUID, now time.Time) (int, error) {
	var tv int
	err := r.db.Raw(`UPDATE users SET token_version = token_version + 1, updated_at = ?
		WHERE id = ? RETURNING token_version`, now, id).Scan(&tv).Error
	if err != nil {
		return 0, fmt.Errorf("bump token version: %w", err)
	}
	if tv == 0 {
		return 0, ErrNotFound
	}
	return tv, nil
}

// TouchLogin son giriş zamanını yazar.
func (r *Repo) TouchLogin(id uuid.UUID, now time.Time) error {
	return r.db.Model(&models.User{}).Where("id = ?", id).Update("last_login_at", now).Error
}

// SetUserDisabled hesabı dondurur (token_version artar, oturumlar ve bekleyen bağlantı düşer) ya da açar.
func (r *Repo) SetUserDisabled(id uuid.UUID, disabled bool, now time.Time) error {
	fields := map[string]any{"disabled_at": nil, "updated_at": now}
	if disabled {
		if err := r.DeleteAccountLink(id); err != nil {
			return err
		}
		fields["disabled_at"], fields["token_version"] = now, gorm.Expr("token_version + 1")
	}
	return r.db.Model(&models.User{}).Where("id = ?", id).Updates(fields).Error
}

// SetPlatformOwner site sahibi işaretini id'ye taşır; önce eskisi kalkar (users_one_platform_owner).
func (r *Repo) SetPlatformOwner(id uuid.UUID, now time.Time) error {
	if err := r.db.Exec(`UPDATE users SET is_platform_owner = false, updated_at = ? WHERE is_platform_owner`, now).Error; err != nil {
		return err
	}
	return r.db.Exec(`UPDATE users SET is_platform_owner = true, updated_at = ? WHERE id = ?`, now, id).Error
}

// FindPlatformOwnerID site sahibinin kimliğidir; yoksa ErrNotFound.
func (r *Repo) FindPlatformOwnerID() (uuid.UUID, error) {
	var u models.User
	if err := r.db.Select("id").Where("is_platform_owner").Take(&u).Error; err != nil {
		return uuid.Nil, notFound(err)
	}
	return u.ID, nil
}

// AccountRow hesap listesi satırıdır.
type AccountRow struct {
	ID          uuid.UUID
	Email       string
	Name        string
	CreatedAt   time.Time
	LastLoginAt *time.Time
	DisabledAt  *time.Time
	Quizzes     int
	// PasswordPending: hesabın sahibi şifresini henüz belirlemedi.
	PasswordPending bool
	MediaBytes      int64
	OpenGames       int
	Duty            string
	Plan            string
}

// ListAccounts bütün hesapları açılış sırasıyla döner.
func (r *Repo) ListAccounts() ([]AccountRow, error) {
	var rows []AccountRow
	err := r.db.Raw(`SELECT u.id, u.email, u.name, u.created_at, u.last_login_at, u.disabled_at, u.password_pending, u.duty, u.plan,
  (SELECT count(*) FROM quizzes q WHERE q.owner_id = u.id AND NOT q.is_demo) AS quizzes,
  (SELECT coalesce(sum(m.size_bytes), 0) FROM media_assets m WHERE m.owner_id = u.id) AS media_bytes,
  (SELECT count(*) FROM games g LEFT JOIN quizzes q ON q.id = g.quiz_id LEFT JOIN competitions c ON c.id = g.competition_id
   WHERE g.status = 'open' AND NOT g.is_demo AND COALESCE(q.owner_id, c.owner_id) = u.id) AS open_games
FROM users u ORDER BY u.created_at, u.email`).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("list accounts: %w", err)
	}
	return rows, nil
}

// OpenGameActivity panelin canlı oyun satırıdır (PC §8.2a). Oyunun içeriği (başlık, soru, sonuç, PIN) bilerek okunmaz.
type OpenGameActivity struct {
	ID          uuid.UUID
	AccountName string
	StartedAt   time.Time
	// Status en son açılan oturumun durumudur; hiç etap başlamadıysa boştur ve aşağıdaki dört alan sıfırdır.
	Status         string
	Stage          int
	Question       int
	QuestionCount  int
	Tiebreak       bool
	StageCount     int
	TeamCount      int
	LastActivityAt time.Time
}

// ListOpenGameActivity bütün hesapların açık oyunlarını (canlı demo hariç) son işleme göre yeniden eskiye döner. Son işlem
// ListIdleOpenGames'in baktığı satırlardandır.
func (r *Repo) ListOpenGameActivity() ([]OpenGameActivity, error) {
	var rows []OpenGameActivity
	err := r.db.Raw(`SELECT g.id, u.name AS account_name, g.started_at, coalesce(s.status, '') AS status,
  coalesce(st.position + 1, 0) AS stage, coalesce(sq.ordinal, 0) AS question,
  (SELECT count(*) FROM game_questions gq WHERE gq.stage_id = s.stage_id) AS question_count,
  sq.tiebreak_team_ids IS NOT NULL AS tiebreak,
  (SELECT count(*) FROM game_stages x WHERE x.game_id = g.id) AS stage_count,
  (SELECT count(DISTINCT x.team_id) FROM stage_teams x JOIN game_stages y ON y.id = x.stage_id
   WHERE y.game_id = g.id AND x.status <> ?) AS team_count,
  greatest(g.updated_at, (SELECT max(x.updated_at) FROM game_sessions x WHERE x.game_id = g.id),
   (SELECT max(x.created_at) FROM game_teams x WHERE x.game_id = g.id)) AS last_activity_at
FROM games g LEFT JOIN quizzes q ON q.id = g.quiz_id LEFT JOIN competitions c ON c.id = g.competition_id
JOIN users u ON u.id = COALESCE(q.owner_id, c.owner_id)
LEFT JOIN LATERAL (SELECT * FROM game_sessions x WHERE x.game_id = g.id ORDER BY x.started_at DESC, x.id DESC LIMIT 1) s ON true
LEFT JOIN game_stages st ON st.id = s.stage_id
LEFT JOIN session_questions sq ON sq.id = s.current_sq_id
WHERE g.status = ? AND NOT g.is_demo ORDER BY last_activity_at DESC, g.id`, models.StageTeamWithdrawn, models.GameOpen).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("list open game activity: %w", err)
	}
	return rows, nil
}

// UpdateUser hesap alanlarını yazar.
func (r *Repo) UpdateUser(id uuid.UUID, fields map[string]any) error {
	return r.db.Model(&models.User{}).Where("id = ?", id).Updates(fields).Error
}

// ListAccountOverrides hesapların istisnalarını döner (süresi dolanlar dahil); users boşsa bütün hesaplarınkini.
func (r *Repo) ListAccountOverrides(users ...uuid.UUID) ([]models.AccountOverride, error) {
	q := r.db.Order("id")
	if len(users) > 0 {
		q = q.Where("user_id IN ?", users)
	}
	var out []models.AccountOverride
	if err := q.Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list account overrides: %w", err)
	}
	return out, nil
}

// DeleteAccountOverride yetkinin kalıcı ya da süreli istisnasını siler ve sileneni döner; yoksa nil.
func (r *Repo) DeleteAccountOverride(user uuid.UUID, capability string, temporary bool) (*models.AccountOverride, error) {
	var gone []models.AccountOverride
	if err := r.db.Clauses(clause.Returning{}).Where("user_id = ? AND capability = ? AND (expires_at IS NOT NULL) = ?", user, capability, temporary).
		Delete(&gone).Error; err != nil {
		return nil, fmt.Errorf("delete account override: %w", err)
	}
	if len(gone) == 0 {
		return nil, nil
	}
	return &gone[0], nil
}

// PutAccountOverride istisnayı yazar; aynı türdeki (kalıcı/süreli) eskisinin yerine geçer ve onu döner (yoksa nil).
func (r *Repo) PutAccountOverride(o *models.AccountOverride) (*models.AccountOverride, error) {
	old, err := r.DeleteAccountOverride(o.UserID, o.Capability, o.ExpiresAt != nil)
	if err != nil {
		return nil, err
	}
	if err := r.db.Create(o).Error; err != nil {
		return nil, fmt.Errorf("put account override: %w", err)
	}
	return old, nil
}

// DefaultMediaQuotaMB sitenin depolama varsayılanıdır; hiç ayarlanmamışsa nil.
func (r *Repo) DefaultMediaQuotaMB() (*int, error) {
	var out []int
	if err := r.db.Model(&models.SiteSettings{}).Pluck("media_quota_mb", &out).Error; err != nil {
		return nil, fmt.Errorf("default media quota: %w", err)
	}
	if len(out) == 0 {
		return nil, nil
	}
	return &out[0], nil
}

// PutDefaultMediaQuotaMB sitenin depolama varsayılanını yazar.
func (r *Repo) PutDefaultMediaQuotaMB(mb int, now time.Time) error {
	if err := r.db.Clauses(clause.OnConflict{UpdateAll: true}).Create(&models.SiteSettings{ID: 1, MediaQuotaMB: mb, UpdatedAt: now}).Error; err != nil {
		return fmt.Errorf("put default media quota: %w", err)
	}
	return nil
}

// AddPlatformEvent hesap işlemini değişmez kayda ekler (PC §3.2a).
func (r *Repo) AddPlatformEvent(e *models.PlatformEvent) error {
	return r.db.Create(e).Error
}

// PlatformEventRow son işlemler listesinin satırıdır.
type PlatformEventRow struct {
	ID           int64
	Source       string
	Action       string
	AccountName  string
	AccountEmail string
	ActorName    *string // yalnız panel işlemlerinde
	Detail       models.JSON
	CreatedAt    time.Time
}

// ListPlatformEvents son limit kaydı yeniden eskiye döner.
func (r *Repo) ListPlatformEvents(limit int) ([]PlatformEventRow, error) {
	var rows []PlatformEventRow
	err := r.db.Raw(`SELECT e.id, e.source, e.action, u.name AS account_name, u.email AS account_email, a.name AS actor_name, e.detail, e.created_at
FROM platform_events e JOIN users u ON u.id = e.account_id LEFT JOIN users a ON a.id = e.actor_id ORDER BY e.id DESC LIMIT ?`, limit).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("list platform events: %w", err)
	}
	return rows, nil
}

// PutAccountLink hesabın bağlantısını yazar; eskisinin yerine geçer.
func (r *Repo) PutAccountLink(l *models.AccountLink) error {
	if err := r.db.Clauses(clause.OnConflict{UpdateAll: true}).Create(l).Error; err != nil {
		return fmt.Errorf("put account link: %w", err)
	}
	return nil
}

// FindAccountLink özetten süresi dolmamış bağlantıyı döner; yoksa ErrNotFound.
func (r *Repo) FindAccountLink(hash string, now time.Time) (*models.AccountLink, error) {
	var l models.AccountLink
	if err := r.db.Where("link_hash = ? AND expires_at > ?", hash, now).Take(&l).Error; err != nil {
		return nil, notFound(err)
	}
	return &l, nil
}

// DeleteAccountLink hesabın bekleyen bağlantısını geçersiz kılar.
func (r *Repo) DeleteAccountLink(user uuid.UUID) error {
	if err := r.db.Where("user_id = ?", user).Delete(&models.AccountLink{}).Error; err != nil {
		return fmt.Errorf("delete account link: %w", err)
	}
	return nil
}
