package services

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

const (
	maxManualDelta   = 10000
	scoreEventsLimit = 10000
	// Puan düzeltme/geri alma için geçiş log'una yazılan eylem adları (PC §4.3 dışı; bkz. rapor).
	actionScoreAdjustment = "score_adjustment"
	actionScoreReversal   = "score_reversal"
)

// ScoreEventResult puan olayı işleminin sonucu.
type ScoreEventResult struct {
	Event    models.ScoreEvent
	Replayed bool
}

// ManualAdjustRequest POST /host/game/:sid/score-adjustments (PC §6.4).
type ManualAdjustRequest struct {
	SessionID uuid.UUID
	TeamID    uuid.UUID
	Delta     int
	Reason    string
	SQID      *uuid.UUID
	RequestID uuid.UUID
	Actor     Actor
}

// ReverseRequest POST /host/game/:sid/score-events/:eventId/reverse (PC §6.4).
type ReverseRequest struct {
	SessionID uuid.UUID
	EventID   uuid.UUID
	Reason    string
	RequestID uuid.UUID
	Actor     Actor
}

// scoreWritable etap kesinleşmediyse (stage_results dahil) puan olayı yazılabilir.
func scoreWritable(s *models.GameSession) error {
	switch s.Status {
	case models.StatusFinished:
		return ErrStageFinalized
	case models.StatusAborted:
		return ErrInvalidTransition
	}
	return nil
}

