package services

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/google/uuid"
)

// AnswerResult cevap işleminin sonucu. Replayed: aynı request_id tekrarı (E3).
type AnswerResult struct {
	Answer   models.Answer
	Replayed bool
}

// PlayerAnswerRequest POST /play/answers (PC §4.7). TeamID ve DeviceID kimlik bilgisinden gelir.
type PlayerAnswerRequest struct {
	SessionID uuid.UUID
	TeamID    uuid.UUID
	DeviceID  uuid.UUID
	SQID      uuid.UUID
	OptionID  uuid.UUID
	Value     *float64 // değer tahmini; şıklı soruda nil
	RequestID uuid.UUID
}

// HostAnswerRequest POST /host/game/:sid/answers.
type HostAnswerRequest struct {
	SessionID     uuid.UUID
	SQID          uuid.UUID
	TeamID        uuid.UUID
	OptionID      uuid.UUID
	Value         *float64
	RequestID     uuid.UUID
	HostSessionID uuid.UUID
}

// OverrideAnswerRequest PUT /host/game/:sid/answers/:teamId.
type OverrideAnswerRequest struct {
	SessionID     uuid.UUID
	TeamID        uuid.UUID
	SQID          uuid.UUID
	OptionID      uuid.UUID
	Value         *float64
	Reason        string
	RequestID     uuid.UUID
	HostSessionID uuid.UUID
}

// DeleteAnswerRequest DELETE /host/game/:sid/answers/:teamId.
type DeleteAnswerRequest struct {
	SessionID     uuid.UUID
	TeamID        uuid.UUID
	SQID          uuid.UUID
	Reason        string
	HostSessionID uuid.UUID
}

// SubmitPlayerAnswer grubun cevabını kabul eder. received_at, transaction'a girmeden alınan
// sunucu zamanıdır (kilit bekleme süresi cevabın aleyhine sayılmaz, PC §4.5). Oturum satırı
// FOR SHARE ile okunur; host geçişleri FOR UPDATE aldığı için reveal ile yarışmaz (E6).
// Kabul yolunda doğru/yanlış dalı yoktur (zamanlama yan kanalı, PC §5.2).
func (g *Game) SubmitPlayerAnswer(ctx context.Context, req PlayerAnswerRequest) (*AnswerResult, error) {
	received := g.clock.Now()
	if req.RequestID == uuid.Nil {
		return nil, ErrInvalidRequestID
	}
	if _, err := g.closeIfExpired(ctx, req.SessionID); err != nil {
		return nil, err
	}
	var res *AnswerResult
	err := g.store.InTx(ctx, func(r *repository.Repo) error {
		s, err := r.ShareSession(req.SessionID)
		if err != nil {
			return mapRepoErr(err)
		}
		if prev, err := replayAnswer(r, req.SessionID, req.RequestID, req.TeamID); prev != nil || err != nil {
			res = prev
			return err
		}
		if s.CurrentSQID == nil || *s.CurrentSQID != req.SQID {
			return ErrQuestionNotCurrent
		}
		switch s.Status {
		case models.StatusAnswering:
		case models.StatusPaused:
			return ErrGamePaused
		default:
			return ErrAnswerWindowClosed
		}
		if s.DeadlineAt == nil || received.After(s.DeadlineAt.Add(g.grace)) {
			return ErrAnswerWindowClosed
		}
		sq, err := r.FindSQ(req.SQID)
		if err != nil {
			return mapRepoErr(err)
		}
		if sq.AnswerMode == models.ModeHost {
			return ErrAnswerModeForbidsPlayers
		}
		if err := checkTeamAndChoice(r, s, sq, req.TeamID, req.OptionID, req.Value); err != nil {
			return err
		}
		accepted := g.clock.Now()
		a := &models.Answer{SessionID: s.ID, SQID: sq.ID, TeamID: req.TeamID, OptionID: optionPtr(req.OptionID), NumericValue: req.Value,
			Source: models.SourcePlayer, PlayerDeviceID: &req.DeviceID, AcceptedAt: accepted,
			RequestID: req.RequestID, CreatedAt: accepted}
		if sq.FirstOpenedAt != nil {
			ms := int(accepted.Sub(*sq.FirstOpenedAt).Milliseconds())
			a.ResponseMS = &ms
		}
		res, err = insertAnswer(r, a)
		return err
	})
	if err != nil {
		return nil, err
	}
	g.afterAnswer(ctx, req.SessionID, res)
	return res, nil
}

