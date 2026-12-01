package services

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/google/uuid"
)

// Bu dosya soru uçlarıdır (PC §3.8, §3.9, §8.5, E19–E21).

const (
	maxQuestionsPerStage = 200
	defaultTimeLimitSec  = 20
	defaultQuestionPts   = 10
)

// OptionInput bir şıktır. ID verilirse (PUT) mevcut şık korunur; verilmezse yeni şık eklenir.
type OptionInput struct {
	ID           *uuid.UUID           `json:"id"`
	Text         models.LocalizedText `json:"text"`
	IsCorrect    bool                 `json:"is_correct"`
	AudioAssetID *uuid.UUID           `json:"audio_asset_id"`
}

// QuestionInput POST /stages/:id/questions ve PUT /questions/:id gövdesidir (PUT tam değiştirmedir;
// gönderilmeyen alan varsayılana/boşa döner).
type QuestionInput struct {
	Type         string               `json:"type"`
	Text         models.LocalizedText `json:"text"`
	Passage      models.LocalizedText `json:"passage"`
	Explanation  models.LocalizedText `json:"explanation"`
	TimeLimitSec *int                 `json:"time_limit_sec"`
	Points       *int                 `json:"points"`
	AnswerMode   *string              `json:"answer_mode"`
	AudioAssetID *uuid.UUID           `json:"audio_asset_id"`
	ImageAssetID *uuid.UUID           `json:"image_asset_id"`
	Options      []OptionInput        `json:"options"`
}

// QuestionView soru, şıkları (doğru şık işaretiyle; yalnızca admin) ve oynanmışlık bilgisidir.
type QuestionView struct {
	Question models.Question
	Options  []models.Option
	Played   bool
}

// builtQuestion doğrulanmış soru içeriğidir.
type builtQuestion struct {
	fields  map[string]any // soru sütunları (Updates için)
	options []OptionInput  // temizlenmiş şıklar
	typ     string
}

// buildQuestion girdiyi doğrular: tip → şık sayısı/doğru şık → metinler → sayısal alanlar → medya.
func buildQuestion(r *repository.Repo, c *models.Competition, in QuestionInput, existingOptionIDs map[uuid.UUID]bool) (*builtQuestion, error) {
	typ := in.Type
	if typ == "" {
		typ = questiontypes.MultipleChoice
	}
	qt, ok := questiontypes.Lookup(typ)
	if !ok {
		return nil, ErrValidation
	}
	qopts := make([]questiontypes.Option, len(in.Options))
	for i, o := range in.Options {
		qopts[i] = questiontypes.Option{IsCorrect: o.IsCorrect}
	}
	if err := qt.Validate(qopts); err != nil {
		switch {
		case errors.Is(err, questiontypes.ErrOptionCount):
			return nil, ErrOptionCount
		case errors.Is(err, questiontypes.ErrExactlyOneCorrect):
			return nil, ErrExactlyOneCorrect
		}
		return nil, err
	}
	text, err := normalizeText(in.Text, ruleQuestion, c.ContentLocales, c.DefaultLocale)
	if err != nil {
		return nil, err
	}
	passage, err := normalizeText(in.Passage, rulePassage, c.ContentLocales, c.DefaultLocale)
	if err != nil {
		return nil, err
	}
	expl, err := normalizeText(in.Explanation, ruleExplanation, c.ContentLocales, c.DefaultLocale)
	if err != nil {
		return nil, err
	}
	limit := defaultTimeLimitSec
	if in.TimeLimitSec != nil {
		limit = *in.TimeLimitSec
	}
	pts := defaultQuestionPts
	if in.Points != nil {
		pts = *in.Points
	}
	if limit < 5 || limit > 300 || pts < 1 || pts > 10000 {
		return nil, ErrValidation
	}
	if in.AnswerMode != nil && !validAnswerMode(*in.AnswerMode) {
		return nil, ErrValidation
	}
	opts := make([]OptionInput, len(in.Options))
	seen := map[uuid.UUID]bool{}
	checks := []assetCheck{{in.AudioAssetID, "audio"}, {in.ImageAssetID, "image"}}
	for i, o := range in.Options {
		ot, err := normalizeText(o.Text, ruleOption, c.ContentLocales, c.DefaultLocale)
		if err != nil {
			return nil, err
		}
		if o.ID != nil {
			if !existingOptionIDs[*o.ID] || seen[*o.ID] {
				return nil, ErrValidation
			}
			seen[*o.ID] = true
		}
		opts[i] = OptionInput{ID: o.ID, Text: ot, IsCorrect: o.IsCorrect, AudioAssetID: o.AudioAssetID}
		checks = append(checks, assetCheck{o.AudioAssetID, "audio"})
	}
	if err := checkAssets(r, checks...); err != nil {
		return nil, err
	}
	return &builtQuestion{typ: typ, options: opts, fields: map[string]any{
		"type": typ, "text": text, "passage": passage, "explanation": expl,
		"time_limit_sec": int16(limit), "points": pts, "answer_mode": in.AnswerMode,
		"audio_asset_id": in.AudioAssetID, "image_asset_id": in.ImageAssetID,
	}}, nil
}

