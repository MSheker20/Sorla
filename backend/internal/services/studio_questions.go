package services

import (
	"context"
	"errors"
	"fmt"
	"math"
	"slices"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/google/uuid"
)

// Bu dosya soru uçlarıdır (PC §3.8, §3.9, §8.5). Sorular quiz'e aittir ve her zaman düzenlenebilir;
// açık/geçmiş oyunlar kendi kopyalarını oynatır, bu yüzden düzenleme oyunlara bildirim göndermez.

const (
	maxQuestionsPerQuiz = 200
	defaultTimeLimitSec = 20
	defaultVoteSec      = 10 // versus: eşleşme başına
	maxVoteSec          = 60
	minTimeSec          = 5
	maxTimeSec          = 3600
	maxPoints           = 10000
	defaultQuestionPts  = 10
)

// OptionInput bir şıktır. ID verilirse (PUT) mevcut şık korunur; verilmezse yeni şık eklenir.
type OptionInput struct {
	ID           *uuid.UUID           `json:"id"`
	Text         models.LocalizedText `json:"text"`
	IsCorrect    bool                 `json:"is_correct"`
	AudioAssetID *uuid.UUID           `json:"audio_asset_id"`
	// AudioStartSec/AudioEndSec şık sesinin aralığı (ses yoksa yok sayılır).
	AudioStartSec *int `json:"audio_start_sec"`
	AudioEndSec   *int `json:"audio_end_sec"`
}

// EntryInput "O mu bu mu" girişidir; liste her yazımda tam değiştirilir.
type EntryInput struct {
	Text         models.LocalizedText `json:"text"`
	ImageAssetID *uuid.UUID           `json:"image_asset_id"`
}

// QuestionInput POST /quizzes/:id/questions ve PUT /questions/:id gövdesidir (PUT tam değiştirmedir;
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
	ImageLayout  string               `json:"image_layout"` // boş = side
	TextSize     string               `json:"text_size"`    // boş = normal
	Font         string               `json:"font"`         // boş = theme
	// VideoURL YouTube adresi ya da kimliği (boş = video yok); görselle birlikte olamaz.
	VideoURL      string `json:"video_url"`
	VideoStartSec *int   `json:"video_start_sec"`
	VideoEndSec   *int   `json:"video_end_sec"`
	VideoAutoplay bool   `json:"video_autoplay"`
	// AudioStartSec/AudioEndSec soru sesinin aralığı (ses yoksa yok sayılır); AudioManual true: sesi host başlatır.
	AudioStartSec *int `json:"audio_start_sec"`
	AudioEndSec   *int `json:"audio_end_sec"`
	AudioManual   bool `json:"audio_manual"`
	// CorrectValue değer tahmininde (numeric) zorunlu doğru sayıdır; diğer tiplerde yok sayılır.
	CorrectValue *float64      `json:"correct_value"`
	Options      []OptionInput `json:"options"`
	// Entries, ShuffleEntries ve LiveTally yalnız versus içindir.
	Entries        []EntryInput `json:"entries"`
	ShuffleEntries bool         `json:"shuffle_entries"`
	LiveTally      bool         `json:"live_tally"`
	// AfterQuestionID verilirse (yalnız POST) yeni soru o sorunun hemen arkasına eklenir.
	AfterQuestionID *uuid.UUID `json:"after_question_id"`
}

// QuestionView soru ve şıklarıdır (doğru şık işaretiyle; yalnızca admin).
type QuestionView struct {
	Question models.Question
	Options  []models.Option
}

// builtQuestion doğrulanmış soru içeriğidir.
type builtQuestion struct {
	fields  map[string]any // soru sütunları (Updates için)
	options []OptionInput  // temizlenmiş şıklar
	entries []models.EntryContent
	typ     string
}

