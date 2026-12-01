package services

import (
	"context"
	"errors"

	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// abortTries admin'in okuduğu sürüm ile host eylemi yarışırsa yeniden deneme sayısıdır.
const abortTries = 3

// AbortOpenSession yarışmanın açık oturumunu admin olarak iptal eder (PC §8.3, §4.3; S01). Mevcut
// `abort` eylemi yeniden kullanılır: onay `ABORT` olmalıdır (400 confirmation_mismatch); açık oturum
// yoksa 404 no_open_session. Admin güncel sürümü bilmediğinden oturum okunup o sürümle eylem
// uygulanır; host eylemiyle yarışılırsa (version_conflict) yeniden denenir.
func (g *Game) AbortOpenSession(ctx context.Context, competitionID, admin uuid.UUID, confirm string) error {
	if _, err := g.store.Repo(ctx).FindCompetition(competitionID); err != nil {
		return mapRepoErr(err)
	}
	for try := 0; try < abortTries; try++ {
		s, err := g.OpenSession(ctx, competitionID)
		if err != nil {
			return err
		}
		if s == nil {
			return ErrNoOpenSession
		}
		if confirm != "ABORT" {
			return ErrConfirmationMismatch
		}
		_, err = g.Act(ctx, ActionRequest{SessionID: s.ID, Action: ActionAbort, FromVersion: s.Version,
			RequestID: uuid.New(), Actor: AdminActor(admin), Confirm: confirm})
		if errors.Is(err, ErrVersionConflict) {
			continue
		}
		if errors.Is(err, repository.ErrNotFound) || errors.Is(err, ErrNotFound) {
			return ErrNoOpenSession
		}
		return err
	}
	return ErrVersionConflict
}
