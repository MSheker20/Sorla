package services

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

const (
	maxSlideTitleRunes = 120
	maxSlidesPerQuiz   = 100
)

var ruleSlideTitle = textRule{max: maxSlideTitleRunes}

// SlideInput POST /quizzes/:id/slides ve PUT /slides/:id gövdesidir (PUT tam değiştirmedir).
// AfterQuestionID nil: ilk sorudan önce. Position verilirse slayt grubunda o sıraya (0'dan) girer;
// verilmezse yeni grupta sona eklenir, aynı grupta yerinde kalır.
type SlideInput struct {
	AfterQuestionID *uuid.UUID           `json:"after_question_id"`
	Position        *int                 `json:"position"`
	Title           models.LocalizedText `json:"title"`
	ImageAssetID    *uuid.UUID           `json:"image_asset_id"`
	VideoURL        string               `json:"video_url"`
	VideoStartSec   *int                 `json:"video_start_sec"`
	VideoEndSec     *int                 `json:"video_end_sec"`
	VideoAutoplay   bool                 `json:"video_autoplay"`
	ThemeID         *uuid.UUID           `json:"theme_id"` // null = quiz'in teması
}

// buildSlideContent başlığı ve medyayı doğrular; başlık, görsel ya da videodan en az biri gerekir.
func buildSlideContent(r *repository.Repo, quiz *models.Quiz, in SlideInput) (models.SlideContent, error) {
	title, err := normalizeText(in.Title, ruleSlideTitle, quiz.ContentLocales, quiz.DefaultLocale)
	if err != nil {
		return models.SlideContent{}, err
	}
	vid, start, end, auto, err := videoInput(in.VideoURL, in.VideoStartSec, in.VideoEndSec, in.VideoAutoplay, in.ImageAssetID != nil)
	if err != nil {
		return models.SlideContent{}, err
	}
	if len(title) == 0 && in.ImageAssetID == nil && vid == nil {
		return models.SlideContent{}, ErrSlideEmpty
	}
	if err := checkAssets(r, quiz.OwnerID, assetCheck{in.ImageAssetID, "image"}); err != nil {
		return models.SlideContent{}, err
	}
	if in.ThemeID != nil {
		if err := themeMustExist(r, quiz.OwnerID, *in.ThemeID); err != nil {
			return models.SlideContent{}, err
		}
	}
	return models.SlideContent{Title: title, ImageAssetID: in.ImageAssetID, VideoID: vid, VideoStartSec: start,
		VideoEndSec: end, VideoAutoplay: auto, ThemeID: in.ThemeID}, nil
}

// checkAnchor bağlanılan sorunun aynı quiz'de olduğunu doğrular.
func checkAnchor(r *repository.Repo, quizID uuid.UUID, after *uuid.UUID) error {
	if after == nil {
		return nil
	}
	q, err := r.FindQuestion(*after)
	if err != nil || q.QuizID != quizID {
		return ErrValidation
	}
	return nil
}

// placeSlide slaytı (after) grubuna pos sırasıyla (nil: sona) yerleştirir; gruptaki diğerleri kayar.
func placeSlide(r *repository.Repo, quizID uuid.UUID, id uuid.UUID, after *uuid.UUID, pos *int) error {
	all, err := r.ListQuizSlides(quizID)
	if err != nil {
		return err
	}
	var group []uuid.UUID
	for _, s := range all {
		if s.ID != id && sameAnchor(s.AfterQuestionID, after) {
			group = append(group, s.ID)
		}
	}
	at := len(group)
	if pos != nil && *pos >= 0 && *pos < at {
		at = *pos
	}
	group = slices.Insert(group, at, id)
	return r.SetQuizSlideGroup(after, group)
}

func sameAnchor(a, b *uuid.UUID) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

// ListSlides quiz'in ara slaytlarını döner.
func (s *Studio) ListSlides(ctx context.Context, quizID uuid.UUID) ([]models.QuizSlide, error) {
	r := s.store.Repo(ctx)
	if _, err := r.FindQuiz(quizID); err != nil {
		return nil, mapRepoErr(err)
	}
	return r.ListQuizSlides(quizID)
}