// buildQuestion girdiyi doğrular: tip → şık sayısı/doğru şık → metinler → sayısal alanlar → medya.
func buildQuestion(r *repository.Repo, c *models.Quiz, in QuestionInput, existingOptionIDs map[uuid.UUID]bool) (*builtQuestion, error) {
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
		case errors.Is(err, questiontypes.ErrNoCorrect):
			return nil, ErrNoCorrect
		}
		return nil, err
	}
	var correctValue *float64
	if typ == questiontypes.Numeric {
		if in.CorrectValue == nil || math.Abs(*in.CorrectValue) > maxNumericAnswer {
			return nil, ErrValidation
		}
		correctValue = in.CorrectValue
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
	if typ == questiontypes.Versus {
		if err := checkVersusInput(in); err != nil {
			return nil, err
		}
		pts = defaultQuestionPts // puansız; CHECK için geçerli bir değer saklanır
		if in.TimeLimitSec == nil {
			limit = defaultVoteSec
		}
		if limit > maxVoteSec {
			return nil, ErrValidation
		}
	} else if len(in.Entries) > 0 || in.ShuffleEntries || in.LiveTally {
		return nil, ErrValidation
	}
	if limit < minTimeSec || limit > maxTimeSec || pts < 1 || pts > maxPoints {
		return nil, ErrValidation
	}
	if in.AnswerMode != nil && !validAnswerMode(*in.AnswerMode) {
		return nil, ErrValidation
	}
	layout := in.ImageLayout
	if layout == "" {
		layout = "side"
	}
	if layout != "side" && layout != "below" && layout != "media" {
		return nil, ErrValidation
	}
	size := in.TextSize
	if size == "" {
		size = "normal"
	}
	if size != "normal" && size != "large" && size != "huge" {
		return nil, ErrValidation
	}
	font := in.Font
	if font == "" {
		font = fontTheme
	}
	if font != fontTheme && font != fontSystem && !presetFonts[font] {
		return nil, ErrValidation
	}
	videoID, videoStart, videoEnd, videoAuto, err := videoInput(in.VideoURL, in.VideoStartSec, in.VideoEndSec, in.VideoAutoplay, in.ImageAssetID != nil)
	if err != nil {
		return nil, err
	}
	if in.AudioAssetID == nil {
		in.AudioStartSec, in.AudioEndSec = nil, nil
	}
	if !validRange(in.AudioStartSec, in.AudioEndSec) {
		return nil, ErrValidation
	}
	opts := make([]OptionInput, len(in.Options))
	seen := map[uuid.UUID]bool{}
	checks := []assetCheck{{in.AudioAssetID, "audio"}, {in.ImageAssetID, "image"}}
	for i, o := range in.Options {
		if typ == questiontypes.TrueFalse {
			o.Text = trueFalseText(i, c.ContentLocales)
		}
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
		if o.AudioAssetID == nil {
			o.AudioStartSec, o.AudioEndSec = nil, nil
		}
		if !validRange(o.AudioStartSec, o.AudioEndSec) {
			return nil, ErrValidation
		}
		o.Text = ot
		opts[i] = o
		checks = append(checks, assetCheck{o.AudioAssetID, "audio"})
	}
	entries := make([]models.EntryContent, len(in.Entries))
	for i, e := range in.Entries {
		et, err := normalizeText(e.Text, ruleEntry, c.ContentLocales, c.DefaultLocale)
		if err != nil {
			return nil, err
		}
		entries[i] = models.EntryContent{Position: int16(i), Text: et, ImageAssetID: e.ImageAssetID}
		checks = append(checks, assetCheck{e.ImageAssetID, "image"})
	}
	if err := checkAssets(r, c.OwnerID, checks...); err != nil {
		return nil, err
	}
	return &builtQuestion{typ: typ, options: opts, entries: entries, fields: map[string]any{
		"type": typ, "text": text, "passage": passage, "explanation": expl,
		"time_limit_sec": int16(limit), "points": pts, "answer_mode": in.AnswerMode,
		"audio_asset_id": in.AudioAssetID, "image_asset_id": in.ImageAssetID,
		"image_layout": layout, "text_size": size, "font": font, "video_id": videoID, "video_start_sec": videoStart, "video_end_sec": videoEnd,
		"video_autoplay": videoAuto, "audio_start_sec": in.AudioStartSec, "audio_end_sec": in.AudioEndSec, "audio_manual": in.AudioManual,
		"correct_value":   correctValue,
		"shuffle_entries": in.ShuffleEntries, "live_tally": in.LiveTally,
	}}, nil
}

