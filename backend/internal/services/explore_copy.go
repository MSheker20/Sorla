package services

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya Keşfet'ten kopyalamadır. Kaynak bir transaction'da okunur, medya eklenir, kopya ikinci transaction'da yazılır;
// kaynak ile hedef birlikte kilitlenmez: karşılıklı kopyalar kilitlenirdi.

// ErrOwnQuiz kişi kendi quiz'ini kopyalayamaz ve bildiremez.
var ErrOwnQuiz = newErr("own_quiz")

// CopyInput POST /explore/quizzes/:id/copy gövdesidir. QuestionIDs nil ise quiz'in tamamı kopyalanır. Title yalnız seçilen
// sorulardan yeni quiz açılırken verilir ve kaynağın varsayılan dilindeki addır; nil ise kaynağın adı kullanılır.
type CopyInput struct {
	RequestID    uuid.UUID    `json:"request_id"`
	QuestionIDs  *[]uuid.UUID `json:"question_ids"`
	TargetQuizID *uuid.UUID   `json:"target_quiz_id"`
	Title        *string      `json:"title"`
}

func (in CopyInput) validate() error {
	if in.RequestID == uuid.Nil || (in.TargetQuizID != nil && in.QuestionIDs == nil) ||
		(in.Title != nil && (in.QuestionIDs == nil || in.TargetQuizID != nil)) {
		return ErrValidation
	}
	if in.QuestionIDs == nil {
		return nil
	}
	ids := *in.QuestionIDs
	seen := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		seen[id] = true
	}
	if len(ids) == 0 || len(ids) > maxQuestionsPerQuiz || len(seen) != len(ids) {
		return ErrValidation
	}
	return nil
}

// copySource kopyalanacak içeriktir; temalar okunurken sistem temasına indirilmiştir.
type copySource struct {
	quiz    models.Quiz
	title   models.LocalizedText // kopyanın adı; quiz.Title kaynağın adı kalır, sahibine giden bildirim onu kullanır
	content *quizContent
	slides  []models.QuizSlide
	assets  []models.MediaAsset
	reset   bool // en az bir özel tema düştü
}

// Copy görünen quiz'i ya da seçilen sorularını hesaba kopyalar. Aynı RequestID ikinci kopya açmaz: ilk sonuç ve
// replay=true döner, quiz o arada Keşfet'ten kalkmış olsa da.
func (x *Explore) Copy(ctx context.Context, account, id uuid.UUID, in CopyInput) (out *models.QuizCopy, replay bool, err error) {
	if err := in.validate(); err != nil {
		return nil, false, err
	}
	previous := func() (*models.QuizCopy, error) { return x.repo(ctx).FindQuizCopy(account, in.RequestID) }
	if done, err := previous(); err == nil {
		return done, true, nil
	} else if !errors.Is(err, repository.ErrNotFound) {
		return nil, false, err
	}
	src, err := x.readCopySource(ctx, account, id, in)
	if err != nil {
		return nil, false, err
	}
	if in.TargetQuizID != nil { // medya yazılmadan önce: hedef yoksa ya da doluysa boşuna kopyalanmasın
		if err := x.studio.store.InTx(ctx, func(r *repository.Repo) error {
			_, err := copyTarget(r, account, *in.TargetQuizID, len(src.content.questions))
			return err
		}); err != nil {
			return nil, false, err
		}
	}
	assets, created, missing, err := x.copyMedia(ctx, account, src.assets)
	defer func() {
		if err == nil && !replay {
			return
		}
		for _, id := range created { // istemci bağlantıyı kesse de temizlik tamamlanır
			if derr := x.media.DeleteMedia(context.WithoutCancel(ctx), id); derr != nil {
				slog.WarnContext(ctx, "copy cleanup", "err", derr)
			}
		}
	}()
	if err != nil {
		return nil, false, err
	}
	err = x.studio.store.InTx(ctx, func(r *repository.Repo) error {
		out = &models.QuizCopy{SourceQuizID: id, AccountID: account, RequestID: in.RequestID, QuestionCount: len(src.content.questions),
			MissingMedia: missing, ThemeReset: src.reset, CreatedAt: x.now()}
		if err := x.writeCopy(r, account, in, src, assets, out); err != nil {
			return err
		}
		return x.recordCopy(r, src.quiz, out)
	})
	switch {
	case repository.IsUniqueViolation(err, models.ConstraintQuizCopyRequest):
		if out, err = previous(); err != nil {
			return nil, false, err
		}
		return out, true, nil
	case repository.IsForeignKeyViolationOn(err, "source_quiz"):
		return nil, false, ErrNotFound // kaynak bu arada silindi
	case repository.IsForeignKeyViolation(err):
		return nil, false, ErrValidation // medya ya da sistem teması bu arada silindi
	case err != nil:
		return nil, false, err
	}
	return out, false, nil
}

