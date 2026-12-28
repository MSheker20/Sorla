// Package services iş kurallarını, oyun durum makinesini, zamanlayıcıyı ve puanlamayı
// barındırır. HTTP/gin bilmez; hatalar errors.go'daki kararlı kodlarla döner.
package services

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services/scoring"
	"github.com/google/uuid"
)

// Notifier durum değişikliğini gerçek zamanlı katmana bildirir (services → realtime arayüzü).
// Veri taşımaz; yalnızca oturum kimliği ve yeni rev (SSE `changed {"v": rev}`).
type Notifier interface {
	SessionChanged(sessionID uuid.UUID, rev int64)
	// AnswerChanged yalnız bir grubun cevabı/oyu değiştiğinde çağrılır; öteki grupların telefonlarına gitmez.
	AnswerChanged(sessionID, teamID uuid.UUID, rev int64)
}

type nopNotifier struct{}

func (nopNotifier) SessionChanged(uuid.UUID, int64)           {}
func (nopNotifier) AnswerChanged(uuid.UUID, uuid.UUID, int64) {}

// Actor eylemi yapan taraftır.
type Actor struct {
	Type string     // models.ActorHost | ActorAdmin | ActorSystem
	ID   *uuid.UUID // host oturumu ya da admin kimliği
}

// HostActor host oturumu aktörü üretir.
func HostActor(hostSessionID uuid.UUID) Actor {
	return Actor{Type: models.ActorHost, ID: &hostSessionID}
}

// AdminActor admin aktörü üretir.
func AdminActor(userID uuid.UUID) Actor { return Actor{Type: models.ActorAdmin, ID: &userID} }

var systemActor = Actor{Type: models.ActorSystem}

const (
	timerRetryDelay  = time.Second // E13: kapanış başarısızsa yeniden deneme
	timerSlack       = time.Millisecond
	timerCallTimeout = 5 * time.Second
	recoverScanLimit = 10000
)

// Game oyun durum makinesi, zamanlayıcı, cevap ve puan servisidir.
type Game struct {
	store  *repository.Store
	clock  Clock
	grace  time.Duration
	rules  scoring.Registry
	timers *timerMap
	notify Notifier

	summaries summaryCache
}

// GameOptions Game bağımlılıklarıdır.
type GameOptions struct {
	Store       *repository.Store
	Clock       Clock
	AnswerGrace time.Duration // ANSWER_GRACE_MS
	Rules       scoring.Registry
	Notifier    Notifier
}

// NewGame Game üretir. Clock ya da Rules boşsa gerçek saat ve varsayılan kurallar kullanılır.
func NewGame(o GameOptions) *Game {
	if o.Clock == nil {
		o.Clock = RealClock{}
	}
	if o.Rules == nil {
		o.Rules = scoring.DefaultRegistry()
	}
	if o.Notifier == nil {
		o.Notifier = nopNotifier{}
	}
	return &Game{store: o.Store, clock: o.Clock, grace: o.AnswerGrace, rules: o.Rules,
		timers: newTimerMap(o.Clock), notify: o.Notifier}
}

// Close tüm zamanlayıcıları durdurur ve çalışan geri çağrıları bekler (graceful shutdown).
func (g *Game) Close() { g.timers.stopAll() }

// Now servis saatini döner.
func (g *Game) Now() time.Time { return g.clock.Now() }

// expired PC §4.5: now > deadline_at + ANSWER_GRACE_MS ise pencere kapanmalıdır.
func (g *Game) expired(s *models.GameSession, now time.Time) bool {
	return s.Status == models.StatusAnswering && s.DeadlineAt != nil && now.After(s.DeadlineAt.Add(g.grace))
}

