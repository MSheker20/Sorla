package services

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Başka telefondan aynı gruba dönüş (açık giriş; PC §3.16a): telefon PIN ve grup adıyla ister, host onaylar,
// telefon belirtecini alır ve grubun eski telefonu düşer. İstekler kısa ömürlüdür ve yalnız bellekte durur.

const rejoinTTL = 2 * time.Minute

// PrefixRejoin bekleyen dönüş isteğinin belirteç öneki.
const PrefixRejoin = "srk_"

var (
	// ErrRejoinUnavailable bu adla dönülebilecek etkin bir grup yok (ad yanlış, grup çıkmış ya da çıkarılmış).
	ErrRejoinUnavailable = newErr("rejoin_unavailable")
	// ErrRejoinPending grup için onay bekleyen başka bir istek var.
	ErrRejoinPending = newErr("rejoin_pending")
	// ErrRejoinDenied host reddetti ya da süre doldu.
	ErrRejoinDenied = newErr("rejoin_denied")
)

type rejoin struct {
	id, game, team uuid.UUID
	expires        time.Time
	approved       bool
}

type rejoinBook struct {
	mu     sync.Mutex
	byHash map[string]*rejoin
}

// RejoinInfo host'un gördüğü bekleyen istektir.
type RejoinInfo struct{ ID, TeamID uuid.UUID }

// RequestRejoin açık giriş oyunundaki etkin bir gruba başka telefondan dönmeyi ister. Katılım kapalıyken de
// çalışır: yeni grup açılmaz. Dönen belirteç yalnız ClaimRejoin'de geçer.
func (a *Access) RequestRejoin(ctx context.Context, pin, teamName string) (string, error) {
	p, ok := NormalizePIN(pin)
	if !ok {
		return "", ErrInvalidPIN
	}
	_, key, err := CleanTeamName(teamName)
	if err != nil {
		return "", err
	}
	r := a.store.Repo(ctx)
	g, err := r.FindOpenGameByPIN(p)
	if errors.Is(err, repository.ErrNotFound) {
		return "", ErrInvalidPIN
	}
	if err != nil {
		return "", err
	}
	t, err := r.FindGameTeamByNameKey(g.ID, key)
	if errors.Is(err, repository.ErrNotFound) {
		return "", ErrRejoinUnavailable
	}
	if err != nil {
		return "", err
	}
	if err := rejoinable(r, g.ID, t.ID); err != nil {
		return "", err
	}
	token, hash, err := newToken(PrefixRejoin)
	if err != nil {
		return "", err
	}
	now := a.clock.Now()
	a.rejoins.mu.Lock()
	for h, q := range a.rejoins.byHash {
		if !now.Before(q.expires) {
			delete(a.rejoins.byHash, h)
		} else if q.team == t.ID {
			a.rejoins.mu.Unlock()
			return "", ErrRejoinPending
		}
	}
	a.rejoins.byHash[hash] = &rejoin{id: uuid.New(), game: g.ID, team: t.ID, expires: now.Add(rejoinTTL)}
	a.rejoins.mu.Unlock()
	a.revoker.PresenceChanged(g.ID)
	return token, nil
}

// rejoinable grup açık oturumun etabında etkin değilse (çıkmış, çıkarılmış) ErrRejoinUnavailable döner.
func rejoinable(r *repository.Repo, gameID, teamID uuid.UUID) error {
	s, err := r.FindOpenSession(gameID)
	if errors.Is(err, repository.ErrNotFound) {
		return ErrRejoinUnavailable
	}
	if err != nil {
		return err
	}
	st, err := r.FindStageTeam(s.StageID, teamID)
	if errors.Is(err, repository.ErrNotFound) || (err == nil && st.Status != models.StageTeamActive) {
		return ErrRejoinUnavailable
	}
	return err
}

