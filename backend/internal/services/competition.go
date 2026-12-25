package services

import (
	"context"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

type CompetitionInput struct {
	Title            *models.LocalizedText     `json:"title"`
	Description      Opt[models.LocalizedText] `json:"description"`
	ContentLocales   *[]string                 `json:"content_locales"`
	DefaultLocale    *string                   `json:"default_locale"`
	AnswerMode       *string                   `json:"answer_mode"`
	PlayersEnabled   *bool                     `json:"players_enabled"`
	OptionsWithTimer *bool                     `json:"options_with_timer"`
	GrandFinal       *bool                     `json:"grand_final"`
	ThemeID          Opt[*uuid.UUID]           `json:"theme_id"`
	CoverAssetID     Opt[*uuid.UUID]           `json:"cover_asset_id"`
	TiebreakQuizID   Opt[*uuid.UUID]           `json:"tiebreak_quiz_id"`
}

type CompetitionPage struct {
	Items      []repository.CompetitionRow
	NextCursor *string
}

func (s *Studio) ListCompetitions(ctx context.Context, owner uuid.UUID, q string, limit int, cursor string) (*CompetitionPage, error) {
	q = strings.TrimSpace(q)
	if limit == 0 {
		limit = defaultPageLimit
	}
	if !utf8.ValidString(q) || utf8.RuneCountInString(q) > maxSearchRunes || limit < 1 || limit > maxPageLimit {
		return nil, ErrValidation
	}
	at, id, err := decodeCursor(cursor)
	if err != nil {
		return nil, err
	}
	rows, err := s.store.Repo(ctx).ListCompetitions(owner, q, at, id, limit+1)
	if err != nil {
		return nil, err
	}
	page := &CompetitionPage{Items: rows}
	if len(rows) > limit {
		page.Items = rows[:limit]
		last := rows[limit-1]
		next := encodeCursor(last.UpdatedAt, last.ID)
		page.NextCursor = &next
	}
	return page, nil
}

func (s *Studio) FindCompetition(ctx context.Context, id uuid.UUID) (*repository.CompetitionRow, error) {
	c, err := s.store.Repo(ctx).FindCompetition(id)
	return c, mapRepoErr(err)
}

func (in CompetitionInput) apply(r *repository.Repo, c *models.Competition) error {
	if in.ContentLocales != nil {
		c.ContentLocales = *in.ContentLocales
	}
	if in.DefaultLocale != nil {
		c.DefaultLocale = *in.DefaultLocale
	}
	locales, err := validateLocales(c.ContentLocales, c.DefaultLocale)
	if err != nil {
		return err
	}
	c.ContentLocales = locales
	if in.Title != nil {
		c.Title = *in.Title
	}
	if in.Description.Set {
		c.Description = in.Description.Val
	}
	c.Title, err = normalizeText(c.Title, ruleTitle, locales, c.DefaultLocale)
	if err != nil {
		return err
	}
	c.Description, err = normalizeText(c.Description, ruleDescription, locales, c.DefaultLocale)
	if err != nil {
		return err
	}
	if in.AnswerMode != nil {
		if !validAnswerMode(*in.AnswerMode) {
			return ErrValidation
		}
		c.AnswerMode = *in.AnswerMode
	}
	if in.PlayersEnabled != nil {
		c.PlayersEnabled = *in.PlayersEnabled
	}
	if in.OptionsWithTimer != nil {
		c.OptionsWithTimer = *in.OptionsWithTimer
	}
	if in.GrandFinal != nil {
		c.GrandFinal = *in.GrandFinal
	}
	if in.ThemeID.Set {
		c.ThemeID = in.ThemeID.Val
		if c.ThemeID != nil {
			if err := themeMustExist(r, c.OwnerID, *c.ThemeID); err != nil {
				return err
			}
		}
	}
	if in.CoverAssetID.Set {
		c.CoverAssetID = in.CoverAssetID.Val
		if err := checkAssets(r, c.OwnerID, assetCheck{c.CoverAssetID, "image"}); err != nil {
			return err
		}
	}
	if in.TiebreakQuizID.Set {
		c.TiebreakQuizID = in.TiebreakQuizID.Val
		if c.TiebreakQuizID != nil {
			ids, err := r.LockOwnedQuizzes(c.OwnerID, []uuid.UUID{*c.TiebreakQuizID})
			if err != nil {
				return fmt.Errorf("lock tiebreak quiz: %w", err)
			}
			if len(ids) == 0 {
				return ErrNotFound
			}
		}
	}
	return nil
}

func (s *Studio) CreateCompetition(ctx context.Context, owner uuid.UUID, in CompetitionInput) (*repository.CompetitionRow, error) {
	var out *repository.CompetitionRow
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		now := s.clock.Now()
		c := models.Competition{ID: uuid.New(), OwnerID: owner, AnswerMode: models.ModePlayers, PlayersEnabled: true, GrandFinal: true, CreatedAt: now, UpdatedAt: now}
		if err := in.apply(r, &c); err != nil {
			return err
		}
		if err := r.CreateCompetition(&c); err != nil {
			if repository.IsForeignKeyViolation(err) {
				return ErrValidation
			}
			return fmt.Errorf("create competition: %w", err)
		}
		out = &repository.CompetitionRow{Competition: c}
		return nil
	})
	return out, err
}

