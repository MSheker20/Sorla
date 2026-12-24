package repository

import (
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm/clause"
)

// Bu dosya kimlik katmanının (host oturumu, cihaz, bilet, display oturumu, grup kodu) sorgularını
// ve durum yanıtlarının grup/tema/medya okumalarını içerir (PC §3.15–§3.17, §9).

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

// FindHostSession host oturumunu kimliğiyle döner (iptal edilmiş olsa da).
func (r *Repo) FindHostSession(id uuid.UUID) (*models.HostSession, error) {
	var h models.HostSession
	if err := r.db.Where("id = ?", id).Take(&h).Error; err != nil {
		return nil, notFound(err)
	}
	return &h, nil
}

// ListActiveHostSessions oyunun iptal edilmemiş ve süresi dolmamış host oturumlarını,
// last_seen_at artan sırada döner.
func (r *Repo) ListActiveHostSessions(gameID uuid.UUID, now time.Time) ([]models.HostSession, error) {
	var out []models.HostSession
	err := r.db.Where("game_id = ? AND revoked_at IS NULL AND expires_at > ?", gameID, now).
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

// RevokePairedHostSessions root'un doğrudan ya da dolaylı eşleştirdiği geçerli host oturumlarını iptal eder ve
// kimliklerini döner; except ve onun eşleştirdikleri kalır.
func (r *Repo) RevokePairedHostSessions(root, except uuid.UUID, now time.Time) ([]uuid.UUID, error) {
	var out []uuid.UUID
	err := r.db.Raw(`WITH RECURSIVE tree AS (
  SELECT id FROM host_sessions WHERE paired_by = @root AND id <> @except
  UNION SELECT h.id FROM host_sessions h JOIN tree ON h.paired_by = tree.id WHERE h.id <> @except
)
UPDATE host_sessions SET revoked_at = @now WHERE id IN (SELECT id FROM tree) AND revoked_at IS NULL RETURNING id`,
		map[string]any{"root": root, "except": except, "now": now}).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("revoke paired host sessions: %w", err)
	}
	return out, nil
}

// RevokeOwnerSessions owner hesabının bütün oyunlarındaki (biten dahil) host ve display oturumlarını iptal eder ve
// kimliklerini döner (PC §3.15; S42: başka hesabın oyunlarına dokunmaz). Transaction içinde çağrılır: açık
// oyunlar önce kilitlenir ki o sırada süren telefon eşleştirmesi ya da display açılışı ya görülsün ya da iptali görsün.
func (r *Repo) RevokeOwnerSessions(owner uuid.UUID, now time.Time) (hosts, displays []uuid.UUID, err error) {
	var locked []uuid.UUID
	err = r.db.Raw(`SELECT g.id FROM games g LEFT JOIN quizzes q ON q.id = g.quiz_id LEFT JOIN competitions c ON c.id = g.competition_id
WHERE g.status = 'open' AND COALESCE(q.owner_id,c.owner_id) = ? ORDER BY g.id FOR NO KEY UPDATE OF g`, owner).Scan(&locked).Error
	if err != nil {
		return nil, nil, fmt.Errorf("lock owner games: %w", err)
	}
	for table, out := range map[string]*[]uuid.UUID{"host_sessions": &hosts, "display_sessions": &displays} {
		err = r.db.Raw(`UPDATE `+table+` SET revoked_at = ? WHERE revoked_at IS NULL
AND game_id IN (SELECT g.id FROM games g LEFT JOIN quizzes q ON q.id = g.quiz_id LEFT JOIN competitions c ON c.id = g.competition_id WHERE COALESCE(q.owner_id,c.owner_id) = ?)
RETURNING id`, now, owner).Scan(out).Error
		if err != nil {
			return nil, nil, fmt.Errorf("revoke owner %s: %w", table, err)
		}
	}
	return hosts, displays, nil
}

