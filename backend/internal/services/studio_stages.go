package services

import (
	"context"
	"fmt"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya etap uçlarıdır (PC §3.5, §8.4).

const (
	maxStagesPerCompetition = 10
	maxTeamsPerStage        = 20
)

// StageInput POST /competitions/:id/stages gövdesidir.
type StageInput struct {
	Title        models.LocalizedText `json:"title"`
	AnswerMode   *string              `json:"answer_mode"`
	ScoringRule  string               `json:"scoring_rule"`
	AdvanceCount *int                 `json:"advance_count"`
	CarryPoints  bool                 `json:"carry_points"`
}

// StagePatch PATCH /stages/:id gövdesidir. live/completed etapta yalnızca başlık değişir.
type StagePatch struct {
	Title        *models.LocalizedText `json:"title"`
	AnswerMode   Opt[*string]          `json:"answer_mode"`
	ScoringRule  *string               `json:"scoring_rule"`
	AdvanceCount Opt[*int]             `json:"advance_count"`
	CarryPoints  *bool                 `json:"carry_points"`
}

func (s *Studio) validScoringRule(key string) bool {
	_, ok := s.rules.Get(key)
	return ok
}

// advanceValue advance_count'u doğrular: nil ya da 1..20.
func advanceValue(v *int) (*int16, error) {
	if v == nil {
		return nil, nil
	}
	if *v < 1 || *v > maxTeamsPerStage {
		return nil, ErrValidation
	}
	n := int16(*v)
	return &n, nil
}

// ListStages yarışmanın etaplarını soru/grup sayılarıyla döner.
func (s *Studio) ListStages(ctx context.Context, competitionID uuid.UUID) ([]repository.StageListRow, error) {
	r := s.store.Repo(ctx)
	if _, err := r.FindCompetition(competitionID); err != nil {
		return nil, mapRepoErr(err)
	}
	return r.ListStagesWithCounts(competitionID)
}

// CreateStage etabı yarışmanın sonuna ekler (en fazla 10 etap).
func (s *Studio) CreateStage(ctx context.Context, competitionID uuid.UUID, in StageInput) (*repository.StageListRow, string, error) {
	var out repository.StageListRow
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		c, err := r.LockCompetition(competitionID)
		if err != nil {
			return mapRepoErr(err)
		}
		status = c.Status
		title, err := normalizeText(in.Title, ruleTitle, c.ContentLocales, c.DefaultLocale)
		if err != nil {
			return err
		}
		if in.AnswerMode != nil && !validAnswerMode(*in.AnswerMode) {
			return ErrValidation
		}
		rule := in.ScoringRule
		if rule == "" {
			rule = "fixed"
		}
		if !s.validScoringRule(rule) {
			return ErrValidation
		}
		adv, err := advanceValue(in.AdvanceCount)
		if err != nil {
			return err
		}
		n, err := r.CountStages(competitionID)
		if err != nil {
			return fmt.Errorf("count stages: %w", err)
		}
		if n >= maxStagesPerCompetition {
			return ErrStageLimit
		}
		// carry_points yalnızca advance_count doluysa anlamlıdır (PC §3.5).
		carry := in.CarryPoints && adv != nil
		st := models.Stage{CompetitionID: competitionID, Position: int16(n), Title: title, AnswerMode: in.AnswerMode,
			ScoringRule: rule, AdvanceCount: adv, CarryPoints: carry, Status: models.StagePending}
		if err := r.CreateStage(&st); err != nil {
			return fmt.Errorf("create stage: %w", err)
		}
		out.Stage = st
		return touchContent(r, competitionID, s.clock.Now(), &status)
	})
	if err != nil {
		return nil, "", err
	}
	s.contentChanged(competitionID, status)
	return &out, status, nil
}

