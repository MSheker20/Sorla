package repository

import (
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm/clause"
)

// Bu dosya kimlik katmanının (host oturumu, cihaz, display anahtarı, grup kodu) sorgularını
// ve durum yanıtlarının grup/tema/medya okumalarını içerir (PC §3.15–§3.17, §9).

// ---- yarışma

// UpdateCompetition yarışma alanlarını yazar.
func (r *Repo) UpdateCompetition(id uuid.UUID, fields map[string]any) error {
	return r.db.Model(&models.Competition{}).Where("id = ?", id).Updates(fields).Error
}

// ---- host oturumları

// CreateHostSession host oturumunu yazar.
func (r *Repo) CreateHostSession(h *models.HostSession) error {
	return r.db.Create(h).Error
}

// FindHostSessionByHash token özetinden host oturumunu döner.
func (r *Repo) FindHostSessionByHash(hash string) (*models.HostSession, error) {
	var h models.HostSession
	if err := r.db.Where("token_hash = ?", hash).Take(&h).Error; err != nil {
		return nil, notFound(err)
	}
	return &h, nil
}

// ListActiveHostSessions yarışmanın iptal edilmemiş ve süresi dolmamış host oturumlarını,
// last_seen_at artan sırada döner.
func (r *Repo) ListActiveHostSessions(competitionID uuid.UUID, now time.Time) ([]models.HostSession, error) {
	var out []models.HostSession
	err := r.db.Where("competition_id = ? AND revoked_at IS NULL AND expires_at > ?", competitionID, now).
		Order("last_seen_at ASC, id ASC").Limit(100).Find(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list host sessions: %w", err)
	}
	return out, nil
}

// RevokeHostSession tek host oturumunu iptal eder.
func (r *Repo) RevokeHostSession(id uuid.UUID, now time.Time) error {
	return r.db.Model(&models.HostSession{}).Where("id = ? AND revoked_at IS NULL", id).
		Update("revoked_at", now).Error
}

// RevokeCompetitionHostSessions yarışmanın tüm host oturumlarını iptal eder (PIN değişimi).
func (r *Repo) RevokeCompetitionHostSessions(competitionID uuid.UUID, now time.Time) error {
	return r.db.Model(&models.HostSession{}).Where("competition_id = ? AND revoked_at IS NULL", competitionID).
		Update("revoked_at", now).Error
}

// TouchHostSession last_seen_at ve (kayan pencerede) expires_at değerlerini yazar.
func (r *Repo) TouchHostSession(id uuid.UUID, lastSeen, expires time.Time) error {
	return r.db.Model(&models.HostSession{}).Where("id = ?", id).
		Updates(map[string]any{"last_seen_at": lastSeen, "expires_at": expires}).Error
}

// ---- grup ve cihaz