func (s *Studio) PatchCompetition(ctx context.Context, id uuid.UUID, in CompetitionInput) (*repository.CompetitionRow, error) {
	var out *repository.CompetitionRow
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		c, err := r.LockCompetition(id)
		if err != nil {
			return mapRepoErr(err)
		}
		if err := in.apply(r, c); err != nil {
			return err
		}
		fields := map[string]any{"title": c.Title, "description": c.Description, "content_locales": c.ContentLocales, "default_locale": c.DefaultLocale,
			"players_enabled": c.PlayersEnabled, "options_with_timer": c.OptionsWithTimer, "grand_final": c.GrandFinal, "answer_mode": c.AnswerMode, "theme_id": c.ThemeID, "cover_asset_id": c.CoverAssetID,
			"tiebreak_quiz_id": c.TiebreakQuizID, "updated_at": s.clock.Now()}
		if err := r.UpdateCompetition(id, fields); err != nil {
			if repository.IsForeignKeyViolation(err) {
				return ErrValidation
			}
			return fmt.Errorf("update competition: %w", err)
		}
		out, err = r.FindCompetition(id)
		return mapRepoErr(err)
	})
	return out, err
}

func (s *Studio) DeleteCompetition(ctx context.Context, id uuid.UUID, confirm string) error {
	return s.deleteSource(ctx, id, func(r *repository.Repo) (uuid.UUID, error) {
		c, err := r.LockCompetition(id)
		if err != nil {
			return uuid.Nil, mapRepoErr(err)
		}
		if strings.TrimSpace(confirm) != c.Title[c.DefaultLocale] {
			return uuid.Nil, ErrConfirmationMismatch
		}
		row, err := r.FindCompetition(id)
		if err != nil {
			return uuid.Nil, mapRepoErr(err)
		}
		if row.OpenGameID != nil {
			return uuid.Nil, &GameOpenError{GameID: *row.OpenGameID}
		}
		return c.OwnerID, nil
	}, (*repository.Repo).PurgeCompetition)
}

type CompetitionStageInput struct {
	QuizID        uuid.UUID            `json:"quiz_id"`
	Title         models.LocalizedText `json:"title"`
	QuestionCount *int                 `json:"question_count"`
	AdvanceCount  *int16               `json:"advance_count"`
	CarryPoints   bool                 `json:"carry_points"`
	AnswerMode    *string              `json:"answer_mode"`
	ScoringRule   string               `json:"scoring_rule"`
}

func (s *Studio) CompetitionStages(ctx context.Context, id uuid.UUID) ([]models.CompetitionStage, error) {
	return s.store.Repo(ctx).CompetitionStages(id)
}

func (s *Studio) ReplaceCompetitionStages(ctx context.Context, id uuid.UUID, in []CompetitionStageInput) ([]models.CompetitionStage, error) {
	if in == nil {
		return nil, ErrValidation
	}
	if len(in) > maxStages {
		return nil, ErrStageLimit
	}
	if len(in) > 0 && in[len(in)-1].AdvanceCount != nil {
		return nil, ErrAdvanceWithoutNext
	}
	var out []models.CompetitionStage
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		c, err := r.LockCompetition(id)
		if err != nil {
			return mapRepoErr(err)
		}
		ids := make([]uuid.UUID, len(in))
		for i, p := range in {
			ids[i] = p.QuizID
		}
		owned, err := r.LockOwnedQuizzes(c.OwnerID, ids)
		if err != nil {
			return fmt.Errorf("lock stage quizzes: %w", err)
		}
		remaining, err := r.QuizQuestionCounts(owned)
		if err != nil {
			return fmt.Errorf("count stage questions: %w", err)
		}
		out, err = s.buildCompetitionStages(c, in, remaining)
		if err != nil {
			return err
		}
		if err := r.ReplaceCompetitionStages(id, out, s.clock.Now()); err != nil {
			return fmt.Errorf("replace competition stages: %w", err)
		}
		return nil
	})
	return out, err
}

func (s *Studio) buildCompetitionStages(c *models.Competition, in []CompetitionStageInput, remaining map[uuid.UUID]int) ([]models.CompetitionStage, error) {
	out := make([]models.CompetitionStage, len(in))
	for i, p := range in {
		// Her quiz kendi imlecini tutar. Sayı verilmezse kalanın tamamı tüketilir.
		n := remaining[p.QuizID]
		if p.QuestionCount != nil {
			n = *p.QuestionCount
		}
		if n < 1 || n > remaining[p.QuizID] {
			return nil, ErrValidation
		}
		remaining[p.QuizID] -= n
		if p.AdvanceCount != nil && (*p.AdvanceCount < 1 || *p.AdvanceCount > maxTeamsPerStage) {
			return nil, ErrValidation
		}
		if p.AnswerMode != nil && !validAnswerMode(*p.AnswerMode) {
			return nil, ErrValidation
		}
		if p.ScoringRule == "" {
			p.ScoringRule = "fixed"
		}
		if _, ok := s.rules.Get(p.ScoringRule); !ok {
			return nil, ErrValidation
		}
		title, err := normalizeText(p.Title, textRule{max: maxTitleRunes}, c.ContentLocales, c.DefaultLocale)
		if err != nil {
			return nil, err
		}
		out[i] = models.CompetitionStage{ID: uuid.New(), CompetitionID: c.ID, Position: int16(i), QuizID: p.QuizID, Title: title,
			QuestionCount: p.QuestionCount, AdvanceCount: p.AdvanceCount, CarryPoints: p.AdvanceCount != nil && p.CarryPoints,
			AnswerMode: p.AnswerMode, ScoringRule: p.ScoringRule}
	}
	return out, nil
}

type QuizInCompetitionError struct {
	Competitions []repository.CompetitionRef
}

func (e *QuizInCompetitionError) Error() string { return ErrQuizInCompetition.Code }
func (e *QuizInCompetitionError) Unwrap() error { return ErrQuizInCompetition }
