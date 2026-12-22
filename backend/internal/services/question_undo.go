package services

import (
	"context"
	"fmt"
	"sync"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// undoTTL silinen sorunun geri alınabildiği süredir; arayüz "Geri al"ı bundan çok daha kısa gösterir.
const undoTTL = 10 * time.Minute

// deletedQuestion silinen sorunun aynı kimliklerle yeniden kurulmasına yeten kopyadır.
type deletedQuestion struct {
	question models.Question
	options  []models.Option
	slides   []uuid.UUID // soruya bağlı ara slaytlar, sırasıyla
	at       time.Time
}

// questionTrash son silinen soruları bellekte tutar.
// shortcut: API yeniden başlarsa geri alma düşer ve tek replica varsayılır, ikinci replica gelirse tabloya taşınır.
type questionTrash struct {
	mu   sync.Mutex
	rows map[uuid.UUID]*deletedQuestion
}

func (t *questionTrash) put(id uuid.UUID, d *deletedQuestion, now time.Time) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.rows == nil {
		t.rows = map[uuid.UUID]*deletedQuestion{}
	}
	for k, v := range t.rows {
		if now.Sub(v.at) > undoTTL {
			delete(t.rows, k)
		}
	}
	d.at = now
	t.rows[id] = d
}

func (t *questionTrash) get(id uuid.UUID, now time.Time) *deletedQuestion {
	t.mu.Lock()
	defer t.mu.Unlock()
	if d := t.rows[id]; d != nil && now.Sub(d.at) <= undoTTL {
		return d
	}
	return nil
}

func (t *questionTrash) drop(id uuid.UUID) {
	t.mu.Lock()
	defer t.mu.Unlock()
	delete(t.rows, id)
}

func keepQuestion(r *repository.Repo, q models.Question) (*deletedQuestion, error) {
	qs := []models.Question{q}
	if err := r.LoadEntries(qs); err != nil {
		return nil, err
	}
	opts, err := listOptions(r, q.ID)
	if err != nil {
		return nil, err
	}
	slides, err := r.ListQuizSlides(q.QuizID)
	if err != nil {
		return nil, err
	}
	d := &deletedQuestion{question: qs[0], options: opts}
	for _, sl := range slides {
		if sl.AfterQuestionID != nil && *sl.AfterQuestionID == q.ID {
			d.slides = append(d.slides, sl.ID)
		}
	}
	return d, nil
}

// RestoreQuestion az önce silinen soruyu aynı kimlik, yer, tema ve slaytlarıyla geri koyar. Süresi geçmiş ya da
// zaten geri alınmış soru ErrNotFound'dur.
func (s *Studio) RestoreQuestion(ctx context.Context, quizID, id uuid.UUID) ([]QuestionView, error) {
	d := s.trash.get(id, s.clock.Now())
	if d == nil || d.question.QuizID != quizID {
		return nil, ErrNotFound
	}
	var out []QuestionView
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		if _, err := r.LockQuiz(quizID); err != nil {
			return mapRepoErr(err)
		}
		n, err := r.CountQuizQuestions(quizID)
		if err != nil {
			return fmt.Errorf("count questions: %w", err)
		}
		if n >= maxQuestionsPerQuiz {
			return ErrQuestionLimit
		}
		now := s.clock.Now()
		q := d.question
		q.Position, q.UpdatedAt = min(q.Position, int16(n)), now
		if err := r.ShiftQuestionsAfter(quizID, q.Position-1); err != nil {
			return err
		}
		if err := r.CreateQuestion(&q); err != nil {
			return restoreErr(err)
		}
		if err := repository.CreateRows(r, d.options); err != nil {
			return restoreErr(err)
		}
		if err := repository.CreateRows(r, d.question.Entries); err != nil {
			return restoreErr(err)
		}
		if err := returnSlides(r, quizID, q, d.slides); err != nil {
			return err
		}
		if err := r.TouchQuiz(quizID, now); err != nil {
			return err
		}
		out, err = listQuestionViews(r, quizID)
		return err
	})
	if err != nil {
		return nil, err
	}
	s.trash.drop(id)
	return out, nil
}

// restoreErr bu arada silinen medya/temaya bağlı ya da ikinci kez gelen geri almayı ayırt eder.
func restoreErr(err error) error {
	if repository.IsForeignKeyViolation(err) {
		return ErrValidation
	}
	if repository.IsUniqueViolation(err, "") {
		return ErrNotFound
	}
	return fmt.Errorf("restore question: %w", err)
}

// returnSlides silmenin önceki soruya taşıdığı slaytları geri bağlar; bu arada silinen ya da başka yere taşınan kalır.
func returnSlides(r *repository.Repo, quizID uuid.UUID, q models.Question, ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	qs, err := r.ListQuizQuestions(quizID)
	if err != nil {
		return err
	}
	var prev *uuid.UUID
	for i := range qs {
		if qs[i].ID == q.ID && i > 0 {
			prev = &qs[i-1].ID
		}
	}
	slides, err := r.ListQuizSlides(quizID)
	if err != nil {
		return err
	}
	mine := map[uuid.UUID]bool{}
	for _, id := range ids {
		mine[id] = true
	}
	var back, stay []uuid.UUID
	for _, sl := range slides {
		switch {
		case !sameAnchor(sl.AfterQuestionID, prev):
		case mine[sl.ID]:
			back = append(back, sl.ID)
		default:
			stay = append(stay, sl.ID)
		}
	}
	if err := r.SetQuizSlideGroup(prev, stay); err != nil {
		return err
	}
	return r.SetQuizSlideGroup(&q.ID, back)
}