// SubmitHostAnswer host'un bir grup adına cevap girmesidir (host/both modu; PC §4.6).
func (g *Game) SubmitHostAnswer(ctx context.Context, req HostAnswerRequest) (*AnswerResult, error) {
	if req.RequestID == uuid.Nil {
		return nil, ErrInvalidRequestID
	}
	if _, err := g.closeIfExpired(ctx, req.SessionID); err != nil {
		return nil, err
	}
	var res *AnswerResult
	err := g.store.InTx(ctx, func(r *repository.Repo) error {
		s, err := r.ShareSession(req.SessionID)
		if err != nil {
			return mapRepoErr(err)
		}
		if prev, err := replayAnswer(r, req.SessionID, req.RequestID, req.TeamID); prev != nil || err != nil {
			res = prev
			return err
		}
		sq, err := hostAnswerTarget(r, s, req.SQID)
		if err != nil {
			return err
		}
		if sq.AnswerMode == models.ModePlayers {
			return ErrAnswerModeForbidsHost
		}
		if err := checkTeamAndChoice(r, s, sq, req.TeamID, req.OptionID, req.Value); err != nil {
			return err
		}
		now := g.clock.Now()
		hid := req.HostSessionID
		a := &models.Answer{SessionID: s.ID, SQID: sq.ID, TeamID: req.TeamID, OptionID: optionPtr(req.OptionID), NumericValue: req.Value,
			Source: models.SourceHost, HostSessionID: &hid, AcceptedAt: now, RequestID: req.RequestID, CreatedAt: now}
		res, err = insertAnswer(r, a)
		return err
	})
	if err != nil {
		return nil, err
	}
	g.afterAnswer(ctx, req.SessionID, res)
	return res, nil
}