// FindTeam grubu döner.
func (r *Repo) FindTeam(id uuid.UUID) (*models.Team, error) {
	var t models.Team
	if err := r.db.Where("id = ?", id).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// FindTeamByJoinCode normalleştirilmiş kodla grubu döner.
func (r *Repo) FindTeamByJoinCode(code string) (*models.Team, error) {
	var t models.Team
	if err := r.db.Where("join_code = ?", code).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// LockTeam grup satırını FOR UPDATE ile kilitler (cihaz sınırı serileştirmesi).
func (r *Repo) LockTeam(id uuid.UUID) (*models.Team, error) {
	var t models.Team
	if err := r.db.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", id).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// ListTeamsByIDs verilen grupları döner.
func (r *Repo) ListTeamsByIDs(ids []uuid.UUID) ([]models.Team, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	var out []models.Team
	if err := r.db.Where("id IN ?", ids).Limit(200).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list teams: %w", err)
	}
	return out, nil
}

// UpdateTeam grup alanlarını yazar.
func (r *Repo) UpdateTeam(id uuid.UUID, fields map[string]any) error {
	return r.db.Model(&models.Team{}).Where("id = ?", id).Updates(fields).Error
}

// CreateDevice player cihazını yazar.
func (r *Repo) CreateDevice(d *models.PlayerDevice) error {
	return r.db.Create(d).Error
}

// FindDeviceByHash token özetinden cihazı döner.
func (r *Repo) FindDeviceByHash(hash string) (*models.PlayerDevice, error) {
	var d models.PlayerDevice
	if err := r.db.Where("token_hash = ?", hash).Take(&d).Error; err != nil {
		return nil, notFound(err)
	}
	return &d, nil
}

// ListActiveDevices grubun iptal edilmemiş cihazlarını döner.
func (r *Repo) ListActiveDevices(teamID uuid.UUID) ([]models.PlayerDevice, error) {
	var out []models.PlayerDevice
	err := r.db.Where("team_id = ? AND revoked_at IS NULL", teamID).Order("created_at ASC, id ASC").Limit(100).Find(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list devices: %w", err)
	}
	return out, nil
}

// CountActiveDevicesByTeam verilen grupların geçerli cihaz sayılarını döner.
func (r *Repo) CountActiveDevicesByTeam(teamIDs []uuid.UUID) (map[uuid.UUID]int, error) {
	out := map[uuid.UUID]int{}
	if len(teamIDs) == 0 {
		return out, nil
	}
	var rows []struct {
		TeamID uuid.UUID
		N      int
	}
	err := r.db.Model(&models.PlayerDevice{}).Select("team_id, COUNT(*) AS n").
		Where("team_id IN ? AND revoked_at IS NULL", teamIDs).Group("team_id").Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("count devices: %w", err)
	}
	for _, row := range rows {
		out[row.TeamID] = row.N
	}
	return out, nil
}

// RevokeDevice tek cihazı iptal eder; iptal edilen satır sayısını döner.
func (r *Repo) RevokeDevice(id, teamID uuid.UUID, now time.Time) (int64, error) {
	res := r.db.Model(&models.PlayerDevice{}).Where("id = ? AND team_id = ? AND revoked_at IS NULL", id, teamID).
		Update("revoked_at", now)
	return res.RowsAffected, res.Error
}

// RevokeTeamDevices grubun tüm cihazlarını iptal eder.
func (r *Repo) RevokeTeamDevices(teamID uuid.UUID, now time.Time) error {
	return r.db.Model(&models.PlayerDevice{}).Where("team_id = ? AND revoked_at IS NULL", teamID).
		Update("revoked_at", now).Error
}

// TouchDevice last_seen_at yazar.
func (r *Repo) TouchDevice(id uuid.UUID, now time.Time) error {
	return r.db.Model(&models.PlayerDevice{}).Where("id = ?", id).Update("last_seen_at", now).Error
}

// ---- display anahtarları

// CreateDisplayKey display anahtarını yazar.
func (r *Repo) CreateDisplayKey(k *models.DisplayKey) error {
	return r.db.Create(k).Error
}

// FindDisplayKeyByHash anahtar özetinden kaydı döner.
func (r *Repo) FindDisplayKeyByHash(hash string) (*models.DisplayKey, error) {
	var k models.DisplayKey
	if err := r.db.Where("key_hash = ?", hash).Take(&k).Error; err != nil {
		return nil, notFound(err)
	}
	return &k, nil
}

// ListActiveDisplayKeys yarışmanın iptal edilmemiş anahtarlarını döner.
func (r *Repo) ListActiveDisplayKeys(competitionID uuid.UUID) ([]models.DisplayKey, error) {
	var out []models.DisplayKey
	err := r.db.Where("competition_id = ? AND revoked_at IS NULL", competitionID).
		Order("created_at ASC, id ASC").Limit(100).Find(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list display keys: %w", err)
	}
	return out, nil
}

// RevokeDisplayKey anahtarı iptal eder; iptal edilen satır sayısını döner.
func (r *Repo) RevokeDisplayKey(id, competitionID uuid.UUID, now time.Time) (int64, error) {
	res := r.db.Model(&models.DisplayKey{}).Where("id = ? AND competition_id = ? AND revoked_at IS NULL", id, competitionID).
		Update("revoked_at", now)
	return res.RowsAffected, res.Error
}

// TouchDisplayKey last_seen_at yazar.
func (r *Repo) TouchDisplayKey(id uuid.UUID, now time.Time) error {
	return r.db.Model(&models.DisplayKey{}).Where("id = ?", id).Update("last_seen_at", now).Error
}

// ---- oturum seçimi

// FindLatestSession yarışmanın en son oluşturulan oturumunu döner (açık, bitmiş ya da iptal).
func (r *Repo) FindLatestSession(competitionID uuid.UUID) (*models.GameSession, error) {
	var s models.GameSession
	if err := r.db.Where("competition_id = ?", competitionID).Order("created_at DESC, id DESC").Take(&s).Error; err != nil {
		return nil, notFound(err)
	}
	return &s, nil
}

// ---- tema ve medya

// FindTheme temayı döner.
func (r *Repo) FindTheme(id uuid.UUID) (*models.Theme, error) {
	var t models.Theme
	if err := r.db.Where("id = ?", id).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// ListThemeAssets temanın varlıklarını döner.
func (r *Repo) ListThemeAssets(themeID uuid.UUID) ([]models.ThemeAsset, error) {
	var out []models.ThemeAsset
	if err := r.db.Where("theme_id = ?", themeID).Limit(50).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list theme assets: %w", err)
	}
	return out, nil
}

// ListMediaAssets verilen medya kayıtlarını döner.
func (r *Repo) ListMediaAssets(ids []uuid.UUID) ([]models.MediaAsset, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	var out []models.MediaAsset
	if err := r.db.Where("id IN ?", ids).Limit(200).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list media assets: %w", err)
	}
	return out, nil
}