func questionFromFields(stageID uuid.UUID, pos int16, f map[string]any) models.Question {
	q := models.Question{StageID: stageID, Position: pos}
	q.Type = f["type"].(string)
	q.Text = f["text"].(models.LocalizedText)
	q.Passage = f["passage"].(models.LocalizedText)
	q.Explanation = f["explanation"].(models.LocalizedText)
	q.TimeLimitSec = f["time_limit_sec"].(int16)
	q.Points = f["points"].(int)
	q.AnswerMode = f["answer_mode"].(*string)
	q.AudioAssetID = f["audio_asset_id"].(*uuid.UUID)
	q.ImageAssetID = f["image_asset_id"].(*uuid.UUID)
	return q
}

// loadQuestionView soruyu şıkları ve oynanmışlığıyla yükler.
func loadQuestionView(r *repository.Repo, id uuid.UUID) (*QuestionView, error) {
	q, err := r.FindQuestion(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	opts, err := r.ListOptions(id)
	if err != nil {
		return nil, err
	}
	played, err := r.PlayedQuestions([]uuid.UUID{id})
	if err != nil {
		return nil, err
	}
	return &QuestionView{Question: *q, Options: opts, Played: played[id]}, nil
}

// ListQuestions etabın sorularını şıkları ve played bilgisiyle konum sırasıyla döner.
func (s *Studio) ListQuestions(ctx context.Context, stageID uuid.UUID) ([]QuestionView, error) {
	r := s.store.Repo(ctx)
	if _, err := r.FindStage(stageID); err != nil {
		return nil, mapRepoErr(err)
	}
	return listQuestionViews(r, stageID)
}

func listQuestionViews(r *repository.Repo, stageID uuid.UUID) ([]QuestionView, error) {
	qs, err := r.ListQuestions(stageID)
	if err != nil {
		return nil, err
	}
	ids := make([]uuid.UUID, len(qs))
	for i, q := range qs {
		ids[i] = q.ID
	}
	opts, err := r.ListOptionsByQuestions(ids)
	if err != nil {
		return nil, err
	}
	played, err := r.PlayedQuestions(ids)
	if err != nil {
		return nil, err
	}
	out := make([]QuestionView, len(qs))
	for i, q := range qs {
		out[i] = QuestionView{Question: q, Options: opts[q.ID], Played: played[q.ID]}
	}
	return out, nil
}

// GetQuestion tek soruyu döner.
func (s *Studio) GetQuestion(ctx context.Context, id uuid.UUID) (*QuestionView, error) {
	return loadQuestionView(s.store.Repo(ctx), id)
}

// insertQuestion doğrulanmış soruyu etabın sonuna yazar (etap satırı kilitli çağrılmalıdır).
func (s *Studio) insertQuestion(r *repository.Repo, stageID uuid.UUID, b *builtQuestion) (uuid.UUID, error) {
	n, err := r.CountQuestions(stageID)
	if err != nil {
		return uuid.Nil, fmt.Errorf("count questions: %w", err)
	}
	if n >= maxQuestionsPerStage {
		return uuid.Nil, ErrQuestionLimit
	}
	pos, err := r.NextQuestionPosition(stageID)
	if err != nil {
		return uuid.Nil, fmt.Errorf("next question position: %w", err)
	}
	q := questionFromFields(stageID, pos, b.fields)
	if err := r.CreateQuestion(&q); err != nil {
		return uuid.Nil, fmt.Errorf("create question: %w", err)
	}
	now := s.clock.Now()
	rows := make([]models.Option, len(b.options))
	for i, o := range b.options {
		rows[i] = models.Option{ID: uuid.New(), QuestionID: q.ID, Position: int16(i), Text: o.Text, IsCorrect: o.IsCorrect,
			AudioAssetID: o.AudioAssetID, CreatedAt: now, UpdatedAt: now}
	}
	if err := r.ReplaceOptions(q.ID, rows); err != nil {
		return uuid.Nil, err
	}
	return q.ID, nil
}

// CreateQuestion soruyu şıklarıyla etabın sonuna ekler (canlı etapta da izinlidir, E20).
func (s *Studio) CreateQuestion(ctx context.Context, stageID uuid.UUID, in QuestionInput) (*QuestionView, string, error) {
	var out *QuestionView
	var compID uuid.UUID
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		st, err := r.FindStage(stageID)
		if err != nil {
			return mapRepoErr(err)
		}
		c, err := r.LockCompetition(st.CompetitionID) // kilit sırası: yarışma → etap (PC §4.4)
		if err != nil {
			return mapRepoErr(err)
		}
		compID, status = c.ID, c.Status
		if _, err := r.LockStage(stageID); err != nil {
			return mapRepoErr(err)
		}
		in.Options = slices.Clone(in.Options)
		for i := range in.Options {
			in.Options[i].ID = nil // yeni soruda şık kimliği istemciden alınmaz
		}
		b, err := buildQuestion(r, c, in, nil)
		if err != nil {
			return err
		}
		id, err := s.insertQuestion(r, stageID, b)
		if err != nil {
			return err
		}
		if err := touchContent(r, compID, s.clock.Now(), &status); err != nil {
			return err
		}
		out, err = loadQuestionView(r, id)
		return err
	})
	if err != nil {
		return nil, "", err
	}
	s.contentChanged(compID, status)
	return out, status, nil
}

