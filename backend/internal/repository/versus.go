package repository

import (
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm/clause"
)

// Bu dosya "O mu bu mu" (versus) sorgularıdır (PC §3.8b).

// LoadEntries soruların Entries alanını konum sırasıyla doldurur.
func (r *Repo) LoadEntries(qs []models.Question) error {
	index := map[uuid.UUID]int{}
	ids := make([]uuid.UUID, 0, len(qs))
	for i, q := range qs {
		index[q.ID] = i
		ids = append(ids, q.ID)
	}
	if len(ids) == 0 {
		return nil
	}
	var rows []models.QuestionEntry
	if err := r.db.Where("question_id IN ?", ids).Order("question_id, position").Find(&rows).Error; err != nil {
		return fmt.Errorf("load entries: %w", err)
	}
	for _, e := range rows {
		q := &qs[index[e.QuestionID]]
		q.Entries = append(q.Entries, e)
	}
	return nil
}

// ReplaceEntries sorunun girişlerini verilen tam listeyle değiştirir.
func (r *Repo) ReplaceEntries(questionID uuid.UUID, entries []models.EntryContent) error {
	if err := r.db.Where("question_id = ?", questionID).Delete(&models.QuestionEntry{}).Error; err != nil {
		return fmt.Errorf("delete entries: %w", err)
	}
	rows := make([]models.QuestionEntry, len(entries))
	for i, e := range entries {
		rows[i] = models.QuestionEntry{ID: uuid.New(), QuestionID: questionID, EntryContent: e}
	}
	return CreateRows(r, rows)
}

// CopyEntries bir sorunun girişlerini başka soruya kopyalar.
func (r *Repo) CopyEntries(from, to uuid.UUID) error {
	if err := r.db.Exec(`INSERT INTO question_entries (question_id, position, text, image_asset_id)
SELECT ?::uuid, position, text, image_asset_id FROM question_entries WHERE question_id = ?`, to, from).Error; err != nil {
		return fmt.Errorf("copy entries: %w", err)
	}
	return nil
}

// ListGameEntries oyun sorusunun girişlerini konum sırasıyla döner.
func (r *Repo) ListGameEntries(gameQuestionID uuid.UUID) ([]models.GameEntry, error) {
	var out []models.GameEntry
	if err := r.db.Where("game_question_id = ?", gameQuestionID).Order("position").Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list game entries: %w", err)
	}
	return out, nil
}

// ListMatches oturum sorusunun eşleşmelerini oynanma sırasıyla döner.
func (r *Repo) ListMatches(sqID uuid.UUID) ([]models.VersusMatch, error) {
	var out []models.VersusMatch
	if err := r.db.Where("sq_id = ?", sqID).Order("round, slot").Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list matches: %w", err)
	}
	return out, nil
}

// FindMatch eşleşmeyi döner.
func (r *Repo) FindMatch(id uuid.UUID) (*models.VersusMatch, error) {
	var m models.VersusMatch
	if err := r.db.Where("id = ?", id).Take(&m).Error; err != nil {
		return nil, notFound(err)
	}
	return &m, nil
}

// UpdateMatch eşleşmenin verilen sütunlarını yazar.
func (r *Repo) UpdateMatch(id uuid.UUID, fields map[string]any) error {
	res := r.db.Model(&models.VersusMatch{}).Where("id = ?", id).Updates(fields)
	if res.Error != nil {
		return fmt.Errorf("update match: %w", res.Error)
	}
	if res.RowsAffected != 1 {
		return ErrNotFound
	}
	return nil
}

// FindVoteByRequest eşleşmede aynı request_id ile yazılmış oyu döner.
func (r *Repo) FindVoteByRequest(matchID, requestID uuid.UUID) (*models.VersusVote, error) {
	var v models.VersusVote
	if err := r.db.Where("match_id = ? AND request_id = ?", matchID, requestID).Take(&v).Error; err != nil {
		return nil, notFound(err)
	}
	return &v, nil
}

// InsertVote oyu ON CONFLICT DO NOTHING ile ekler; çakışmada false döner, transaction bozulmaz.
func (r *Repo) InsertVote(v *models.VersusVote) (bool, error) {
	res := r.db.Clauses(clause.OnConflict{DoNothing: true}).Create(v)
	if res.Error != nil {
		return false, fmt.Errorf("insert vote: %w", res.Error)
	}
	return res.RowsAffected == 1, nil
}

// ListValidVotes eşleşmenin geçerli oylarını veriliş sırasıyla döner.
func (r *Repo) ListValidVotes(matchID uuid.UUID) ([]models.VersusVote, error) {
	var out []models.VersusVote
	if err := r.db.Where("match_id = ? AND voided_at IS NULL", matchID).Order("accepted_at, id").Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list votes: %w", err)
	}
	return out, nil
}

