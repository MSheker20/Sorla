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