// UpdateQuestion soruyu tam değiştirir. Oynanmış soru 409 question_already_played verir. Şıklarda
// kimliği olan mevcut şık korunur, kimliksiz eklenir, listede olmayan silinir.
func (s *Studio) UpdateQuestion(ctx context.Context, id uuid.UUID, in QuestionInput) (*QuestionView, string, error) {
	var out *QuestionView
	var compID uuid.UUID
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		q0, err := r.FindQuestion(id)
		if err != nil {
			return mapRepoErr(err)
		}
		st, err := r.FindStage(q0.StageID)
		if err != nil {
			return mapRepoErr(err)
		}
		c, err := r.LockCompetition(st.CompetitionID) // kilit sırası: yarışma → etap (PC §4.4)
		if err != nil {
			return mapRepoErr(err)
		}
		compID, status = c.ID, c.Status
		if _, err := r.LockStage(q0.StageID); err != nil {
			return mapRepoErr(err)
		}
		if _, err := r.LockQuestion(id); err != nil {
			return mapRepoErr(err)
		}
		played, err := r.PlayedQuestions([]uuid.UUID{id})
		if err != nil {
			return err
		}
		if played[id] {
			return ErrQuestionAlreadyPlayed
		}
		prior, err := r.ListOptions(id)
		if err != nil {
			return err
		}
		priorByID := make(map[uuid.UUID]models.Option, len(prior))
		known := make(map[uuid.UUID]bool, len(prior))
		for _, o := range prior {
			priorByID[o.ID], known[o.ID] = o, true
		}
		b, err := buildQuestion(r, c, in, known)
		if err != nil {
			return err
		}
		now := s.clock.Now()
		b.fields["updated_at"] = now
		if err := r.UpdateQuestion(id, b.fields); err != nil {
			return fmt.Errorf("update question: %w", err)
		}
		rows := make([]models.Option, len(b.options))
		for i, o := range b.options {
			row := models.Option{ID: uuid.New(), QuestionID: id, Position: int16(i), Text: o.Text, IsCorrect: o.IsCorrect,
				AudioAssetID: o.AudioAssetID, CreatedAt: now, UpdatedAt: now}
			if o.ID != nil {
				row.ID, row.CreatedAt = *o.ID, priorByID[*o.ID].CreatedAt
			}
			rows[i] = row
		}
		if err := r.ReplaceOptions(id, rows); err != nil {
			return err
		}
		if err := touchContent(r, compID, now, &status); err != nil {
			return err
		}
		out, err = loadQuestionView(r, id)
		return err
	})
	if err != nil {
		return nil, "", err
	}
	s.contentChanged(compID, status)
	return out, status, nil
}