// checkVersusInput giriş sayısını ve bu tipte yeri olmayan içeriği denetler: sessizce düşürülmez, reddedilir.
func checkVersusInput(in QuestionInput) error {
	if len(in.Entries) < questiontypes.MinEntries || len(in.Entries) > questiontypes.MaxEntries {
		return ErrEntryCount
	}
	if in.CorrectValue != nil || len(in.Passage) > 0 || len(in.Explanation) > 0 || in.ImageAssetID != nil || in.AudioAssetID != nil || in.VideoURL != "" {
		return ErrValidation
	}
	return nil
}

// writeQuestionParts sorunun şıklarını ve girişlerini tam liste olarak yazar.
func writeQuestionParts(r *repository.Repo, questionID uuid.UUID, b *builtQuestion, prior map[uuid.UUID]models.Option, now time.Time) error {
	if err := r.ReplaceOptions(questionID, optionRows(questionID, b.options, prior, now)); err != nil {
		return err
	}
	return r.ReplaceEntries(questionID, b.entries)
}

func questionFromFields(quizID uuid.UUID, pos int16, f map[string]any) models.Question {
	q := models.Question{QuizID: quizID, Position: pos}
	q.Type = f["type"].(string)
	q.Text = f["text"].(models.LocalizedText)
	q.Passage = f["passage"].(models.LocalizedText)
	q.Explanation = f["explanation"].(models.LocalizedText)
	q.TimeLimitSec = f["time_limit_sec"].(int16)
	q.Points = f["points"].(int)
	q.AnswerMode = f["answer_mode"].(*string)
	q.AudioAssetID = f["audio_asset_id"].(*uuid.UUID)
	q.ImageAssetID = f["image_asset_id"].(*uuid.UUID)
	q.ImageLayout = f["image_layout"].(string)
	q.TextSize = f["text_size"].(string)
	q.Font = f["font"].(string)
	q.VideoID = f["video_id"].(*string)
	q.VideoStartSec = f["video_start_sec"].(*int)
	q.VideoEndSec = f["video_end_sec"].(*int)
	q.VideoAutoplay = f["video_autoplay"].(bool)
	q.AudioStartSec = f["audio_start_sec"].(*int)
	q.AudioEndSec = f["audio_end_sec"].(*int)
	q.AudioManual = f["audio_manual"].(bool)
	q.CorrectValue = f["correct_value"].(*float64)
	q.ShuffleEntries = f["shuffle_entries"].(bool)
	q.LiveTally = f["live_tally"].(bool)
	return q
}

func listOptions(r *repository.Repo, questionID uuid.UUID) ([]models.Option, error) {
	m, err := r.ListOptionsByQuestions([]uuid.UUID{questionID})
	if err != nil {
		return nil, err
	}
	return m[questionID], nil
}