func (x *Explore) readCopySource(ctx context.Context, account, id uuid.UUID, in CopyInput) (*copySource, error) {
	var src *copySource
	err := x.studio.store.InTx(ctx, func(r *repository.Repo) error {
		q, err := r.ShareLockQuiz(id) // yarım düzenleme okunmasın
		if err != nil {
			return mapRepoErr(err)
		}
		if _, err := r.FindVisibleQuiz(id, x.now()); err != nil {
			return mapRepoErr(err)
		}
		if q.OwnerID == account {
			return ErrOwnQuiz
		}
		src = &copySource{quiz: *q, title: q.Title}
		if in.Title != nil {
			def := q.DefaultLocale
			if src.title, err = normalizeText(models.LocalizedText{def: *in.Title}, ruleTitle, []string{def}, def); err != nil {
				return err
			}
		}
		if src.content, err = loadQuizContent(r, id); err != nil {
			return err
		}
		if in.QuestionIDs == nil {
			src.slides, err = r.ListQuizSlides(id)
		} else {
			err = src.keep(*in.QuestionIDs)
		}
		if err != nil {
			return err
		}
		assets, themes := contentRefs(src.content, src.slides)
		if in.TargetQuizID == nil {
			assets, themes = append(assets, q.CoverAssetID), append(themes, q.ThemeID)
		}
		if src.assets, err = mediaAssets(r, assets); err != nil {
			return err
		}
		system, err := systemThemes(r, themes)
		if err != nil {
			return err
		}
		src.reset = hasCustomTheme(themes, system)
		src.quiz.ThemeID = system(q.ThemeID)
		for i := range src.content.questions {
			src.content.questions[i].ThemeID = system(src.content.questions[i].ThemeID)
		}
		for i := range src.slides {
			src.slides[i].ThemeID = system(src.slides[i].ThemeID)
		}
		return nil
	})
	return src, err
}

// keep içeriği seçilen sorulara indirir; sıra kaynaktaki sıradır. Quiz'de olmayan soru ErrValidation'dır.
func (s *copySource) keep(ids []uuid.UUID) error {
	s.content.questions = slices.DeleteFunc(s.content.questions, func(q models.Question) bool { return !slices.Contains(ids, q.ID) })
	if len(s.content.questions) != len(ids) {
		return ErrValidation
	}
	return nil
}