// ManualAdjust `manual` puan olayı ekler; idempotency anahtarı manual:{request_id}.
func (g *Game) ManualAdjust(ctx context.Context, req ManualAdjustRequest) (*ScoreEventResult, error) {
	if req.RequestID == uuid.Nil {
		return nil, ErrInvalidRequestID
	}
	if req.Delta == 0 || req.Delta < -maxManualDelta || req.Delta > maxManualDelta || !validReason(req.Reason) {
		return nil, ErrValidation
	}
	var res *ScoreEventResult
	var rev int64
	err := g.store.InTx(ctx, func(r *repository.Repo) error {
		s, err := r.LockSession(req.SessionID)
		if err != nil {
			return mapRepoErr(err)
		}
		key := "manual:" + req.RequestID.String()
		if e, err := r.FindScoreEventByKey(key); err == nil {
			if e.SessionID != s.ID || e.TeamID != req.TeamID {
				return ErrRequestIDReused
			}
			res = &ScoreEventResult{Event: *e, Replayed: true}
			return nil
		} else if !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		if err := scoreWritable(s); err != nil {
			return err
		}
		if _, err := r.FindStageTeam(s.StageID, req.TeamID); err != nil {
			if errors.Is(err, repository.ErrNotFound) {
				return ErrTeamNotInStage
			}
			return err
		}
		if req.SQID != nil {
			sq, err := r.FindSQ(*req.SQID)
			if err != nil {
				return mapRepoErr(err)
			}
			if sq.SessionID != s.ID {
				return ErrNotFound
			}
		}
		now := g.clock.Now()
		reason := req.Reason
		e := &models.ScoreEvent{SessionID: s.ID, StageID: s.StageID, TeamID: req.TeamID, SQID: req.SQID,
			Kind: models.ScoreKindManual, Delta: req.Delta, IdempotencyKey: key, Reason: &reason,
			ActorType: req.Actor.Type, ActorID: req.Actor.ID, CreatedAt: now}
		if err := r.InsertScoreEvent(e); err != nil {
			return err
		}
		t := &txn{g: g, r: r, s: s, actor: req.Actor, now: now, req: &ActionRequest{RequestID: req.RequestID}}
		if err := t.record(actionScoreAdjustment, s.Status, map[string]any{"event_id": e.ID}, true); err != nil {
			return err
		}
		if err := r.SaveSessionState(s); err != nil {
			return err
		}
		rev = s.Rev
		res = &ScoreEventResult{Event: *e}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if !res.Replayed {
		g.notify.SessionChanged(req.SessionID, rev)
	}
	return res, nil
}

// Reverse tek bir olayı ters kayıtla geri alır. Aynı request_id tekrarında aynı ters kayıt
// döner; başka bir istekle ikinci geri alma 409 already_reversed.
func (g *Game) Reverse(ctx context.Context, req ReverseRequest) (*ScoreEventResult, error) {
	if req.RequestID == uuid.Nil {
		return nil, ErrInvalidRequestID
	}
	if !validReason(req.Reason) {
		return nil, ErrValidation
	}
	var res *ScoreEventResult
	var newRev int64
	err := g.store.InTx(ctx, func(r *repository.Repo) error {
		s, err := r.LockSession(req.SessionID)
		if err != nil {
			return mapRepoErr(err)
		}
		if tr, err := r.FindTransitionByRequest(s.ID, req.RequestID); err == nil {
			if tr.Action != actionScoreReversal {
				return ErrRequestIDReused
			}
			var done struct {
				EventID uuid.UUID `json:"event_id"`
			}
			if err := json.Unmarshal(tr.Params, &done); err != nil {
				return fmt.Errorf("transition params: %w", err)
			}
			if done.EventID != req.EventID { // başka olayın (belki başka oyunun) kaydı dönmesin
				return ErrRequestIDReused
			}
			rev, err := r.FindReversalOf(req.EventID)
			if err != nil {
				return ErrRequestIDReused
			}
			res = &ScoreEventResult{Event: *rev, Replayed: true}
			return nil
		} else if !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		if err := scoreWritable(s); err != nil {
			return err
		}
		e, err := r.FindScoreEvent(req.EventID)
		if err != nil {
			return mapRepoErr(err)
		}
		// carry_in olayları etap bazlıdır: iptal edilip yeniden açılan oturumda da geri alınabilir.
		if e.SessionID != s.ID && !(e.Kind == models.ScoreKindCarryIn && e.StageID == s.StageID) {
			return ErrNotFound
		}
		if e.Kind == models.ScoreKindReversal {
			return ErrCannotReverseReversal
		}
		if _, err := r.FindReversalOf(e.ID); err == nil {
			return ErrAlreadyReversed
		} else if !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		now := g.clock.Now()
		rev := reversalOf(e, req.Reason, req.Actor, now)
		if err := r.InsertScoreEvent(rev); err != nil {
			if repository.IsUniqueViolation(err, models.ConstraintScoreReverses) || repository.IsUniqueViolation(err, models.ConstraintScoreIdempotency) {
				return ErrAlreadyReversed
			}
			return err
		}
		t := &txn{g: g, r: r, s: s, actor: req.Actor, now: now, req: &ActionRequest{RequestID: req.RequestID}}
		if err := t.record(actionScoreReversal, s.Status, map[string]any{"event_id": e.ID}, true); err != nil {
			return err
		}
		if err := r.SaveSessionState(s); err != nil {
			return err
		}
		newRev = s.Rev
		res = &ScoreEventResult{Event: *rev}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if !res.Replayed {
		g.notify.SessionChanged(req.SessionID, newRev)
	}
	return res, nil
}

// Results oturumun güncel etap sıralamasını döner (her istekte SUM(delta), S07).
func (g *Game) Results(ctx context.Context, sessionID uuid.UUID) (*StageResults, error) {
	s, err := g.closeIfExpired(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	r := g.store.Repo(ctx)
	stage, err := r.FindStage(s.StageID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	return computeResults(r, s, stage)
}

// ListScoreEvents oturumun puan olaylarını seq sırasıyla döner (yalnızca host görünümü).
func (g *Game) ListScoreEvents(ctx context.Context, sessionID uuid.UUID) ([]models.ScoreEvent, error) {
	return g.store.Repo(ctx).ListScoreEvents(sessionID, scoreEventsLimit)
}