// VoidVotes eşleşmenin geçerli oylarını geçersiz sayar; satır silinmez.
func (r *Repo) VoidVotes(matchID uuid.UUID, at time.Time) error {
	err := r.db.Model(&models.VersusVote{}).Where("match_id = ? AND voided_at IS NULL", matchID).Update("voided_at", at).Error
	if err != nil {
		return fmt.Errorf("void votes: %w", err)
	}
	return nil
}

// Champion yalnız oylamadan oluşan oyunun son oylamasını kazanan giriştir.
type Champion struct {
	Question     models.LocalizedText `gorm:"type:jsonb" json:"question"`
	Text         models.LocalizedText `gorm:"type:jsonb" json:"text"`
	ImageAssetID *uuid.UUID           `json:"image_asset_id,omitempty"`
}

// VoteOnlyChampion oyunda tamamlanmış oylama varsa ve başka tipte açılmış soru yoksa son oylamanın
// şampiyonunu döner; yoksa nil (PC §5.1).
func (r *Repo) VoteOnlyChampion(gameID uuid.UUID) (*Champion, error) {
	var out []Champion
	err := r.db.Raw(`
WITH played AS (
  SELECT sq.id, sq.ordinal, st.position AS stage, q.type, q.text
  FROM session_questions sq
  JOIN game_sessions s ON s.id = sq.session_id AND s.status <> 'aborted'
  JOIN game_stages st ON st.id = s.stage_id
  JOIN game_questions q ON q.id = sq.game_question_id
  WHERE s.game_id = ? AND sq.status = 'revealed'
)
SELECT p.text AS question, e.text, e.image_asset_id
FROM played p
JOIN versus_matches m ON m.sq_id = p.id
JOIN game_entries e ON e.id = m.winner_entry_id
WHERE NOT EXISTS (SELECT 1 FROM played WHERE type <> 'versus')
ORDER BY p.stage DESC, p.ordinal DESC, m.round DESC
LIMIT 1`, gameID).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("vote only champion: %w", err)
	}
	if len(out) == 0 {
		return nil, nil
	}
	return &out[0], nil
}

// VersusExportRow sonuçlanmış bir eşleşmedir (sonuç dosyası ve oyun özeti). Bay'de ikinci giriş boştur.
type VersusExportRow struct {
	Ordinal   int
	Question  models.LocalizedText `gorm:"type:jsonb"`
	Round     int
	EntryA    models.LocalizedText `gorm:"type:jsonb"`
	EntryB    models.LocalizedText `gorm:"type:jsonb"`
	Winner    models.LocalizedText `gorm:"type:jsonb"`
	VotesA    int
	VotesB    int
	DecidedBy string
	Champion  bool // tamamlanmış oylamanın finali
}

// SessionVersusExport oturumun sonuçlanmış eşleşmelerini oynanma sırasıyla döner. Sayım sonuçtakiyle
// aynıdır: geçersiz oylar ve eşleşme kapanmadan çekilen grupların oyları girmez.
func (r *Repo) SessionVersusExport(sessionID uuid.UUID) ([]VersusExportRow, error) {
	var out []VersusExportRow
	err := r.db.Raw(`
SELECT sq.ordinal, q.text AS question, m.round, a.text AS entry_a, COALESCE(b.text, '{}'::jsonb) AS entry_b, w.text AS winner,
       COALESCE(v.a, 0) AS votes_a, COALESCE(v.b, 0) AS votes_b, m.decided_by,
       sq.status = 'revealed' AND NOT EXISTS (SELECT 1 FROM versus_matches n WHERE n.sq_id = m.sq_id AND n.round > m.round) AS champion
FROM versus_matches m
JOIN session_questions sq ON sq.id = m.sq_id
JOIN game_sessions s ON s.id = sq.session_id
JOIN game_questions q ON q.id = sq.game_question_id
JOIN game_entries a ON a.id = m.entry_a_id
JOIN game_entries w ON w.id = m.winner_entry_id
LEFT JOIN game_entries b ON b.id = m.entry_b_id
LEFT JOIN LATERAL (
  SELECT COUNT(*) FILTER (WHERE x.entry_id = m.entry_a_id)::int AS a, COUNT(*) FILTER (WHERE x.entry_id = m.entry_b_id)::int AS b
  FROM versus_votes x JOIN stage_teams st ON st.stage_id = s.stage_id AND st.team_id = x.team_id
  WHERE x.match_id = m.id AND x.voided_at IS NULL AND (st.status <> 'withdrawn' OR st.withdrawn_at > m.closed_at)
) v ON TRUE
WHERE sq.session_id = ?
ORDER BY sq.ordinal, m.round, m.slot`, sessionID).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("session versus export: %w", err)
	}
	return out, nil
}