// syncTimer oturumun son durumuna göre zamanlayıcıyı kurar ya da iptal eder.
// Zamanlayıcı deadline + grace + 1 ms'de tetiklenir (kapanış koşulu "kesin büyük").
func (g *Game) syncTimer(s *models.GameSession) {
	if s.Status != models.StatusAnswering || s.DeadlineAt == nil {
		g.timers.cancel(s.ID)
		return
	}
	d := s.DeadlineAt.Add(g.grace + timerSlack).Sub(g.clock.Now())
	if d < 0 {
		d = 0
	}
	id := s.ID
	g.timers.set(id, d, func() { g.onDeadline(id) })
}

// onDeadline zamanlayıcı geri çağrısıdır: oturumu kilitler, koşulu yeniden doğrular.
func (g *Game) onDeadline(id uuid.UUID) {
	ctx, cancel := context.WithTimeout(context.Background(), timerCallTimeout)
	defer cancel()
	s, err := g.closeIfExpired(ctx, id)
	if err != nil {
		slog.Error("deadline close failed", "session_id", id, "err", err)
		g.timers.set(id, timerRetryDelay, func() { g.onDeadline(id) })
		return
	}
	g.syncTimer(s)
}

// closeIfExpired tembel kontrol (PC §4.5): oturum answering ve süre (grace dahil) geçmişse
// system_deadline geçişiyle locked'a alır. Güncel oturumu döner.
func (g *Game) closeIfExpired(ctx context.Context, id uuid.UUID) (*models.GameSession, error) {
	s, err := g.store.Repo(ctx).FindSession(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if !g.expired(s, g.clock.Now()) {
		return s, nil
	}
	closed := false
	err = g.store.InTx(ctx, func(r *repository.Repo) error {
		ls, err := r.LockSession(id)
		if err != nil {
			return err
		}
		s = ls
		now := g.clock.Now()
		if !g.expired(s, now) {
			return nil
		}
		t := &txn{g: g, r: r, s: s, actor: systemActor, now: now}
		sq, err := t.currentSQ()
		if err != nil {
			return err
		}
		if err := setWindow(t, sq, false); err != nil {
			return err
		}
		if err := t.record("system_deadline", models.StatusLocked, nil, false); err != nil {
			return err
		}
		closed = true
		return r.SaveSessionState(s)
	})
	if err != nil {
		return nil, fmt.Errorf("close expired session: %w", err)
	}
	if closed {
		g.timers.cancel(s.ID)
		g.notify.SessionChanged(s.ID, s.Rev)
	}
	return s, nil
}

// RecoverTimers API açılışında answering oturumları tarar: süresi geçmişse kapatır,
// geçmemişse zamanlayıcı kurar. paused oturumlara dokunulmaz (PC §4.5).
func (g *Game) RecoverTimers(ctx context.Context) error {
	ids, err := g.store.Repo(ctx).ListSessionIDsByStatus(models.StatusAnswering, recoverScanLimit)
	if err != nil {
		return err
	}
	for _, id := range ids {
		s, err := g.closeIfExpired(ctx, id)
		if err != nil {
			return err
		}
		g.syncTimer(s)
	}
	return nil
}

// State oturumu tembel kontrolden geçirip döner (her okuma için).
func (g *Game) State(ctx context.Context, sessionID uuid.UUID) (*models.GameSession, error) {
	return g.closeIfExpired(ctx, sessionID)
}

// mapRepoErr repository.ErrNotFound'u servis hatasına çevirir.
func mapRepoErr(err error) error {
	if errors.Is(err, repository.ErrNotFound) {
		return ErrNotFound
	}
	return err
}

// txn bir transaction içindeki eylem bağlamıdır.
type txn struct {
	g       *Game
	r       *repository.Repo
	s       *models.GameSession
	actor   Actor
	now     time.Time
	req     *ActionRequest
	results *StageResults
}

// record durum geçişini uygular: durum değişir, version ve rev birlikte artar, SessionTransition yazılır.
// withRequest true ise satır isteğin request_id'sini taşır (idempotency anahtarı).
func (t *txn) record(action, to string, params map[string]any, withRequest bool) error {
	from := t.s.Status
	t.s.Status = to
	if to != models.StatusSlideShown {
		t.s.CurrentSlideID = nil // slayt yalnız slide_shown'da ekrandadır
	}
	t.s.Version++
	t.s.Rev++
	t.s.UpdatedAt = t.now
	tr := models.SessionTransition{
		SessionID:    t.s.ID,
		VersionAfter: t.s.Version,
		Action:       action,
		FromStatus:   from,
		ToStatus:     to,
		ActorType:    &t.actor.Type,
		ActorID:      t.actor.ID,
		CreatedAt:    t.now,
	}
	if params != nil {
		b, err := json.Marshal(params)
		if err != nil {
			return fmt.Errorf("marshal transition params: %w", err)
		}
		tr.Params = b
	}
	if withRequest && t.req != nil {
		rid := t.req.RequestID
		tr.RequestID = &rid
	}
	if err := t.r.InsertTransition(&tr); err != nil {
		return fmt.Errorf("insert transition: %w", err)
	}
	return nil
}

func (t *txn) currentSQ() (*models.SessionQuestion, error) {
	if t.s.CurrentSQID == nil {
		return nil, fmt.Errorf("session %s has no current question", t.s.ID)
	}
	sq, err := t.r.FindSQ(*t.s.CurrentSQID)
	if err != nil {
		return nil, fmt.Errorf("load current question: %w", err)
	}
	return sq, nil
}

func (t *txn) hostID() *uuid.UUID { return t.actor.ID }

// ---- oturum açma

// CreateSessionRequest create_session eylemi (PC §4.3, §8.9).
type CreateSessionRequest struct {
	GameID        uuid.UUID // host token'ının oyunu
	StageID       uuid.UUID
	RequestID     uuid.UUID
	HostSessionID *uuid.UUID
}

// CreateSession etap için oyun oturumu açar. Aynı request_id ile tekrar gelirse aynı oturumu
// döner (replayed = true).
func (g *Game) CreateSession(ctx context.Context, req CreateSessionRequest) (*models.GameSession, bool, error) {
	if req.RequestID == uuid.Nil {
		return nil, false, ErrInvalidRequestID
	}
	var out *models.GameSession
	replayed := false
	err := g.store.InTx(ctx, func(r *repository.Repo) error {
		out, replayed = nil, false // InTx yeniden denerse önceki tur taşınmaz
		game, err := r.LockGame(req.GameID)
		if err != nil {
			return mapRepoErr(err)
		}
		if tr, err := r.FindTransitionByActionRequest("create_session", req.RequestID); err == nil {
			s, err := r.FindSession(tr.SessionID)
			if err != nil {
				return err
			}
			if s.GameID != game.ID {
				return ErrRequestIDReused
			}
			out, replayed = s, true
			return nil
		} else if !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		out, err = g.createSessionTx(r, game, req.StageID, req.RequestID, models.ActorHost, req.HostSessionID)
		return err
	})
	if err != nil {
		return nil, false, err
	}
	if !replayed {
		g.notify.SessionChanged(out.ID, out.Rev)
	}
	return out, replayed, nil
}

// createSessionTx create_session yan etkilerini uygular; çağıran oyun satırını kilitlemiştir
// (kilit sırası oyun → etap → oturum). Oyun açılışı da aynı yolu kullanır (actor = system).
func (g *Game) createSessionTx(r *repository.Repo, game *models.Game, stageID, requestID uuid.UUID, actorType string, hostSessionID *uuid.UUID) (*models.GameSession, error) {
	if game.Status != models.GameOpen {
		return nil, ErrGameFinished
	}
	stage, err := r.LockStage(stageID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if stage.GameID != game.ID {
		return nil, ErrNotFound
	}
	if _, err := r.FindOpenSession(game.ID); err == nil {
		return nil, ErrSessionOpen
	} else if !errors.Is(err, repository.ErrNotFound) {
		return nil, err
	}
	if stage.Status != models.StagePending {
		return nil, ErrStageNotPending
	}
	var prev *models.GameStage
	if stage.Position > 0 {
		p, err := r.FindStageByPosition(game.ID, stage.Position-1)
		if err != nil && !errors.Is(err, repository.ErrNotFound) {
			return nil, err
		}
		if err == nil {
			if p.Status != models.StageCompleted {
				return nil, ErrPreviousStageIncomplete
			}
			prev = p
		}
	}
	sts, err := r.ListStageTeams(stage.ID)
	if err != nil {
		return nil, err
	}
	active := 0
	for _, st := range sts {
		if st.Status == models.StageTeamActive {
			active++
		}
	}
	// Açık girişte lobi 0 grupla açılır; gruplar katıldıkça eklenir (PC §4.3).
	if game.JoinMode == models.JoinTeams && active < 2 {
		return nil, ErrNotEnoughTeams
	}
	now := g.clock.Now()
	s := &models.GameSession{
		GameID:               game.ID,
		StageID:              stage.ID,
		Status:               models.StatusLobby,
		Version:              1,
		Rev:                  1,
		ContentLocale:        game.DefaultLocale,
		PlayersEnabled:       game.PlayersEnabled,
		OptionsWithTimer:     game.OptionsWithTimer,
		StartedAt:            now,
		CreatedByHostSession: hostSessionID,
		CreatedAt:            now,
		UpdatedAt:            now,
	}
	if err := r.CreateSession(s); err != nil {
		if repository.IsUniqueViolation(err, models.ConstraintSessionOnePerGame) {
			return nil, ErrSessionOpen
		}
		return nil, fmt.Errorf("create session: %w", err)
	}
	rid := requestID
	tr := models.SessionTransition{SessionID: s.ID, VersionAfter: s.Version, Action: "create_session",
		FromStatus: "none", ToStatus: models.StatusLobby, ActorType: &actorType, ActorID: hostSessionID,
		RequestID: &rid, CreatedAt: now}
	if err := r.InsertTransition(&tr); err != nil {
		return nil, fmt.Errorf("insert transition: %w", err)
	}
	if err := r.UpdateStage(stage.ID, map[string]any{"status": models.StageLive, "updated_at": now}); err != nil {
		return nil, err
	}
	if prev != nil {
		if err := g.writeCarryIn(r, prev, stage, s, sts, now); err != nil {
			return nil, err
		}
	}
	return s, nil
}

// writeCarryIn PC §6.5: önceki etapta ilerleyen her gruba, önceki etap toplamı kadar
// carry_in olayı yazar. Anahtar etap bazlıdır; yeniden açılışta tekrar yazılmaz.
func (g *Game) writeCarryIn(r *repository.Repo, prev, stage *models.GameStage, s *models.GameSession, sts []models.StageTeam, now time.Time) error {
	if !prev.CarryPoints || prev.AdvanceCount == nil {
		return nil
	}
	prevSession, err := r.FindFinishedSession(prev.ID)
	if errors.Is(err, repository.ErrNotFound) {
		return nil
	}
	if err != nil {
		return err
	}
	totals, err := r.StageTotals(prev.ID, prevSession.ID)
	if err != nil {
		return err
	}
	prevTeams, err := r.ListStageTeams(prev.ID)
	if err != nil {
		return err
	}
	advanced := map[uuid.UUID]bool{}
	for _, st := range prevTeams {
		if st.Status == models.StageTeamAdvanced {
			advanced[st.TeamID] = true
		}
	}
	for _, st := range sts {
		if !advanced[st.TeamID] || st.Status != models.StageTeamActive {
			continue
		}
		delta := totals[st.TeamID]
		if delta == 0 {
			continue
		}
		e := &models.ScoreEvent{SessionID: s.ID, StageID: stage.ID, TeamID: st.TeamID, Kind: models.ScoreKindCarryIn,
			Delta: delta, IdempotencyKey: fmt.Sprintf("carry:%s:%s", stage.ID, st.TeamID),
			ActorType: models.ActorSystem, CreatedAt: now}
		if _, err := r.InsertScoreEventIfAbsent(e); err != nil {
			return err
		}
	}
	return nil
}