// TouchHostSession last_seen_at ve (kayan pencerede) expires_at değerlerini yazar.
func (r *Repo) TouchHostSession(id uuid.UUID, lastSeen, expires time.Time) error {
	return r.db.Model(&models.HostSession{}).Where("id = ?", id).
		Updates(map[string]any{"last_seen_at": lastSeen, "expires_at": expires}).Error
}

// ---- grup ve cihaz

// FindTeam grubu döner.
func (r *Repo) FindTeam(id uuid.UUID) (*models.GameTeam, error) {
	var t models.GameTeam
	if err := r.db.Where("id = ?", id).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// FindCompetitionTeamByJoinCode normalleştirilmiş kodla hazır grubu döner.
func (r *Repo) FindCompetitionTeamByJoinCode(code string) (*models.CompetitionTeam, error) {
	var t models.CompetitionTeam
	if err := r.db.Where("join_code = ?", code).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// FindGameTeamBySource açık oyundaki, verilen hazır gruptan kopyalanmış grubu döner.
func (r *Repo) FindGameTeamBySource(gameID, competitionTeamID uuid.UUID) (*models.GameTeam, error) {
	var t models.GameTeam
	if err := r.db.Where("game_id = ? AND competition_team_id = ?", gameID, competitionTeamID).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// FindGameTeamByNameKey açık giriş oyunundaki grubu karşılaştırma anahtarıyla bulur.
func (r *Repo) FindGameTeamByNameKey(gameID uuid.UUID, key string) (*models.GameTeam, error) {
	var t models.GameTeam
	if err := r.db.Where("game_id = ? AND name_key = ?", gameID, key).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// LockTeam grup satırını FOR UPDATE ile kilitler (cihaz sınırı serileştirmesi).
func (r *Repo) LockTeam(id uuid.UUID) (*models.GameTeam, error) {
	var t models.GameTeam
	if err := r.db.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", id).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// ListTeamsByIDs verilen grupları döner.
func (r *Repo) ListTeamsByIDs(ids []uuid.UUID) ([]models.GameTeam, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	var out []models.GameTeam
	if err := r.db.Where("id IN ?", ids).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list teams: %w", err)
	}
	return out, nil
}

// UpdateTeam grup alanlarını yazar.
func (r *Repo) UpdateTeam(id uuid.UUID, fields map[string]any) error {
	return r.db.Model(&models.GameTeam{}).Where("id = ?", id).Updates(fields).Error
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

// ---- biletler ve display oturumları (PC §3.17)

// CreateTicket bileti yazar; host oturumu başına aynı türden 3'ten fazla kullanılmamış bilet kalmaz
// (en eskisi kullanılmış sayılır).
func (r *Repo) CreateTicket(t *models.AccessTicket, now time.Time) error {
	if err := r.db.Create(t).Error; err != nil {
		return fmt.Errorf("create ticket: %w", err)
	}
	err := r.db.Exec(`UPDATE access_tickets SET used_at = ? WHERE id IN (
SELECT id FROM access_tickets WHERE created_by_host_session = ? AND kind = ? AND used_at IS NULL
ORDER BY created_at DESC, id DESC OFFSET 3)`, now, t.CreatedByHostSession, t.Kind).Error
	if err != nil {
		return fmt.Errorf("trim tickets: %w", err)
	}
	return nil
}

// ConsumeTicket bileti atomik olarak tek kullanımlık tüketir. Bilet geçerli değilse (yok, türü farklı,
// kullanılmış, süresi dolmuş, üreten host oturumu iptal ya da oyun bitmiş) ErrNotFound döner.
func (r *Repo) ConsumeTicket(hash, kind string, now time.Time) (*models.AccessTicket, error) {
	var out []models.AccessTicket
	err := r.db.Raw(`UPDATE access_tickets t SET used_at = ? FROM host_sessions h, games g
WHERE t.ticket_hash = ? AND t.kind = ? AND t.used_at IS NULL AND t.expires_at > ?
  AND h.id = t.created_by_host_session AND h.revoked_at IS NULL AND h.expires_at > ?
  AND g.id = t.game_id AND g.status = 'open'
RETURNING t.*`, now, hash, kind, now, now).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("consume ticket: %w", err)
	}
	if len(out) == 0 {
		return nil, ErrNotFound
	}
	return &out[0], nil
}

// PruneTickets kullanılmış ya da süresi dolmuş biletleri siler.
func (r *Repo) PruneTickets(now time.Time) error {
	return r.db.Where("used_at IS NOT NULL OR expires_at <= ?", now).Delete(&models.AccessTicket{}).Error
}

// CreateDisplaySession display oturumunu yazar.
func (r *Repo) CreateDisplaySession(d *models.DisplaySession) error {
	return r.db.Create(d).Error
}

// FindDisplaySessionByHash token özetinden display oturumunu döner.
func (r *Repo) FindDisplaySessionByHash(hash string) (*models.DisplaySession, error) {
	var d models.DisplaySession
	if err := r.db.Where("token_hash = ?", hash).Take(&d).Error; err != nil {
		return nil, notFound(err)
	}
	return &d, nil
}

// ListActiveDisplaySessions oyunun iptal edilmemiş display oturumlarını en eski görülen önce döner.
func (r *Repo) ListActiveDisplaySessions(gameID uuid.UUID) ([]models.DisplaySession, error) {
	var out []models.DisplaySession
	err := r.db.Where("game_id = ? AND revoked_at IS NULL", gameID).
		Order("COALESCE(last_seen_at, created_at) ASC, id ASC").Limit(100).Find(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list display sessions: %w", err)
	}
	return out, nil
}

// RevokeDisplaySession display oturumunu iptal eder; iptal edilen satır sayısını döner.
func (r *Repo) RevokeDisplaySession(id, gameID uuid.UUID, now time.Time) (int64, error) {
	res := r.db.Model(&models.DisplaySession{}).Where("id = ? AND game_id = ? AND revoked_at IS NULL", id, gameID).
		Update("revoked_at", now)
	return res.RowsAffected, res.Error
}

// TouchDisplaySession last_seen_at yazar.
func (r *Repo) TouchDisplaySession(id uuid.UUID, now time.Time) error {
	return r.db.Model(&models.DisplaySession{}).Where("id = ?", id).Update("last_seen_at", now).Error
}

// ---- oturum seçimi

// FindLatestSession oyunun en son oluşturulan oturumunu döner (açık, bitmiş ya da iptal).
func (r *Repo) FindLatestSession(gameID uuid.UUID) (*models.GameSession, error) {
	var s models.GameSession
	if err := r.db.Where("game_id = ?", gameID).Order("created_at DESC, id DESC").Take(&s).Error; err != nil {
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

// RevokeGameHostSessionByID tek host oturumunu yalnızca verilen oyunda iptal eder;
// iptal edilen satır sayısını döner (0 = yok, başka oyunda ya da zaten iptal).
func (r *Repo) RevokeGameHostSessionByID(id, gameID uuid.UUID, now time.Time) (int64, error) {
	res := r.db.Model(&models.HostSession{}).
		Where("id = ? AND game_id = ? AND revoked_at IS NULL AND expires_at > ?", id, gameID, now).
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

// ListSessionSummaries oyunun oturumlarını started_at azalan sırada, soru sayısıyla döner.
func (r *Repo) ListSessionSummaries(gameID uuid.UUID) ([]SessionSummaryRow, error) {
	var out []SessionSummaryRow
	err := r.db.Raw(`SELECT s.id, s.stage_id, s.status, s.started_at, s.ended_at,
		(SELECT COUNT(*) FROM session_questions sq WHERE sq.session_id = s.id) AS question_count
		FROM game_sessions s WHERE s.game_id = ?
		ORDER BY s.started_at DESC, s.id DESC LIMIT 500`, gameID).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list session summaries: %w", err)
	}
	return out, nil
}