// ---- host_pin_attempts (PC §9.3)

// FindHostPINAttempt (yarışma, istemci anahtarı) sayacını döner; yoksa ErrNotFound. Çağıran yarışma
// satırını FOR UPDATE ile kilitlemiş olmalıdır (aynı yarışmanın denemeleri serileşir).
func (r *Repo) FindHostPINAttempt(competitionID uuid.UUID, clientKey string) (*models.HostPINAttempt, error) {
	var a models.HostPINAttempt
	if err := r.db.Where("competition_id = ? AND client_key = ?", competitionID, clientKey).Take(&a).Error; err != nil {
		return nil, notFound(err)
	}
	return &a, nil
}

// SaveHostPINAttempt sayacı ekler ya da günceller.
func (r *Repo) SaveHostPINAttempt(a *models.HostPINAttempt) error {
	return r.db.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "competition_id"}, {Name: "client_key"}},
		DoUpdates: clause.AssignmentColumns([]string{"failed_count", "locked_until", "updated_at"}),
	}).Create(a).Error
}

// DeleteHostPINAttempt bir istemcinin sayacını siler (başarılı giriş).
func (r *Repo) DeleteHostPINAttempt(competitionID uuid.UUID, clientKey string) error {
	return r.db.Where("competition_id = ? AND client_key = ?", competitionID, clientKey).Delete(&models.HostPINAttempt{}).Error
}

// DeleteHostPINAttempts yarışmanın tüm sayaç ve kilitlerini siler (PIN yeniden belirlendi/kaldırıldı).
func (r *Repo) DeleteHostPINAttempts(competitionID uuid.UUID) error {
	return r.db.Where("competition_id = ?", competitionID).Delete(&models.HostPINAttempt{}).Error
}

// PruneHostPINAttempts yarışmanın kilidi bitmiş ve before'dan beri dokunulmamış sayaçlarını siler
// (tablo, IP çeşitliliğiyle sınırsız büyümesin).
func (r *Repo) PruneHostPINAttempts(competitionID uuid.UUID, before, now time.Time) error {
	return r.db.Where("competition_id = ? AND updated_at < ? AND (locked_until IS NULL OR locked_until < ?)", competitionID, before, now).
		Delete(&models.HostPINAttempt{}).Error
}

// RevokeCompetitionHostSessionByID tek host oturumunu yalnızca verilen yarışmada iptal eder;
// iptal edilen satır sayısını döner (0 = yok, başka yarışmada ya da zaten iptal).
func (r *Repo) RevokeCompetitionHostSessionByID(id, competitionID uuid.UUID, now time.Time) (int64, error) {
	res := r.db.Model(&models.HostSession{}).
		Where("id = ? AND competition_id = ? AND revoked_at IS NULL AND expires_at > ?", id, competitionID, now).
		Update("revoked_at", now)
	return res.RowsAffected, res.Error
}

// SessionSummaryRow oturum listesi satırıdır (admin; oturum içi sızdırıcı alan yok).
type SessionSummaryRow struct {
	ID            uuid.UUID
	StageID       uuid.UUID
	Status        string
	StartedAt     time.Time
	EndedAt       *time.Time
	QuestionCount int
}

// ListSessionSummaries yarışmanın oturumlarını started_at azalan sırada, soru sayısıyla döner.
func (r *Repo) ListSessionSummaries(competitionID uuid.UUID) ([]SessionSummaryRow, error) {
	var out []SessionSummaryRow
	err := r.db.Raw(`SELECT s.id, s.stage_id, s.status, s.started_at, s.ended_at,
		(SELECT COUNT(*) FROM session_questions sq WHERE sq.session_id = s.id) AS question_count
		FROM game_sessions s WHERE s.competition_id = ?
		ORDER BY s.started_at DESC, s.id DESC LIMIT 500`, competitionID).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list session summaries: %w", err)
	}
	return out, nil
}
