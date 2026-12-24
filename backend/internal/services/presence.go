package services

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Yarışmacı telefonu PlayPingEvery'de bir yoklar (POST /play/ping). Akışın açık olması yetmez: bağlantısı
// sessizce ölen telefonun TCP akışı dakikalarca açık görünür (PC §3.16a).
const (
	teamOfflineAfter = 30 * time.Second
	lobbyRemoveAfter = 2 * time.Minute
	presenceForget   = 24 * time.Hour
	// PresenceSweepEvery kopma denetiminin aralığıdır.
	PresenceSweepEvery = 5 * time.Second
)

type teamSeen struct {
	game    uuid.UUID
	last    time.Time
	offline bool
	checked bool // lobide çıkarma denetimi yapıldı (oyun lobiye dönmez, bir kez yeter)
}

// teamPresence grupların son yoklama anıdır (bellek içi, tek replica).
// shortcut: API yeniden başlayınca, o sırada kopuk olan grup yeniden yoklayana dek "bağlantı yok" görünmez.
type teamPresence struct {
	mu    sync.Mutex
	teams map[uuid.UUID]*teamSeen
}

// PlayerPing grubun telefonunun yaşadığını kaydeder; kopuk görünüyorsa host ve display hemen tazelenir.
func (a *Access) PlayerPing(p *PlayerPrincipal) {
	now := a.clock.Now()
	a.presence.mu.Lock()
	s := a.presence.teams[p.TeamID]
	back := s != nil && s.offline
	a.presence.teams[p.TeamID] = &teamSeen{game: p.GameID, last: now}
	a.presence.mu.Unlock()
	if back {
		a.revoker.PresenceChanged(p.GameID)
	}
}

// TeamOffline grubun telefonundan teamOfflineAfter süredir haber alınmadıysa true döner. Hiç yoklamamış grup kopuk sayılmaz.
func (a *Access) TeamOffline(teamID uuid.UUID) bool {
	a.presence.mu.Lock()
	defer a.presence.mu.Unlock()
	s := a.presence.teams[teamID]
	return s != nil && a.clock.Now().Sub(s.last) >= teamOfflineAfter
}

func (a *Access) forgetTeam(teamID uuid.UUID) {
	a.presence.mu.Lock()
	delete(a.presence.teams, teamID)
	a.presence.mu.Unlock()
}

// SweepPresence yeni kopan grupları host ve display'e duyurur; açık girişte lobide lobbyRemoveAfter süredir
// kopuk olan grubu çıkarır.
func (a *Access) SweepPresence(ctx context.Context) {
	now := a.clock.Now()
	changed := map[uuid.UUID]bool{}
	gone := map[uuid.UUID]uuid.UUID{}
	a.presence.mu.Lock()
	for id, s := range a.presence.teams {
		idle := now.Sub(s.last)
		switch {
		case idle >= presenceForget:
			delete(a.presence.teams, id)
		case idle >= teamOfflineAfter:
			if !s.offline {
				s.offline = true
				changed[s.game] = true
			}
			if idle >= lobbyRemoveAfter && !s.checked {
				gone[id] = s.game
			}
		}
	}
	a.presence.mu.Unlock()
	a.sweepRejoins(now, changed)
	for g := range changed {
		a.revoker.PresenceChanged(g)
	}
	for team, game := range gone {
		if err := a.removeIdleLobbyTeam(ctx, game, team); err != nil && ctx.Err() == nil {
			slog.WarnContext(ctx, "idle lobby team removal failed", "team_id", team, "err", err)
			continue
		}
		a.presence.mu.Lock()
		if s := a.presence.teams[team]; s != nil {
			s.checked = true
		}
		a.presence.mu.Unlock()
	}
}

func (a *Access) removeIdleLobbyTeam(ctx context.Context, gameID, teamID uuid.UUID) error {
	removed := false
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		removed = false
		g, err := r.LockGame(gameID)
		if err != nil {
			return mapRepoErr(err)
		}
		s, err := r.FindOpenSession(gameID)
		if errors.Is(err, repository.ErrNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		if g.JoinMode != models.JoinOpen || s.Status != models.StatusLobby || !a.TeamOffline(teamID) {
			return nil
		}
		removed, err = deleteTeamIfNoHistory(r, teamID)
		return err
	})
	if err != nil || !removed {
		return err
	}
	a.forgetTeam(teamID)
	a.revoker.RevokeTeam(teamID)
	a.revoker.ContentChanged(gameID)
	return nil
}