// DeleteQuestion soruyu siler; oynanmışsa 409 question_already_played. Konumlar sıkıştırılır.
func (s *Studio) DeleteQuestion(ctx context.Context, id uuid.UUID) (string, error) {
	var compID uuid.UUID
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		q0, err := r.FindQuestion(id)
		if err != nil {
			return mapRepoErr(err)
		}
		st, err := r.FindStage(q0.StageID)
		if err != nil {
			return mapRepoErr(err)
		}
		c, err := r.LockCompetition(st.CompetitionID) // kilit sırası: yarışma → etap (PC §4.4)
		if err != nil {
			return mapRepoErr(err)
		}
		compID, status = c.ID, c.Status
		if _, err := r.LockStage(q0.StageID); err != nil {
			return mapRepoErr(err)
		}
		if _, err := r.LockQuestion(id); err != nil {
			return mapRepoErr(err)
		}
		played, err := r.PlayedQuestions([]uuid.UUID{id})
		if err != nil {
			return err
		}
		if played[id] {
			return ErrQuestionAlreadyPlayed
		}
		if err := r.DeleteQuestion(id); err != nil {
			return fmt.Errorf("delete question: %w", err)
		}
		rest, err := r.ListQuestions(q0.StageID)
		if err != nil {
			return err
		}
		ids := make([]uuid.UUID, len(rest))
		for i, q := range rest {
			ids[i] = q.ID
		}
		if err := r.SetQuestionPositions(q0.StageID, ids); err != nil {
			return err
		}
		return touchContent(r, compID, s.clock.Now(), &status)
	})
	if err != nil {
		return "", err
	}
	s.contentChanged(compID, status)
	return status, nil
}

