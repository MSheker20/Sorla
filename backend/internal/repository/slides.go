package repository

import (
	"fmt"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
)

// ListQuizSlides quiz'in ara slaytlarını bağlı oldukları soru grubu içinde sırasıyla döner.
func (r *Repo) ListQuizSlides(quizID uuid.UUID) ([]models.QuizSlide, error) {
	var out []models.QuizSlide
	if err := r.db.Where("quiz_id = ?", quizID).Order("position, created_at, id").Limit(1000).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list quiz slides: %w", err)
	}
	return out, nil
}

// FindQuizSlide slaytı döner.
func (r *Repo) FindQuizSlide(id uuid.UUID) (*models.QuizSlide, error) {
	var s models.QuizSlide
	if err := r.db.Where("id = ?", id).Take(&s).Error; err != nil {
		return nil, notFound(err)
	}
	return &s, nil
}

// CreateQuizSlide slaytı yazar.
func (r *Repo) CreateQuizSlide(s *models.QuizSlide) error { return r.db.Create(s).Error }

// UpdateQuizSlide slayt alanlarını yazar.
func (r *Repo) UpdateQuizSlide(id uuid.UUID, fields map[string]any) error {
	return r.db.Model(&models.QuizSlide{}).Where("id = ?", id).Updates(fields).Error
}

// DeleteQuizSlide slaytı siler.
func (r *Repo) DeleteQuizSlide(id uuid.UUID) error {
	return r.db.Where("id = ?", id).Delete(&models.QuizSlide{}).Error
}

// SetQuizSlideGroup slaytları verilen sorunun arkasına (nil: en başa) ids sırasıyla yerleştirir.
func (r *Repo) SetQuizSlideGroup(after *uuid.UUID, ids []uuid.UUID) error {
	for i, id := range ids {
		if err := r.db.Model(&models.QuizSlide{}).Where("id = ?", id).
			Updates(map[string]any{"after_question_id": after, "position": int16(i)}).Error; err != nil {
			return fmt.Errorf("set slide group: %w", err)
		}
	}
	return nil
}

// ListStageSlides etabın ara slaytlarını sırasıyla döner.
func (r *Repo) ListStageSlides(stageID uuid.UUID) ([]models.GameSlide, error) {
	var out []models.GameSlide
	if err := r.db.Where("stage_id = ?", stageID).Order("position, id").Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list stage slides: %w", err)
	}
	return out, nil
}

// FindGameSlide oyun slaytını döner.
func (r *Repo) FindGameSlide(id uuid.UUID) (*models.GameSlide, error) {
	var s models.GameSlide
	if err := r.db.Where("id = ?", id).Take(&s).Error; err != nil {
		return nil, notFound(err)
	}
	return &s, nil
}

// ShownSlideIDs oturumda gösterilmiş slayt kimlikleridir.
func (r *Repo) ShownSlideIDs(sessionID uuid.UUID) (map[uuid.UUID]bool, error) {
	var ids []uuid.UUID
	if err := r.db.Model(&models.SessionSlide{}).Where("session_id = ?", sessionID).Pluck("game_slide_id", &ids).Error; err != nil {
		return nil, fmt.Errorf("shown slides: %w", err)
	}
	out := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		out[id] = true
	}
	return out, nil
}

// MarkSlideShown slaytı oturumda gösterildi olarak işaretler (tekrar gösterimde no-op).
func (r *Repo) MarkSlideShown(row *models.SessionSlide) error {
	return r.db.Exec(`INSERT INTO session_slides (session_id, game_slide_id, shown_at) VALUES (?, ?, ?)
ON CONFLICT DO NOTHING`, row.SessionID, row.GameSlideID, row.ShownAt).Error
}
