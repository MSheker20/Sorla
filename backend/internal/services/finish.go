package services

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
)

const (
	// idleGameAfter bu kadar süre hiçbir şey yapılmayan açık oyun kendiliğinden kapanır (PC §4.10).
	idleGameAfter = 12 * time.Hour
	// IdleGameSweepEvery kapanacak oyunların arandığı aralıktır.
	IdleGameSweepEvery = 10 * time.Minute
	// finishTries okunan sürüm ile bir host eylemi yarışırsa yeniden deneme sayısıdır.
	finishTries = 3
)

// EndGame açık oyunu hangi durumda olursa olsun bitirir. results doğruysa ekranda son sıralama kalır
// (hiç soru açılmadıysa 409 no_scored_questions); yanlışsa süren oturum sonuçsuz kapanır.
func (s *Studio) EndGame(ctx context.Context, gameID uuid.UUID, actor Actor, results bool) error {
	for try := 0; try < finishTries; try++ {
		sess, err := s.game.OpenSession(ctx, gameID)
		if err != nil {
			return err
		}
		if sess == nil { // etaplar arası
			_, err = s.FinishGame(ctx, gameID)
			if errors.Is(err, ErrSessionOpen) {
				continue
			}
			return err
		}
		_, err = s.game.Act(ctx, ActionRequest{SessionID: sess.ID, Action: ActionFinishGame, FromVersion: sess.Version,
			RequestID: uuid.New(), Actor: actor, Results: results})
		if errors.Is(err, ErrVersionConflict) || errors.Is(err, ErrInvalidTransition) {
			continue
		}
		if err != nil {
			return err
		}
		s.revoker.ContentChanged(gameID)
		return nil
	}
	return ErrVersionConflict
}

// EndGameKeepingResults oyunu, gösterilecek sonuç varsa sonuçlarıyla bitirir (stüdyo ve otomatik kapanma).
func (s *Studio) EndGameKeepingResults(ctx context.Context, gameID uuid.UUID, actor Actor) error {
	err := s.EndGame(ctx, gameID, actor, true)
	if errors.Is(err, ErrNoScoredQuestions) {
		return s.EndGame(ctx, gameID, actor, false)
	}
	return err
}

// SweepIdleGames uzun süredir işlem görmeyen açık oyunları bitirir.
func (s *Studio) SweepIdleGames(ctx context.Context) {
	ids, err := s.store.Repo(ctx).ListIdleOpenGames(s.clock.Now().Add(-idleGameAfter))
	if err != nil {
		slog.ErrorContext(ctx, "list idle games", "error", err)
		return
	}
	for _, id := range ids {
		if err := s.EndGameKeepingResults(ctx, id, systemActor); err != nil {
			slog.ErrorContext(ctx, "finish idle game", "game_id", id, "error", err)
			continue
		}
		slog.InfoContext(ctx, "idle game finished", "game_id", id)
	}
}

// runFinishGame oyunu etabın ortasında da olsa bitirir (PC §4.3). Sonuç istenirse açılmamış soru
// iptal sayılır ve o anki sıralama kesinleşir.
func runFinishGame(t *txn) error {
	params := map[string]any{"results": t.req.Results}
	now := t.now
	if !t.req.Results {
		if err := t.r.UpdateStage(t.s.StageID, map[string]any{"status": models.StagePending, "completed_at": nil, "updated_at": now}); err != nil {
			return err
		}
		if err := t.r.FinishGame(t.s.GameID, now); err != nil {
			return fmt.Errorf("finish game: %w", err)
		}
		t.s.EndedAt = &now
		return t.record(ActionFinishGame, models.StatusAborted, params, true)
	}
	if err := discardOpenQuestion(t); err != nil {
		return err
	}
	res, err := scoredResults(t)
	if err != nil {
		return err
	}
	for _, row := range res.Ranking {
		if err := t.r.UpdateStageTeam(row.StageTeamID, map[string]any{"final_rank": row.Rank, "updated_at": now}); err != nil {
			return fmt.Errorf("update stage team: %w", err)
		}
	}
	if err := t.r.UpdateStage(t.s.StageID, map[string]any{"status": models.StageCompleted, "completed_at": now, "updated_at": now}); err != nil {
		return err
	}
	if err := t.r.FinishGame(t.s.GameID, now); err != nil {
		return fmt.Errorf("finish game: %w", err)
	}
	t.s.EndedAt = &now
	t.results = res
	return t.record(ActionFinishGame, models.StatusFinished, params, true)
}

// discardOpenQuestion ekranda olup cevabı açılmamış soruyu iptal eder.
func discardOpenQuestion(t *txn) error {
	t.s.AnswersOpenAt, t.s.DeadlineAt, t.s.PausedRemainingMS = nil, nil, nil
	if t.s.CurrentSQID == nil {
		return nil
	}
	sq, err := t.currentSQ()
	if err != nil {
		return err
	}
	if sq.Status != models.SQShown && sq.Status != models.SQAnswering && sq.Status != models.SQLocked {
		return nil
	}
	if err := leaveBracket(t); err != nil {
		return err
	}
	if _, err := t.r.VoidValidAnswers(sq.ID, t.now, t.hostID(), "question_skipped"); err != nil {
		return err
	}
	sq.Status = models.SQVoided
	if sq.ClosedAt == nil && sq.FirstOpenedAt != nil {
		now := t.now
		sq.ClosedAt = &now
	}
	return t.r.SaveSQ(sq)
}