// ReorderQuestions soruları verilen tam listeye göre sıralar; eksik/fazla/tekrarlı kimlik 400 order_mismatch.
func (s *Studio) ReorderQuestions(ctx context.Context, stageID uuid.UUID, ids []uuid.UUID) ([]QuestionView, string, error) {
	var out []QuestionView
	var compID uuid.UUID
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		st, err := r.FindStage(stageID)
		if err != nil {
			return mapRepoErr(err)
		}
		c, err := r.LockCompetition(st.CompetitionID) // kilit sırası: yarışma → etap (PC §4.4)
		if err != nil {
			return mapRepoErr(err)
		}
		compID, status = c.ID, c.Status
		if _, err := r.LockStage(stageID); err != nil {
			return mapRepoErr(err)
		}
		cur, err := r.ListQuestions(stageID)
		if err != nil {
			return err
		}
		curIDs := make([]uuid.UUID, len(cur))
		for i, q := range cur {
			curIDs[i] = q.ID
		}
		if hasDuplicate(ids) || !sameSet(curIDs, ids) {
			return ErrOrderMismatch
		}
		if err := r.SetQuestionPositions(stageID, ids); err != nil {
			return err
		}
		if err := touchContent(r, compID, s.clock.Now(), &status); err != nil {
			return err
		}
		out, err = listQuestionViews(r, stageID)
		return err
	})
	if err != nil {
		return nil, "", err
	}
	s.contentChanged(compID, status)
	return out, status, nil
}

// DuplicateQuestion soruyu (yeni kimliklerle) hedef etabın (boşsa aynı etabın) sonuna kopyalar.
// Hedef etap aynı yarışmada olmalıdır; aksi hâlde 400 validation_failed.
func (s *Studio) DuplicateQuestion(ctx context.Context, id uuid.UUID, target *uuid.UUID) (*QuestionView, string, error) {
	var out *QuestionView
	var compID uuid.UUID
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		src, err := r.FindQuestion(id)
		if err != nil {
			return mapRepoErr(err)
		}
		srcStage, err := r.FindStage(src.StageID)
		if err != nil {
			return mapRepoErr(err)
		}
		c, err := r.LockCompetition(srcStage.CompetitionID) // kilit sırası: yarışma → etap (PC §4.4)
		if err != nil {
			return mapRepoErr(err)
		}
		compID, status = c.ID, c.Status
		stageID := src.StageID
		if target != nil {
			ts, err := r.FindStage(*target)
			if err != nil {
				if errors.Is(err, repository.ErrNotFound) {
					return ErrValidation
				}
				return err
			}
			if ts.CompetitionID != c.ID {
				return ErrValidation
			}
			stageID = ts.ID
		}
		if _, err := r.LockStage(stageID); err != nil {
			return mapRepoErr(err)
		}
		srcOpts, err := r.ListOptions(id)
		if err != nil {
			return err
		}
		n, err := r.CountQuestions(stageID)
		if err != nil {
			return fmt.Errorf("count questions: %w", err)
		}
		if n >= maxQuestionsPerStage {
			return ErrQuestionLimit
		}
		pos, err := r.NextQuestionPosition(stageID)
		if err != nil {
			return fmt.Errorf("next question position: %w", err)
		}
		now := s.clock.Now()
		cp := models.Question{StageID: stageID, Position: pos, Type: src.Type, Text: src.Text, Passage: src.Passage,
			Explanation: src.Explanation, TimeLimitSec: src.TimeLimitSec, Points: src.Points, AnswerMode: src.AnswerMode,
			AudioAssetID: src.AudioAssetID, ImageAssetID: src.ImageAssetID}
		if err := r.CreateQuestion(&cp); err != nil {
			return fmt.Errorf("duplicate question: %w", err)
		}
		rows := make([]models.Option, len(srcOpts))
		for i, o := range srcOpts {
			rows[i] = models.Option{ID: uuid.New(), QuestionID: cp.ID, Position: o.Position, Text: o.Text, IsCorrect: o.IsCorrect,
				AudioAssetID: o.AudioAssetID, CreatedAt: now, UpdatedAt: now}
		}
		if err := r.ReplaceOptions(cp.ID, rows); err != nil {
			return err
		}
		if err := touchContent(r, compID, now, &status); err != nil {
			return err
		}
		out, err = loadQuestionView(r, cp.ID)
		return err
	})
	if err != nil {
		return nil, "", err
	}
	s.contentChanged(compID, status)
	return out, status, nil
}
