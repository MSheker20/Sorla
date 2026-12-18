package repository

import (
	"fmt"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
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