// copyTarget hedef quiz'i kilitler ve n soruluk yer olduğunu denetler.
func copyTarget(r *repository.Repo, account, id uuid.UUID, n int) (*models.Quiz, error) {
	q, err := r.LockQuiz(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if q.OwnerID != account || q.IsDemo {
		return nil, ErrNotFound
	}
	have, err := r.CountQuizQuestions(id)
	if err != nil {
		return nil, fmt.Errorf("count questions: %w", err)
	}
	if int(have)+n > maxQuestionsPerQuiz {
		return nil, ErrQuestionLimit
	}
	return q, nil
}

// copyMedia medyayı hesabın kütüphanesine ekler: kaynak kimlik → hesaptaki kimlik. Diskte dosyası olmayan sayılır ve atlanır.
func (x *Explore) copyMedia(ctx context.Context, account uuid.UUID, src []models.MediaAsset) (ids map[uuid.UUID]uuid.UUID, created []uuid.UUID, missing int, err error) {
	ids = make(map[uuid.UUID]uuid.UUID, len(src))
	for _, a := range src {
		if a.OwnerID == nil { // sistem medyası ortaktır
			ids[a.ID] = a.ID
			continue
		}
		if x.media == nil {
			missing++
			continue
		}
		id, isNew, err := x.media.copyAsset(ctx, account, a)
		if errors.Is(err, ErrFileMissing) {
			missing++
			continue
		}
		if err != nil {
			return nil, created, missing, err
		}
		if isNew {
			created = append(created, id)
		}
		ids[a.ID] = id
	}
	return ids, created, missing, nil
}

// writeCopy içeriği yeni quiz'e ya da hedefin sonuna yeni kimliklerle yazar.
func (x *Explore) writeCopy(r *repository.Repo, account uuid.UUID, in CopyInput, src *copySource, assets map[uuid.UUID]uuid.UUID, out *models.QuizCopy) error {
	now := x.now()
	asset := func(id *uuid.UUID) *uuid.UUID {
		if id == nil {
			return nil
		}
		to, ok := assets[*id]
		if !ok {
			return nil
		}
		return &to
	}
	first := int16(0)
	if in.TargetQuizID != nil {
		target, err := copyTarget(r, account, *in.TargetQuizID, len(src.content.questions))
		if err != nil {
			return err
		}
		if first, err = r.NextQuestionPosition(target.ID); err != nil {
			return fmt.Errorf("next question position: %w", err)
		}
		if err := r.TouchQuiz(target.ID, now); err != nil {
			return err
		}
		out.ResultQuizID = target.ID
	} else {
		s := src.quiz
		q := models.Quiz{ID: uuid.New(), OwnerID: account, Title: src.title, Description: s.Description, ContentLocales: s.ContentLocales, DefaultLocale: s.DefaultLocale,
			AnswerMode: s.AnswerMode, PlayersEnabled: s.PlayersEnabled, OptionsWithTimer: s.OptionsWithTimer, GrandFinal: s.GrandFinal,
			ThemeID: s.ThemeID, CoverAssetID: asset(s.CoverAssetID), Visibility: models.VisibilityPrivate, CreatedAt: now, UpdatedAt: now}
		if err := r.CreateQuiz(&q); err != nil {
			return fmt.Errorf("copy quiz: %w", err)
		}
		out.ResultQuizID = q.ID
	}
	return copyContent(r, out.ResultQuizID, first, src, asset, now)
}

func copyContent(r *repository.Repo, quiz uuid.UUID, first int16, src *copySource, asset func(*uuid.UUID) *uuid.UUID, now time.Time) error {
	ids := make(map[uuid.UUID]uuid.UUID, len(src.content.questions))
	var questions []models.Question
	var options []models.Option
	var entries []models.QuestionEntry
	for i, q := range src.content.questions {
		from := q.ID
		q.ID, q.QuizID, q.Position, q.CreatedAt, q.UpdatedAt = uuid.New(), quiz, first+int16(i), now, now
		q.ImageAssetID, q.AudioAssetID = asset(q.ImageAssetID), asset(q.AudioAssetID)
		ids[from] = q.ID
		for _, o := range src.content.options[from] {
			o.ID, o.QuestionID, o.AudioAssetID, o.CreatedAt, o.UpdatedAt = uuid.New(), q.ID, asset(o.AudioAssetID), now, now
			options = append(options, o)
		}
		for _, e := range q.Entries {
			e.ID, e.QuestionID, e.ImageAssetID = uuid.New(), q.ID, asset(e.ImageAssetID)
			entries = append(entries, e)
		}
		questions = append(questions, q)
	}
	var slides []models.QuizSlide
	for _, s := range src.slides {
		if s.ImageAssetID != nil && asset(s.ImageAssetID) == nil && len(s.Title) == 0 && s.VideoID == nil {
			continue // yalnız görselden oluşan slaytın dosyası yoktu (missing_media'da sayıldı)
		}
		s.ID, s.QuizID, s.ImageAssetID, s.CreatedAt, s.UpdatedAt = uuid.New(), quiz, asset(s.ImageAssetID), now, now
		if s.AfterQuestionID != nil {
			after := ids[*s.AfterQuestionID]
			s.AfterQuestionID = &after
		}
		slides = append(slides, s)
	}
	if err := repository.CreateRows(r, questions); err != nil {
		return err
	}
	if err := repository.CreateRows(r, options); err != nil {
		return err
	}
	if err := repository.CreateRows(r, entries); err != nil {
		return err
	}
	return repository.CreateRows(r, slides)
}

// copyNotice quiz_copied bildirimidir; Count okunmamış satırda toplanır.
type copyNotice struct {
	quizNotice
	Count int `json:"count"`
}

// recordCopy kopyayı kaydeder; hesabın bu quiz'i ilk kopyalayışıysa sahibine bildirir.
func (x *Explore) recordCopy(r *repository.Repo, source models.Quiz, c *models.QuizCopy) error {
	before, err := r.HasQuizCopy(c.AccountID, c.SourceQuizID)
	if err != nil {
		return err
	}
	if err := r.CreateQuizCopy(c); err != nil || before {
		return err
	}
	return x.accounts.notifyCopied(r, source.OwnerID, copyNotice{quizNotice{&source.ID, source.Title}, 1})
}