// CreateSlide ara slayt ekler.
func (s *Studio) CreateSlide(ctx context.Context, quizID uuid.UUID, in SlideInput) (*models.QuizSlide, error) {
	var out *models.QuizSlide
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		quiz, err := r.LockQuiz(quizID)
		if err != nil {
			return mapRepoErr(err)
		}
		existing, err := r.ListQuizSlides(quizID)
		if err != nil {
			return err
		}
		if len(existing) >= maxSlidesPerQuiz {
			return ErrSlideLimit
		}
		content, err := buildSlideContent(r, quiz, in)
		if err != nil {
			return err
		}
		if err := checkAnchor(r, quizID, in.AfterQuestionID); err != nil {
			return err
		}
		now := s.clock.Now()
		sl := models.QuizSlide{ID: uuid.New(), QuizID: quizID, AfterQuestionID: in.AfterQuestionID, SlideContent: content,
			CreatedAt: now, UpdatedAt: now}
		if err := r.CreateQuizSlide(&sl); err != nil {
			return fmt.Errorf("create slide: %w", err)
		}
		if err := placeSlide(r, quizID, sl.ID, in.AfterQuestionID, in.Position); err != nil {
			return err
		}
		if err := r.TouchQuiz(quizID, now); err != nil {
			return err
		}
		out, err = r.FindQuizSlide(sl.ID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// UpdateSlide slaytın içeriğini ve yerini tam değiştirir.
func (s *Studio) UpdateSlide(ctx context.Context, id uuid.UUID, in SlideInput) (*models.QuizSlide, error) {
	var out *models.QuizSlide
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		cur, err := r.FindQuizSlide(id)
		if err != nil {
			return mapRepoErr(err)
		}
		quiz, err := r.LockQuiz(cur.QuizID)
		if err != nil {
			return mapRepoErr(err)
		}
		content, err := buildSlideContent(r, quiz, in)
		if err != nil {
			return err
		}
		if err := checkAnchor(r, quiz.ID, in.AfterQuestionID); err != nil {
			return err
		}
		now := s.clock.Now()
		if err := r.UpdateQuizSlide(id, map[string]any{"title": content.Title, "image_asset_id": content.ImageAssetID,
			"video_id": content.VideoID, "video_start_sec": content.VideoStartSec, "video_end_sec": content.VideoEndSec,
			"video_autoplay": content.VideoAutoplay, "theme_id": content.ThemeID, "updated_at": now}); err != nil {
			return fmt.Errorf("update slide: %w", err)
		}
		if !sameAnchor(cur.AfterQuestionID, in.AfterQuestionID) || in.Position != nil {
			if err := placeSlide(r, quiz.ID, id, in.AfterQuestionID, in.Position); err != nil {
				return err
			}
		}
		if err := r.TouchQuiz(quiz.ID, now); err != nil {
			return err
		}
		out, err = r.FindQuizSlide(id)
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// DeleteSlide slaytı siler.
func (s *Studio) DeleteSlide(ctx context.Context, id uuid.UUID) error {
	return s.store.InTx(ctx, func(r *repository.Repo) error {
		cur, err := r.FindQuizSlide(id)
		if err != nil {
			return mapRepoErr(err)
		}
		if _, err := r.LockQuiz(cur.QuizID); err != nil {
			return mapRepoErr(err)
		}
		if err := r.DeleteQuizSlide(id); err != nil {
			return fmt.Errorf("delete slide: %w", err)
		}
		return r.TouchQuiz(cur.QuizID, s.clock.Now())
	})
}

// reanchorSlides silinecek sorunun arkasındaki slaytları bir önceki sorunun (yoksa en başın)
// grubunun sonuna taşır; slayt sırada yerini korur. Quiz kilitli çağrılmalıdır.
func reanchorSlides(r *repository.Repo, quizID, deleted uuid.UUID) error {
	slides, err := r.ListQuizSlides(quizID)
	if err != nil {
		return err
	}
	var moving []uuid.UUID
	for _, s := range slides {
		if s.AfterQuestionID != nil && *s.AfterQuestionID == deleted {
			moving = append(moving, s.ID)
		}
	}
	if len(moving) == 0 {
		return nil
	}
	qs, err := r.ListQuizQuestions(quizID)
	if err != nil {
		return err
	}
	var prev *uuid.UUID
	for i, q := range qs {
		if q.ID == deleted && i > 0 {
			p := qs[i-1].ID
			prev = &p
		}
	}
	var group []uuid.UUID
	for _, s := range slides {
		if sameAnchor(s.AfterQuestionID, prev) {
			group = append(group, s.ID)
		}
	}
	return r.SetQuizSlideGroup(prev, append(group, moving...))
}

// copyGameSlides quiz slaytlarını oyuna dondurur: bir soruya bağlı slayt o sorunun kopyasının
// etabına, en baştaki slaytlar ilk etabın başına gider. Oyunda olmayan soruya bağlı slayt atlanır.
func copyGameSlides(slides []models.QuizSlide, gameID uuid.UUID, firstStage uuid.UUID, byQuestion map[uuid.UUID]models.GameQuestion,
	now time.Time) []models.GameSlide {
	out := make([]models.GameSlide, 0, len(slides))
	for _, s := range slides {
		gs := models.GameSlide{ID: uuid.New(), GameID: gameID, StageID: firstStage, Position: s.Position,
			SlideContent: s.SlideContent, CreatedAt: now}
		if s.AfterQuestionID != nil {
			gq, ok := byQuestion[*s.AfterQuestionID]
			if !ok {
				continue
			}
			id := gq.ID
			gs.StageID, gs.AfterGameQuestionID = *gq.StageID, &id // byQuestion yalnız etap sorularını tutar
		}
		out = append(out, gs)
	}
	return out
}