// loadQuestionView soruyu şıklarıyla yükler.
func loadQuestionView(r *repository.Repo, id uuid.UUID) (*QuestionView, error) {
	q, err := r.FindQuestion(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	opts, err := listOptions(r, id)
	if err != nil {
		return nil, err
	}
	qs := []models.Question{*q}
	if err := r.LoadEntries(qs); err != nil {
		return nil, err
	}
	return &QuestionView{Question: qs[0], Options: opts}, nil
}

// ListQuestions quiz'in sorularını şıklarıyla konum sırasıyla döner.
func (s *Studio) ListQuestions(ctx context.Context, quizID uuid.UUID) ([]QuestionView, error) {
	r := s.store.Repo(ctx)
	if _, err := r.FindQuiz(quizID); err != nil {
		return nil, mapRepoErr(err)
	}
	return listQuestionViews(r, quizID)
}

func listQuestionViews(r *repository.Repo, quizID uuid.UUID) ([]QuestionView, error) {
	qs, err := r.ListQuizQuestions(quizID)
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
	if err := r.LoadEntries(qs); err != nil {
		return nil, err
	}
	out := make([]QuestionView, len(qs))
	for i, q := range qs {
		out[i] = QuestionView{Question: q, Options: opts[q.ID]}
	}
	return out, nil
}

// GetQuestion tek soruyu döner.
func (s *Studio) GetQuestion(ctx context.Context, id uuid.UUID) (*QuestionView, error) {
	return loadQuestionView(s.store.Repo(ctx), id)
}

// lockQuestionQuiz sorunun quiz'ini (kilit sırası: quiz → soru) ve soruyu kilitler.
func lockQuestionQuiz(r *repository.Repo, id uuid.UUID) (*models.Quiz, *models.Question, error) {
	q0, err := r.FindQuestion(id)
	if err != nil {
		return nil, nil, mapRepoErr(err)
	}
	quiz, err := r.LockQuiz(q0.QuizID)
	if err != nil {
		return nil, nil, mapRepoErr(err)
	}
	q, err := r.LockQuestion(id)
	if err != nil {
		return nil, nil, mapRepoErr(err)
	}
	return quiz, q, nil
}

// placeQuestion yeni soru için konum ayırır: after verilirse onun hemen arkası (sonrakiler kayar),
// yoksa son. Quiz satırı kilitli çağrılmalıdır; 200 soru sınırını da denetler.
func placeQuestion(r *repository.Repo, quizID uuid.UUID, after *uuid.UUID) (int16, error) {
	n, err := r.CountQuizQuestions(quizID)
	if err != nil {
		return 0, fmt.Errorf("count questions: %w", err)
	}
	if n >= maxQuestionsPerQuiz {
		return 0, ErrQuestionLimit
	}
	if after == nil {
		pos, err := r.NextQuestionPosition(quizID)
		if err != nil {
			return 0, fmt.Errorf("next question position: %w", err)
		}
		return pos, nil
	}
	a, err := r.FindQuestion(*after)
	if errors.Is(err, repository.ErrNotFound) || (err == nil && a.QuizID != quizID) {
		return 0, ErrValidation
	}
	if err != nil {
		return 0, err
	}
	if err := r.ShiftQuestionsAfter(quizID, a.Position); err != nil {
		return 0, err
	}
	return a.Position + 1, nil
}

func optionRows(questionID uuid.UUID, opts []OptionInput, prior map[uuid.UUID]models.Option, now time.Time) []models.Option {
	rows := make([]models.Option, len(opts))
	for i, o := range opts {
		row := models.Option{ID: uuid.New(), QuestionID: questionID, Position: int16(i), Text: o.Text, IsCorrect: o.IsCorrect,
			AudioAssetID: o.AudioAssetID, AudioStartSec: o.AudioStartSec, AudioEndSec: o.AudioEndSec, CreatedAt: now, UpdatedAt: now}
		if o.ID != nil {
			row.ID, row.CreatedAt = *o.ID, prior[*o.ID].CreatedAt
		}
		rows[i] = row
	}
	return rows
}

// CreateQuestion soruyu şıklarıyla quiz'e ekler (açık oyunu olan quiz'de de; oyun kopyasını oynatır).
func (s *Studio) CreateQuestion(ctx context.Context, quizID uuid.UUID, in QuestionInput) (*QuestionView, error) {
	var out *QuestionView
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		quiz, err := r.LockQuiz(quizID)
		if err != nil {
			return mapRepoErr(err)
		}
		in.Options = slices.Clone(in.Options)
		for i := range in.Options {
			in.Options[i].ID = nil // yeni soruda şık kimliği istemciden alınmaz
		}
		b, err := buildQuestion(r, quiz, in, nil)
		if err != nil {
			return err
		}
		pos, err := placeQuestion(r, quizID, in.AfterQuestionID)
		if err != nil {
			return err
		}
		q := questionFromFields(quizID, pos, b.fields)
		if err := r.CreateQuestion(&q); err != nil {
			return fmt.Errorf("create question: %w", err)
		}
		now := s.clock.Now()
		if err := writeQuestionParts(r, q.ID, b, nil, now); err != nil {
			return err
		}
		if err := r.TouchQuiz(quizID, now); err != nil {
			return err
		}
		out, err = loadQuestionView(r, q.ID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// UpdateQuestion soruyu tam değiştirir. Şıklarda kimliği olan mevcut şık korunur, kimliksiz eklenir,
// listede olmayan silinir.
func (s *Studio) UpdateQuestion(ctx context.Context, id uuid.UUID, in QuestionInput) (*QuestionView, error) {
	var out *QuestionView
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		quiz, _, err := lockQuestionQuiz(r, id)
		if err != nil {
			return err
		}
		prior, err := listOptions(r, id)
		if err != nil {
			return err
		}
		priorByID := make(map[uuid.UUID]models.Option, len(prior))
		known := make(map[uuid.UUID]bool, len(prior))
		for _, o := range prior {
			priorByID[o.ID], known[o.ID] = o, true
		}
		b, err := buildQuestion(r, quiz, in, known)
		if err != nil {
			return err
		}
		now := s.clock.Now()
		b.fields["updated_at"] = now
		if err := r.UpdateQuestion(id, b.fields); err != nil {
			return fmt.Errorf("update question: %w", err)
		}
		if err := writeQuestionParts(r, id, b, priorByID, now); err != nil {
			return err
		}
		if err := r.TouchQuiz(quiz.ID, now); err != nil {
			return err
		}
		out, err = loadQuestionView(r, id)
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// DeleteQuestion soruyu siler; konumlar sıkıştırılır.
func (s *Studio) DeleteQuestion(ctx context.Context, id uuid.UUID) error {
	var kept *deletedQuestion
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		quiz, q, err := lockQuestionQuiz(r, id)
		if err != nil {
			return err
		}
		if kept, err = keepQuestion(r, *q); err != nil {
			return err
		}
		if err := reanchorSlides(r, quiz.ID, id); err != nil {
			return err
		}
		if err := r.DeleteQuestion(id); err != nil {
			return fmt.Errorf("delete question: %w", err)
		}
		rest, err := r.ListQuizQuestions(quiz.ID)
		if err != nil {
			return err
		}
		ids := make([]uuid.UUID, len(rest))
		for i, q := range rest {
			ids[i] = q.ID
		}
		if err := r.SetQuestionPositions(quiz.ID, ids); err != nil {
			return err
		}
		return r.TouchQuiz(quiz.ID, s.clock.Now())
	})
	if err != nil {
		return err
	}
	s.trash.put(id, kept, s.clock.Now())
	return nil
}

// ReorderQuestions soruları verilen tam listeye göre sıralar; eksik/fazla/tekrarlı kimlik 400 order_mismatch.
func (s *Studio) ReorderQuestions(ctx context.Context, quizID uuid.UUID, ids []uuid.UUID) ([]QuestionView, error) {
	var out []QuestionView
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		if _, err := r.LockQuiz(quizID); err != nil {
			return mapRepoErr(err)
		}
		cur, err := r.ListQuizQuestions(quizID)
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
		if err := r.SetQuestionPositions(quizID, ids); err != nil {
			return err
		}
		if err := r.TouchQuiz(quizID, s.clock.Now()); err != nil {
			return err
		}
		out, err = listQuestionViews(r, quizID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// QuestionValues PATCH /quizzes/:id/questions satırıdır: sorunun yalnız gönderilen değerleri değişir.
type QuestionValues struct {
	ID           uuid.UUID       `json:"id"`
	TimeLimitSec *int            `json:"time_limit_sec"`
	Points       *int            `json:"points"`
	ThemeID      Opt[*uuid.UUID] `json:"theme_id"` // null = quiz'in teması
}

// fields değerleri sorunun tipine göre doğrular; hiçbiri yoksa ErrValidation.
func (v QuestionValues) fields(typ string) (map[string]any, error) {
	out := map[string]any{}
	if t := v.TimeLimitSec; t != nil {
		if *t < minTimeSec || *t > maxTimeSec || (typ == questiontypes.Versus && *t > maxVoteSec) {
			return nil, ErrValidation
		}
		out["time_limit_sec"] = int16(*t)
	}
	if p := v.Points; p != nil {
		if *p < 1 || *p > maxPoints || typ == questiontypes.Versus {
			return nil, ErrValidation
		}
		out["points"] = *p
	}
	if v.ThemeID.Set {
		out["theme_id"] = v.ThemeID.Val
	}
	if len(out) == 0 {
		return nil, ErrValidation
	}
	return out, nil
}

// SetQuestionValues soruların süre, puan ve temasını topluca değiştirir (aralığa uygula, geri al); ya hepsi ya hiçbiri.
// Tema soru gövdesinde (PUT /questions/:id) yoktur: otomatik kayıt toplu seçimi ezemez.
func (s *Studio) SetQuestionValues(ctx context.Context, quizID uuid.UUID, items []QuestionValues) ([]QuestionView, error) {
	if len(items) == 0 || len(items) > maxQuestionsPerQuiz {
		return nil, ErrValidation
	}
	var out []QuestionView
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		quiz, err := r.LockQuiz(quizID)
		if err != nil {
			return mapRepoErr(err)
		}
		qs, err := r.ListQuizQuestions(quizID)
		if err != nil {
			return err
		}
		types := make(map[uuid.UUID]string, len(qs))
		for _, q := range qs {
			types[q.ID] = q.Type
		}
		now := s.clock.Now()
		checked := map[uuid.UUID]bool{}
		for _, it := range items {
			typ, ok := types[it.ID]
			if !ok {
				return ErrValidation // başka quiz'in, silinmiş ya da yinelenen soru
			}
			delete(types, it.ID)
			fields, err := it.fields(typ)
			if err != nil {
				return err
			}
			if th := it.ThemeID.Val; th != nil && !checked[*th] {
				if err := themeMustExist(r, quiz.OwnerID, *th); err != nil {
					return err
				}
				checked[*th] = true
			}
			fields["updated_at"] = now
			err = r.UpdateQuestion(it.ID, fields)
			if repository.IsForeignKeyViolation(err) {
				return ErrValidation // tema bu sırada silindi
			}
			if err != nil {
				return fmt.Errorf("set question values: %w", err)
			}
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
	return out, nil
}

// DuplicateQuestion soruyu yeni kimliklerle aslının hemen arkasına kopyalar.
func (s *Studio) DuplicateQuestion(ctx context.Context, id uuid.UUID) (*QuestionView, error) {
	var out *QuestionView
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		quiz, src, err := lockQuestionQuiz(r, id)
		if err != nil {
			return err
		}
		srcOpts, err := listOptions(r, id)
		if err != nil {
			return err
		}
		pos, err := placeQuestion(r, quiz.ID, &id)
		if err != nil {
			return err
		}
		now := s.clock.Now()
		cp := *src
		cp.ID, cp.Position, cp.CreatedAt, cp.UpdatedAt = uuid.Nil, pos, now, now
		if err := r.CreateQuestion(&cp); err != nil {
			return fmt.Errorf("duplicate question: %w", err)
		}
		rows := make([]models.Option, len(srcOpts))
		for i, o := range srcOpts {
			rows[i] = models.Option{ID: uuid.New(), QuestionID: cp.ID, Position: o.Position, Text: o.Text, IsCorrect: o.IsCorrect,
				AudioAssetID: o.AudioAssetID, AudioStartSec: o.AudioStartSec, AudioEndSec: o.AudioEndSec, CreatedAt: now, UpdatedAt: now}
		}
		if err := r.ReplaceOptions(cp.ID, rows); err != nil {
			return err
		}
		if err := r.CopyEntries(src.ID, cp.ID); err != nil {
			return err
		}
		if err := r.TouchQuiz(quiz.ID, now); err != nil {
			return err
		}
		out, err = loadQuestionView(r, cp.ID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// trueFalseText doğru/yanlış şıkkının quiz dillerindeki sabit metnidir.
func trueFalseText(i int, locales models.StringArray) models.LocalizedText {
	out := models.LocalizedText{}
	for _, l := range locales {
		if v, ok := questiontypes.TrueFalseLabels[i][l]; ok {
			out[l] = v
		}
	}
	return out
}