// PendingRejoins oyunun onay bekleyen isteklerini döner.
func (a *Access) PendingRejoins(gameID uuid.UUID) []RejoinInfo {
	now := a.clock.Now()
	a.rejoins.mu.Lock()
	defer a.rejoins.mu.Unlock()
	var out []RejoinInfo
	for _, q := range a.rejoins.byHash {
		if q.game == gameID && !q.approved && now.Before(q.expires) {
			out = append(out, RejoinInfo{ID: q.id, TeamID: q.team})
		}
	}
	return out
}

// DecideRejoin host'un kararıdır; istek yoksa, süresi dolduysa ya da başka oyundaysa ErrNotFound.
func (a *Access) DecideRejoin(gameID, id uuid.UUID, approve bool) error {
	now := a.clock.Now()
	found := false
	a.rejoins.mu.Lock()
	for h, q := range a.rejoins.byHash {
		if q.id != id || q.game != gameID || q.approved || !now.Before(q.expires) {
			continue
		}
		found = true
		if approve {
			q.approved, q.expires = true, now.Add(rejoinTTL)
		} else {
			delete(a.rejoins.byHash, h)
		}
	}
	a.rejoins.mu.Unlock()
	if !found {
		return ErrNotFound
	}
	a.revoker.PresenceChanged(gameID)
	return nil
}

// ClaimRejoin isteğin sonucunu sorar: bekliyorsa (nil, nil), onaylandıysa grubun yeni cihazı (eskileri iptal
// edilir), reddedildiyse ya da süresi dolduysa ErrRejoinDenied.
func (a *Access) ClaimRejoin(ctx context.Context, token string) (*JoinResult, error) {
	hash := hashToken(token)
	a.rejoins.mu.Lock()
	q := a.rejoins.byHash[hash]
	if q == nil || !a.clock.Now().Before(q.expires) {
		delete(a.rejoins.byHash, hash)
		a.rejoins.mu.Unlock()
		return nil, ErrRejoinDenied
	}
	if !q.approved {
		a.rejoins.mu.Unlock()
		return nil, nil
	}
	delete(a.rejoins.byHash, hash) // tek kullanım
	a.rejoins.mu.Unlock()

	var res *JoinResult
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		res = nil
		g, err := r.LockGame(q.game)
		if err != nil {
			return mapRepoErr(err)
		}
		if g.Status != models.GameOpen {
			return ErrGameFinished
		}
		if err := rejoinable(r, g.ID, q.team); err != nil {
			return err
		}
		t, err := r.LockTeam(q.team)
		if err != nil {
			return mapRepoErr(err)
		}
		if err := r.RevokeTeamDevices(t.ID, a.clock.Now()); err != nil {
			return err
		}
		d, tok, err := a.createDevice(r, t, "")
		if err != nil {
			return err
		}
		res = &JoinResult{Token: tok, DeviceID: d.ID, Team: *t, GameID: g.ID, GameTitle: g.Title, DefaultLocale: g.DefaultLocale}
		return nil
	})
	if err != nil {
		if !errors.Is(err, ErrRejoinUnavailable) && !errors.Is(err, ErrGameFinished) {
			// Geçici hata: onay yanmasın, telefon yeniden sorar.
			a.rejoins.mu.Lock()
			a.rejoins.byHash[hash] = q
			a.rejoins.mu.Unlock()
		}
		return nil, err
	}
	a.revoker.RevokeTeam(q.team)
	a.PlayerPing(&PlayerPrincipal{DeviceID: res.DeviceID, TeamID: q.team, GameID: q.game})
	a.revoker.ContentChanged(q.game)
	return res, nil
}

// sweepRejoins süresi dolan istekleri siler; host'taki satır da kalksın diye oyunlarını döner.
func (a *Access) sweepRejoins(now time.Time, changed map[uuid.UUID]bool) {
	a.rejoins.mu.Lock()
	defer a.rejoins.mu.Unlock()
	for h, q := range a.rejoins.byHash {
		if !now.Before(q.expires) {
			delete(a.rejoins.byHash, h)
			changed[q.game] = true
		}
	}
}