// OverrideAnswer host'un grubun cevabını değiştirmesidir: revealed öncesi (question_shown hariç),
// tüm modlarda; mevcut geçerli cevap voided olur, yeni satır source=host (PC §4.7).
func (g *Game) OverrideAnswer(ctx context.Context, req OverrideAnswerRequest) (*AnswerResult, error) {
	if req.RequestID == uuid.Nil {
		return nil, ErrInvalidRequestID
	}
	if !validReason(req.Reason) {
		return nil, ErrValidation
	}
	if _, err := g.closeIfExpired(ctx, req.SessionID); err != nil {
		return nil, err
	}
	var res *AnswerResult
	var rev int64
	err := g.store.InTx(ctx, func(r *repository.Repo) error {
		s, err := r.LockSession(req.SessionID)
		if err != nil {
			return mapRepoErr(err)
		}
		if prev, err := replayAnswer(r, req.SessionID, req.RequestID, req.TeamID); prev != nil || err != nil {
			res = prev
			return err
		}
		sq, err := hostAnswerTarget(r, s, req.SQID)
		if err != nil {
			return err
		}
		if err := checkTeamAndChoice(r, s, sq, req.TeamID, req.OptionID, req.Value); err != nil {
			return err
		}
		now := g.clock.Now()
		hid := req.HostSessionID
		if ex, err := r.FindValidAnswer(sq.ID, req.TeamID); err == nil {
			if _, err := r.VoidAnswer(ex.ID, now, &hid, req.Reason); err != nil {
				return err
			}
		} else if !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		a := &models.Answer{SessionID: s.ID, SQID: sq.ID, TeamID: req.TeamID, OptionID: optionPtr(req.OptionID), NumericValue: req.Value,
			Source: models.SourceHost, HostSessionID: &hid, AcceptedAt: now, RequestID: req.RequestID, CreatedAt: now}
		ok, err := r.InsertAnswer(a)
		if err != nil {
			return err
		}
		if !ok {
			return fmt.Errorf("override insert conflicted for team %s", req.TeamID)
		}
		rev, err = r.BumpSessionRev(s.ID, now)
		if err != nil {
			return err
		}
		res = &AnswerResult{Answer: *a}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if !res.Replayed {
		g.notify.AnswerChanged(req.SessionID, req.TeamID, rev)
	}
	return res, nil
}

// DeleteAnswer grubun geçerli cevabını revealed öncesi geçersiz kılar; grup (mod ve pencere
// izin veriyorsa) yeniden cevap verebilir.
func (g *Game) DeleteAnswer(ctx context.Context, req DeleteAnswerRequest) error {
	if !validReason(req.Reason) {
		return ErrValidation
	}
	if _, err := g.closeIfExpired(ctx, req.SessionID); err != nil {
		return err
	}
	var rev int64
	err := g.store.InTx(ctx, func(r *repository.Repo) error {
		s, err := r.LockSession(req.SessionID)
		if err != nil {
			return mapRepoErr(err)
		}
		sq, err := hostAnswerTarget(r, s, req.SQID)
		if err != nil {
			return err
		}
		ex, err := r.FindValidAnswer(sq.ID, req.TeamID)
		if err != nil {
			return mapRepoErr(err)
		}
		now := g.clock.Now()
		hid := req.HostSessionID
		if _, err := r.VoidAnswer(ex.ID, now, &hid, req.Reason); err != nil {
			return err
		}
		rev, err = r.BumpSessionRev(s.ID, now)
		return err
	})
	if err != nil {
		return err
	}
	g.notify.AnswerChanged(req.SessionID, req.TeamID, rev)
	return nil
}

// hostAnswerTarget host cevap işlemlerinin ortak durum kontrolü: geçerli soru, revealed öncesi,
// question_shown hariç.
func hostAnswerTarget(r *repository.Repo, s *models.GameSession, sqID uuid.UUID) (*models.SessionQuestion, error) {
	if s.CurrentSQID == nil || *s.CurrentSQID != sqID {
		return nil, ErrQuestionNotCurrent
	}
	sq, err := r.FindSQ(sqID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if sq.RevealedAt != nil || sq.Status == models.SQRevealed || sq.Status == models.SQVoided {
		return nil, ErrAlreadyRevealed
	}
	switch s.Status {
	case models.StatusAnswering, models.StatusPaused, models.StatusLocked:
		return sq, nil
	default:
		return nil, ErrAnswerWindowClosed
	}
}

// maxNumericAnswer değer tahmini cevabının mutlak üst sınırıdır (stüdyodaki doğru değerle aynı).
const maxNumericAnswer = 1e15

// optionPtr boş kimliği (değer tahmini cevabı) nil'e çevirir.
func optionPtr(id uuid.UUID) *uuid.UUID {
	if id == uuid.Nil {
		return nil
	}
	return &id
}

// checkTeamAndChoice grubu ve cevabın soru tipine uygunluğunu doğrular: değer tahmininde yalnız sayı,
// şıklı soruda yalnız bu sorunun şıkkı kabul edilir.
func checkTeamAndChoice(r *repository.Repo, s *models.GameSession, sq *models.SessionQuestion, teamID, optionID uuid.UUID, value *float64) error {
	q, err := r.FindGameQuestion(sq.GameQuestionID)
	if err != nil {
		return err
	}
	if q.Type == questiontypes.Versus {
		return ErrValidation // oylar /votes uçlarından gelir
	}
	if q.Type == questiontypes.Numeric {
		if optionID != uuid.Nil {
			return ErrOptionNotInQuestion
		}
		if value == nil || math.Abs(*value) > maxNumericAnswer {
			return ErrValidation
		}
	} else if value != nil {
		return ErrValidation
	}
	return checkTeamAndOption(r, s, sq, teamID, optionID, q.Type == questiontypes.Numeric)
}

func checkTeamAndOption(r *repository.Repo, s *models.GameSession, sq *models.SessionQuestion, teamID, optionID uuid.UUID, noOption bool) error {
	st, err := r.FindStageTeam(s.StageID, teamID)
	if errors.Is(err, repository.ErrNotFound) {
		return ErrTeamNotInStage
	}
	if err != nil {
		return err
	}
	if st.Status != models.StageTeamActive {
		return ErrTeamNotInStage
	}
	// Eşitlik turu sorusunda yalnız eşit küme cevap verir (PC §4.7); ret soru bilgisi taşımaz.
	if sq.TiebreakTeamIDs != nil && !sq.TiebreakTeamIDs.Contains(teamID.String()) {
		return ErrNotInTiebreak
	}
	if noOption {
		return nil
	}
	opt, err := r.FindGameOption(optionID)
	if errors.Is(err, repository.ErrNotFound) {
		return ErrOptionNotInQuestion
	}
	if err != nil {
		return err
	}
	if opt.GameQuestionID != sq.GameQuestionID {
		return ErrOptionNotInQuestion
	}
	return nil
}

// replayAnswer aynı request_id ile kayıt varsa onu döner (aynı grup) ya da request_id_reused.
func replayAnswer(r *repository.Repo, sessionID, requestID, teamID uuid.UUID) (*AnswerResult, error) {
	a, err := r.FindAnswerByRequest(sessionID, requestID)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if a.TeamID != teamID {
		return nil, ErrRequestIDReused
	}
	return &AnswerResult{Answer: *a, Replayed: true}, nil
}

// insertAnswer ON CONFLICT DO NOTHING ile ekler; çakışmada eşzamanlı aynı request_id tekrarını
// ya da grubun mevcut geçerli cevabını (already_answered + option_id) ayırt eder.
func insertAnswer(r *repository.Repo, a *models.Answer) (*AnswerResult, error) {
	ok, err := r.InsertAnswer(a)
	if err != nil {
		return nil, err
	}
	if ok {
		return &AnswerResult{Answer: *a}, nil
	}
	if prev, err := replayAnswer(r, a.SessionID, a.RequestID, a.TeamID); prev != nil || err != nil {
		return prev, err
	}
	ex, err := r.FindValidAnswer(a.SQID, a.TeamID)
	if err != nil {
		return nil, fmt.Errorf("load conflicting answer: %w", err)
	}
	return nil, &AlreadyAnsweredError{OptionID: ex.OptionID, Value: ex.NumericValue}
}

// afterAnswer kabul sonrası yalnızca rev'i artırır ve bildirir; version (host'un iyimser kilidi)
// değişmez, böylece cevaplar host'un close/reveal/skip eylemlerini version_conflict'e düşürmez.
// Artış cevap transaction'ının dışında, tek atomik UPDATE ile yapılır: FOR SHARE tutan eşzamanlı
// cevap transaction'ları aynı satırı güncellemeye çalışsaydı kilit yükseltmesi deadlock'a yol açardı.
func (g *Game) afterAnswer(ctx context.Context, sessionID uuid.UUID, res *AnswerResult) {
	if res == nil || res.Replayed {
		return
	}
	g.bumpRev(ctx, sessionID, res.Answer.TeamID)
}

func (g *Game) bumpRev(ctx context.Context, sessionID, teamID uuid.UUID) {
	v, err := g.store.Repo(ctx).BumpSessionRev(sessionID, g.clock.Now())
	if err != nil {
		// Cevap kaydedildi; rev artışı başarısızsa yalnızca bildirim gecikir.
		slog.Warn("answer rev bump failed", "session_id", sessionID, "err", err)
		return
	}
	g.notify.AnswerChanged(sessionID, teamID, v)
}