// PatchStage etabı kısmen günceller. pending olmayan etapta başlık dışında bir alanı değiştirmek
// 409 stage_not_pending verir (aynı değer göndermek değişiklik sayılmaz).
func (s *Studio) PatchStage(ctx context.Context, id uuid.UUID, in StagePatch) (*repository.StageListRow, string, error) {
	var out repository.StageListRow
	var compID uuid.UUID
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		st0, err := r.FindStage(id)
		if err != nil {
			return mapRepoErr(err)
		}
		c, err := r.LockCompetition(st0.CompetitionID)
		if err != nil {
			return mapRepoErr(err)
		}
		st, err := r.LockStage(id)
		if err != nil {
			return mapRepoErr(err)
		}
		compID, status = c.ID, c.Status
		fields := map[string]any{"updated_at": s.clock.Now()}

		// Yeni değerler.
		mode, rule, adv, carry := st.AnswerMode, st.ScoringRule, st.AdvanceCount, st.CarryPoints
		if in.AnswerMode.Set {
			if in.AnswerMode.Val != nil && !validAnswerMode(*in.AnswerMode.Val) {
				return ErrValidation
			}
			mode = in.AnswerMode.Val
		}
		if in.ScoringRule != nil {
			if !s.validScoringRule(*in.ScoringRule) {
				return ErrValidation
			}
			rule = *in.ScoringRule
		}
		if in.AdvanceCount.Set {
			if adv, err = advanceValue(in.AdvanceCount.Val); err != nil {
				return err
			}
		}
		if in.CarryPoints != nil {
			carry = *in.CarryPoints
		}
		if adv == nil {
			carry = false
		}
		if st.Status != models.StagePending &&
			(!equalPtr(mode, st.AnswerMode) || rule != st.ScoringRule || !equalPtr(adv, st.AdvanceCount) || carry != st.CarryPoints) {
			return ErrStageNotPending
		}
		if in.Title != nil {
			t, err := normalizeText(*in.Title, ruleTitle, c.ContentLocales, c.DefaultLocale)
			if err != nil {
				return err
			}
			fields["title"] = t
		}
		fields["answer_mode"], fields["scoring_rule"], fields["advance_count"], fields["carry_points"] = mode, rule, adv, carry
		if err := r.UpdateStage(id, fields); err != nil {
			return fmt.Errorf("update stage: %w", err)
		}
		if err := touchContent(r, compID, s.clock.Now(), &status); err != nil {
			return err
		}
		return s.loadStageRow(r, id, &out)
	})
	if err != nil {
		return nil, "", err
	}
	s.contentChanged(compID, status)
	return &out, status, nil
}

func equalPtr[T comparable](a, b *T) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

func (s *Studio) loadStageRow(r *repository.Repo, id uuid.UUID, out *repository.StageListRow) error {
	st, err := r.FindStage(id)
	if err != nil {
		return mapRepoErr(err)
	}
	rows, err := r.ListStagesWithCounts(st.CompetitionID)
	if err != nil {
		return err
	}
	for _, row := range rows {
		if row.ID == id {
			*out = row
			return nil
		}
	}
	return ErrNotFound
}

// DeleteStage etabı siler; oturumu varsa 409 stage_has_sessions. Kalan etapların konumları sıkıştırılır.
func (s *Studio) DeleteStage(ctx context.Context, id uuid.UUID) (string, error) {
	var compID uuid.UUID
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		st0, err := r.FindStage(id)
		if err != nil {
			return mapRepoErr(err)
		}
		c, err := r.LockCompetition(st0.CompetitionID)
		if err != nil {
			return mapRepoErr(err)
		}
		if _, err := r.LockStage(id); err != nil {
			return mapRepoErr(err)
		}
		compID, status = c.ID, c.Status
		n, err := r.CountSessionsByStage(id)
		if err != nil {
			return fmt.Errorf("count sessions: %w", err)
		}
		if n > 0 {
			return ErrStageHasSessions
		}
		if err := r.DeleteStage(id); err != nil {
			return fmt.Errorf("delete stage: %w", err)
		}
		rest, err := r.ListStages(compID)
		if err != nil {
			return err
		}
		ids := make([]uuid.UUID, len(rest))
		for i, st := range rest {
			ids[i] = st.ID
		}
		if err := r.SetStagePositions(compID, ids); err != nil {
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

// ReorderStages etapları verilen tam listeye göre yeniden sıralar. Eksik/fazla/tekrarlı kimlik
// 400 order_mismatch; yarışma live ise 409 competition_live.
func (s *Studio) ReorderStages(ctx context.Context, competitionID uuid.UUID, ids []uuid.UUID) ([]repository.StageListRow, string, error) {
	var out []repository.StageListRow
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		c, err := r.LockCompetition(competitionID)
		if err != nil {
			return mapRepoErr(err)
		}
		if c.Status == models.CompetitionLive {
			return ErrCompetitionLive
		}
		cur, err := r.ListStages(competitionID)
		if err != nil {
			return err
		}
		curIDs := make([]uuid.UUID, len(cur))
		for i, st := range cur {
			curIDs[i] = st.ID
		}
		if hasDuplicate(ids) || !sameSet(curIDs, ids) {
			return ErrOrderMismatch
		}
		if err := r.SetStagePositions(competitionID, ids); err != nil {
			return err
		}
		if err := touchContent(r, competitionID, s.clock.Now(), &status); err != nil {
			return err
		}
		out, err = r.ListStagesWithCounts(competitionID)
		return err
	})
	if err != nil {
		return nil, "", err
	}
	return out, status, nil
}
