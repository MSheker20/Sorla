package services

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya kimlik katmanının servis tarafıdır: host oturumları, telefon eşleştirme ve display
// biletleri, display oturumları, hazır grup koduyla katılım ve cihazlar (PC §3.15–§3.17, §9.3, §9.4).
// Belirteç ve biletler opaktır: 32 bayt crypto/rand, istemciye önekli base64url; veritabanında
// önekli dizgenin SHA-256 hex özeti. Ham değer yalnızca üretim yanıtında bir kez döner.

// Belirteç ve bilet önekleri (PC §8.1, §9.3).
const (
	PrefixHost    = "shk_"
	PrefixPlayer  = "spk_"
	PrefixDisplay = "sdk_"
	PrefixTicket  = "stk_"
)

// Kimlik katmanı hataları (PC §8.1, §8.8, §8.10).
var (
	ErrUnauthorized    = newErr("unauthorized")
	ErrInvalidCode     = newErr("invalid_code")
	ErrTeamDeviceLimit = newErr("team_device_limit")
)

const (
	hostSessionTTL     = 12 * time.Hour
	hostSessionMaxAge  = 48 * time.Hour
	hostSessionSlideAt = time.Hour
	touchInterval      = time.Minute
	maxHostSessions    = 3
	maxDisplaySessions = 5
	maxTeamDevices     = 5
	// finishedGrace: oyun bittikten sonra host/display/player belirteçleri bu süre daha geçerlidir.
	finishedGrace       = 24 * time.Hour
	displayTicketTTL    = 5 * time.Minute
	pairTicketTTL       = 2 * time.Minute
	joinCodeLen         = 8
	joinCodeAlphabet    = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
	maxLabelRunes       = 60
	maxDeviceLabelRunes = 40
	joinCodeInsertTries = 5
)

// Revoker commit sonrası gerçek zamanlı katmana iptal ve değişiklik bildirir (*realtime.Notifier karşılar).
type Revoker interface {
	RevokeHostSession(id uuid.UUID)
	RevokeDevice(id uuid.UUID)
	RevokeDisplaySession(id uuid.UUID)
	RevokeTeam(teamID uuid.UUID)
	ContentChanged(gameID uuid.UUID)
	// PresenceChanged yalnız host ve display'i tazeler (grup katıldı/koptu/döndü).
	PresenceChanged(gameID uuid.UUID)
}

type nopRevoker struct{}

func (nopRevoker) RevokeHostSession(uuid.UUID)    {}
func (nopRevoker) RevokeDevice(uuid.UUID)         {}
func (nopRevoker) RevokeDisplaySession(uuid.UUID) {}
func (nopRevoker) RevokeTeam(uuid.UUID)           {}
func (nopRevoker) ContentChanged(uuid.UUID)       {}
func (nopRevoker) PresenceChanged(uuid.UUID)      {}

// Access kimlik, katılım ve cihaz servisidir.
type Access struct {
	store    *repository.Store
	clock    Clock
	revoker  Revoker
	presence teamPresence
	rejoins  rejoinBook
}

// NewAccess Access üretir; clock nil ise gerçek saat kullanılır.
func NewAccess(store *repository.Store, clock Clock) *Access {
	if clock == nil {
		clock = RealClock{}
	}
	return &Access{store: store, clock: clock, revoker: nopRevoker{},
		presence: teamPresence{teams: map[uuid.UUID]*teamSeen{}}, rejoins: rejoinBook{byHash: map[string]*rejoin{}}}
}

// WithRevoker iptal bildirimlerini r'ye bağlar ve a'yı döner.
func (a *Access) WithRevoker(r Revoker) *Access {
	if r != nil {
		a.revoker = r
	}
	return a
}

// TokenKind belirtecin önekinden türünü döner ("host", "player", "display"); bilinmiyorsa boş.
func TokenKind(token string) string {
	switch {
	case strings.HasPrefix(token, PrefixHost):
		return "host"
	case strings.HasPrefix(token, PrefixPlayer):
		return "player"
	case strings.HasPrefix(token, PrefixDisplay):
		return "display"
	}
	return ""
}

func newToken(prefix string) (token, hash string, err error) {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", "", fmt.Errorf("random token: %w", err)
	}
	token = prefix + base64.RawURLEncoding.EncodeToString(b[:])
	return token, hashToken(token), nil
}

func hashToken(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

func truncateRunes(s string, n int) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) > n {
		r = r[:n]
	}
	return string(r)
}

func optional(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// gameExpired oyun bittikten finishedGrace sonra belirteçler geçersizdir (PC §3.15–§3.17).
func gameExpired(g *models.Game, now time.Time) bool {
	return g.Status == models.GameFinished && g.FinishedAt != nil && now.After(g.FinishedAt.Add(finishedGrace))
}

// Client istek yapan cihazın denetim bilgisidir.
type Client struct {
	IP        string
	UserAgent string
}

// ---- host oturumları

// HostSessionResult yeni host oturumu; ham belirteç yalnızca burada döner.
type HostSessionResult struct {
	Token     string
	SessionID uuid.UUID
	GameID    uuid.UUID
	ExpiresAt time.Time
}

// openHostSessionTx oyun satırı kilitliyken host oturumu açar. Oyun başına en çok 3 geçerli oturum
// vardır; dördüncüsünde last_seen_at'i en eski olan iptal edilir (PC §3.15). İptal edilenler
// evicted'a eklenir (commit sonrası `revoked`). parent telefonu eşleştiren oturumdur (admin açarsa nil):
// eşleştirme 48 saatlik mutlak süreyi yeniden başlatmaz.
func openHostSessionTx(r *repository.Repo, gameID uuid.UUID, parent *models.HostSession, label string, cl Client, now time.Time, evicted *[]uuid.UUID) (*HostSessionResult, error) {
	active, err := r.ListActiveHostSessions(gameID, now)
	if err != nil {
		return nil, err
	}
	for len(active) >= maxHostSessions {
		if err := r.RevokeHostSession(active[0].ID, now); err != nil {
			return nil, err
		}
		*evicted = append(*evicted, active[0].ID)
		active = active[1:]
	}
	token, hash, err := newToken(PrefixHost)
	if err != nil {
		return nil, err
	}
	origin, started, expires := models.OriginAdmin, now, now.Add(hostSessionTTL)
	var pairedBy *uuid.UUID
	if parent != nil {
		origin, started, pairedBy = models.OriginPairing, parent.StartedAt, &parent.ID
		if limit := started.Add(hostSessionMaxAge); expires.After(limit) {
			expires = limit
		}
	}
	h := &models.HostSession{GameID: gameID, PairedBy: pairedBy, StartedAt: started, TokenHash: hash, Label: optional(truncateRunes(label, maxLabelRunes)),
		Origin: origin, ExpiresAt: expires, LastSeenAt: now, IP: optional(truncateRunes(cl.IP, 64)),
		UserAgent: optional(truncateRunes(cl.UserAgent, 200)), CreatedAt: now}
	if err := r.CreateHostSession(h); err != nil {
		return nil, fmt.Errorf("create host session: %w", err)
	}
	return &HostSessionResult{Token: token, SessionID: h.ID, GameID: gameID, ExpiresAt: h.ExpiresAt}, nil
}

func (a *Access) revokeHosts(ids []uuid.UUID) {
	for _, id := range ids {
		a.revoker.RevokeHostSession(id)
	}
}

// CreateHostSession admin JWT'siyle oyuna host oturumu açar (POST /games/:id/host-sessions; PC §4.9).
func (a *Access) CreateHostSession(ctx context.Context, gameID uuid.UUID, label string, cl Client) (*HostSessionResult, error) {
	var res *HostSessionResult
	var evicted []uuid.UUID
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		res, evicted = nil, nil
		g, err := r.LockGame(gameID)
		if err != nil {
			return mapRepoErr(err)
		}
		if g.Status != models.GameOpen {
			return ErrGameFinished
		}
		res, err = openHostSessionTx(r, g.ID, nil, label, cl, a.clock.Now(), &evicted)
		return err
	})
	if err != nil {
		return nil, err
	}
	a.revokeHosts(evicted)
	a.revoker.ContentChanged(gameID)
	return res, nil
}

// HostPrincipal doğrulanmış host oturumudur.
type HostPrincipal struct {
	SessionID uuid.UUID
	GameID    uuid.UUID
	Label     string
}

// AuthenticateHost host belirtecini doğrular; süresi 1 saatin altına inen oturumu kaydırır (mutlak
// üst sınır zincirin başı + 48 saat). Oyun bittikten 24 saat sonra belirteç geçersizdir.
func (a *Access) AuthenticateHost(ctx context.Context, token string) (*HostPrincipal, error) {
	if !strings.HasPrefix(token, PrefixHost) {
		return nil, ErrUnauthorized
	}
	r := a.store.Repo(ctx)
	h, err := r.FindHostSessionByHash(hashToken(token))
	if errors.Is(err, repository.ErrNotFound) {
		return nil, ErrUnauthorized
	}
	if err != nil {
		return nil, err
	}
	now := a.clock.Now()
	if h.RevokedAt != nil || !now.Before(h.ExpiresAt) {
		return nil, ErrUnauthorized
	}
	g, err := r.FindGame(h.GameID)
	if err != nil {
		return nil, mapUnauthorized(err)
	}
	if gameExpired(g, now) {
		return nil, ErrUnauthorized
	}
	if now.Sub(h.LastSeenAt) >= touchInterval {
		exp := h.ExpiresAt
		if exp.Sub(now) < hostSessionSlideAt {
			exp = now.Add(hostSessionTTL)
			if limit := h.StartedAt.Add(hostSessionMaxAge); exp.After(limit) {
				exp = limit
			}
		}
		if err := r.TouchHostSession(h.ID, now, exp); err != nil {
			return nil, fmt.Errorf("touch host session: %w", err)
		}
	}
	p := &HostPrincipal{SessionID: h.ID, GameID: h.GameID}
	if h.Label != nil {
		p.Label = *h.Label
	}
	return p, nil
}

func mapUnauthorized(err error) error {
	if errors.Is(err, repository.ErrNotFound) {
		return ErrUnauthorized
	}
	return err
}

// HostSessionInfo host oturumu listesi satırıdır (token ve ağ bilgisi dönmez).
type HostSessionInfo struct {
	ID         uuid.UUID
	Label      *string
	Origin     string
	CreatedAt  time.Time
	LastSeenAt time.Time
	ExpiresAt  time.Time
}

// ListHostSessions oyunun geçerli host oturumlarını döner. Oyun yoksa ErrNotFound.
func (a *Access) ListHostSessions(ctx context.Context, gameID uuid.UUID) ([]HostSessionInfo, error) {
	r := a.store.Repo(ctx)
	if _, err := r.FindGame(gameID); err != nil {
		return nil, mapRepoErr(err)
	}
	hs, err := r.ListActiveHostSessions(gameID, a.clock.Now())
	if err != nil {
		return nil, err
	}
	out := make([]HostSessionInfo, 0, len(hs))
	for _, h := range hs {
		out = append(out, HostSessionInfo{ID: h.ID, Label: h.Label, Origin: h.Origin, CreatedAt: h.CreatedAt,
			LastSeenAt: h.LastSeenAt, ExpiresAt: h.ExpiresAt})
	}
	return out, nil
}

// RevokeGameHostSession oyunun host oturumunu ve onun eşleştirdiği telefonları iptal eder; yoksa (ya da başka
// oyunda/zaten iptal) ErrNotFound. by isteği yapan host oturumudur (admin için uuid.Nil): kendisini eşleştiren
// bilgisayarı çıkaran telefon düşmez. Oyun kilidi, süren eşleştirmeyi bekletir.
func (a *Access) RevokeGameHostSession(ctx context.Context, gameID, id, by uuid.UUID) error {
	var ids []uuid.UUID
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		if _, err := r.LockGame(gameID); err != nil {
			return mapRepoErr(err)
		}
		now := a.clock.Now()
		n, err := r.RevokeGameHostSessionByID(id, gameID, now)
		if err != nil {
			return err
		}
		if n == 0 {
			return ErrNotFound
		}
		ids, err = r.RevokePairedHostSessions(id, by, now)
		return err
	})
	if err != nil {
		return err
	}
	a.revokeHosts(append(ids, id))
	a.revoker.ContentChanged(gameID)
	return nil
}

// ---- biletler (PC §3.17, §9.3)

// TicketResult yeni bilet; ham bilet yalnızca burada döner.
type TicketResult struct {
	Ticket    string
	ExpiresAt time.Time
}

// CreateTicket host oturumundan display (5 dk) ya da host_pair (2 dk) bileti üretir. Oyun bitmişse
// 409 game_finished (display bileti bitişten sonra finishedGrace boyunca verilir). Host oturumu başına aynı türden en çok 3 kullanılmamış bilet kalır.
func (a *Access) CreateTicket(ctx context.Context, p *HostPrincipal, kind, label string) (*TicketResult, error) {
	ttl := pairTicketTTL
	switch kind {
	case models.TicketDisplay:
		ttl = displayTicketTTL
	case models.TicketHostPair:
		label = ""
	default:
		return nil, ErrValidation
	}
	var res *TicketResult
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		g, err := r.FindGame(p.GameID)
		if err != nil {
			return mapRepoErr(err)
		}
		now := a.clock.Now()
		if !ticketUsable(g, kind, now) {
			return ErrGameFinished
		}
		ticket, hash, err := newToken(PrefixTicket)
		if err != nil {
			return err
		}
		t := &models.AccessTicket{Kind: kind, GameID: g.ID, TicketHash: hash, CreatedByHostSession: p.SessionID,
			Label: optional(truncateRunes(label, maxLabelRunes)), ExpiresAt: now.Add(ttl), CreatedAt: now}
		if err := r.CreateTicket(t, now); err != nil {
			return err
		}
		res = &TicketResult{Ticket: ticket, ExpiresAt: t.ExpiresAt}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return res, nil
}

// consumeTicket bileti tek kullanımlık tüketir; geçersizliğin tüm nedenleri ErrInvalidTicket'tir.
func consumeTicket(r *repository.Repo, ticket, kind string, now time.Time) (*models.AccessTicket, error) {
	if !strings.HasPrefix(ticket, PrefixTicket) || len(ticket) > 64 {
		return nil, ErrInvalidTicket
	}
	t, err := r.ConsumeTicket(hashToken(ticket), kind, now)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, ErrInvalidTicket
	}
	return t, err
}

// ticketUsable biletin oyunda geçerli olduğu zamandır: telefon yalnız açık oyuna eşleşir, projeksiyon
// biten oyunun sonucunu da açabilir.
func ticketUsable(g *models.Game, kind string, now time.Time) bool {
	return g.Status == models.GameOpen || (kind == models.TicketDisplay && g.Status == models.GameFinished && !gameExpired(g, now))
}

// lockTicketGame biletin oyununu kilitler ve bileti yeniden denetler: kilit beklenirken oyun bitmiş ya da
// bileti üreten oturum iptal edilmiş olabilir.
func lockTicketGame(r *repository.Repo, t *models.AccessTicket, now time.Time) error {
	g, err := r.LockGame(t.GameID)
	if err != nil {
		return mapRepoErr(err)
	}
	h, err := r.FindHostSession(t.CreatedByHostSession)
	if err != nil {
		return mapRepoErr(err)
	}
	if !ticketUsable(g, t.Kind, now) || h.RevokedAt != nil {
		return ErrInvalidTicket
	}
	return nil
}

// PairHost telefon eşleştirme biletini host oturumuna çevirir (POST /host/pair; origin pairing).
func (a *Access) PairHost(ctx context.Context, ticket, label string, cl Client) (*HostSessionResult, error) {
	var res *HostSessionResult
	var evicted []uuid.UUID
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		res, evicted = nil, nil
		now := a.clock.Now()
		t, err := consumeTicket(r, ticket, models.TicketHostPair, now)
		if err != nil {
			return err
		}
		if err := lockTicketGame(r, t, now); err != nil {
			return err
		}
		parent, err := r.FindHostSession(t.CreatedByHostSession)
		if err != nil {
			return mapRepoErr(err)
		}
		res, err = openHostSessionTx(r, t.GameID, parent, label, cl, now, &evicted)
		return err
	})
	if err != nil {
		return nil, err
	}
	a.revokeHosts(evicted)
	a.revoker.ContentChanged(res.GameID)
	return res, nil
}

// DisplayClaimResult yeni display oturumu; ham belirteç yalnızca burada döner.
type DisplayClaimResult struct {
	Token     string
	SessionID uuid.UUID
	GameID    uuid.UUID
}

// ClaimDisplay display biletini display oturumuna çevirir (POST /display/claim). Oyun başına en çok
// 5 geçerli display oturumu; altıncısında en eski görülen iptal edilir.
func (a *Access) ClaimDisplay(ctx context.Context, ticket string) (*DisplayClaimResult, error) {
	var res *DisplayClaimResult
	var evicted []uuid.UUID
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		res, evicted = nil, nil
		now := a.clock.Now()
		t, err := consumeTicket(r, ticket, models.TicketDisplay, now)
		if err != nil {
			return err
		}
		if err := lockTicketGame(r, t, now); err != nil {
			return err
		}
		active, err := r.ListActiveDisplaySessions(t.GameID)
		if err != nil {
			return err
		}
		for len(active) >= maxDisplaySessions {
			if _, err := r.RevokeDisplaySession(active[0].ID, t.GameID, now); err != nil {
				return err
			}
			evicted = append(evicted, active[0].ID)
			active = active[1:]
		}
		token, hash, err := newToken(PrefixDisplay)
		if err != nil {
			return err
		}
		by := t.CreatedByHostSession
		d := &models.DisplaySession{GameID: t.GameID, TokenHash: hash, Label: t.Label, CreatedByHostSession: &by,
			LastSeenAt: &now, CreatedAt: now}
		if err := r.CreateDisplaySession(d); err != nil {
			return fmt.Errorf("create display session: %w", err)
		}
		res = &DisplayClaimResult{Token: token, SessionID: d.ID, GameID: t.GameID}
		return nil
	})
	if err != nil {
		return nil, err
	}
	for _, id := range evicted {
		a.revoker.RevokeDisplaySession(id)
	}
	a.revoker.ContentChanged(res.GameID)
	return res, nil
}

// DisplayPrincipal doğrulanmış display oturumudur.
type DisplayPrincipal struct {
	SessionID uuid.UUID
	GameID    uuid.UUID
}

// AuthenticateDisplay display belirtecini doğrular; oyun bittikten 24 saat sonra geçersizdir.
func (a *Access) AuthenticateDisplay(ctx context.Context, token string) (*DisplayPrincipal, error) {
	if !strings.HasPrefix(token, PrefixDisplay) {
		return nil, ErrUnauthorized
	}
	r := a.store.Repo(ctx)
	d, err := r.FindDisplaySessionByHash(hashToken(token))
	if err != nil {
		return nil, mapUnauthorized(err)
	}
	if d.RevokedAt != nil {
		return nil, ErrUnauthorized
	}
	g, err := r.FindGame(d.GameID)
	if err != nil {
		return nil, mapUnauthorized(err)
	}
	now := a.clock.Now()
	if gameExpired(g, now) {
		return nil, ErrUnauthorized
	}
	if d.LastSeenAt == nil || now.Sub(*d.LastSeenAt) >= touchInterval {
		if err := r.TouchDisplaySession(d.ID, now); err != nil {
			return nil, fmt.Errorf("touch display session: %w", err)
		}
	}
	return &DisplayPrincipal{SessionID: d.ID, GameID: d.GameID}, nil
}

// DisplaySessionInfo display oturumu listesi satırıdır.
type DisplaySessionInfo struct {
	ID         uuid.UUID
	Label      *string
	CreatedAt  time.Time
	LastSeenAt *time.Time
}

// ListDisplaySessions oyunun geçerli display oturumlarını döner.
func (a *Access) ListDisplaySessions(ctx context.Context, gameID uuid.UUID) ([]DisplaySessionInfo, error) {
	ds, err := a.store.Repo(ctx).ListActiveDisplaySessions(gameID)
	if err != nil {
		return nil, err
	}
	out := make([]DisplaySessionInfo, 0, len(ds))
	for _, d := range ds {
		out = append(out, DisplaySessionInfo{ID: d.ID, Label: d.Label, CreatedAt: d.CreatedAt, LastSeenAt: d.LastSeenAt})
	}
	return out, nil
}

// RevokeDisplaySession oyunun display oturumunu iptal eder; yoksa ErrNotFound.
func (a *Access) RevokeDisplaySession(ctx context.Context, gameID, id uuid.UUID) error {
	n, err := a.store.Repo(ctx).RevokeDisplaySession(id, gameID, a.clock.Now())
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	a.revoker.RevokeDisplaySession(id)
	a.revoker.ContentChanged(gameID)
	return nil
}

// RevokeHostSession host oturumunu kapatır (DELETE /host/sessions/current).
func (a *Access) RevokeHostSession(ctx context.Context, p *HostPrincipal) error {
	if err := a.store.Repo(ctx).RevokeHostSession(p.SessionID, a.clock.Now()); err != nil {
		return err
	}
	a.revoker.RevokeHostSession(p.SessionID)
	a.revoker.ContentChanged(p.GameID)
	return nil
}

// ---- grup kodu ve hazır grup katılımı

// NormalizeJoinCode PC §9.4: tire/boşluk atılır, büyük harfe çevrilir, O→0, I→1, L→1; sonuç
// 8 karakter ve Crockford alfabesinde değilse false.
func NormalizeJoinCode(in string) (string, bool) {
	var b strings.Builder
	for _, c := range strings.ToUpper(in) {
		switch c {
		case '-', ' ', '\t':
			continue
		case 'O':
			c = '0'
		case 'I', 'L':
			c = '1'
		}
		b.WriteRune(c)
	}
	code := b.String()
	if len(code) != joinCodeLen {
		return "", false
	}
	for _, c := range code {
		if !strings.ContainsRune(joinCodeAlphabet, c) {
			return "", false
		}
	}
	return code, true
}

// GenerateJoinCode crypto/rand ile 8 karakterlik kod üretir; 32 harfli alfabe ve bayt & 31
// maskesi eşit dağılım verir (modulo yanlılığı yok).
func GenerateJoinCode() (string, error) {
	var b [joinCodeLen]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", fmt.Errorf("random join code: %w", err)
	}
	out := make([]byte, joinCodeLen)
	for i, v := range b {
		out[i] = joinCodeAlphabet[v&31]
	}
	return string(out), nil
}

// JoinResult katılım sonucu; ham belirteç yalnızca burada döner.
type JoinResult struct {
	Token         string
	DeviceID      uuid.UUID
	Team          models.GameTeam
	GameID        uuid.UUID
	GameTitle     models.LocalizedText
	DefaultLocale string
}

// Join hazır grup koduyla katılır (PC §8.10): kod → hazır grup → yarışmanın açık hazır grup oyunu, o yoksa canlı demosu
// (yoksa 409 no_open_game) → grubun oyundaki kopyası (yoksa 409 team_not_in_game) → cihaz (grup başına
// en çok 5). Biçimsiz, bilinmeyen ve döndürülmüş kodlar aynı ErrInvalidCode yanıtını verir.
func (a *Access) Join(ctx context.Context, code, label string) (*JoinResult, error) {
	norm, ok := NormalizeJoinCode(code)
	if !ok {
		return nil, ErrInvalidCode
	}
	var res *JoinResult
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		res = nil
		qt, err := r.FindCompetitionTeamByJoinCode(norm)
		if errors.Is(err, repository.ErrNotFound) {
			return ErrInvalidCode
		}
		if err != nil {
			return err
		}
		// Kod döndürmeyle yarışmamak için hazır grup satırı kilitlenir ve kod yeniden karşılaştırılır.
		if qt, err = r.LockCompetitionTeam(qt.ID); err != nil {
			return mapRepoErr(err)
		}
		if qt.JoinCode != norm {
			return ErrInvalidCode
		}
		games, err := r.ListJoinableGames(qt.CompetitionID)
		if err != nil {
			return err
		}
		if len(games) == 0 || games[0].JoinMode != models.JoinTeams {
			return ErrNoOpenGame
		}
		g := games[0]
		gt, err := r.FindGameTeamBySource(g.ID, qt.ID)
		if errors.Is(err, repository.ErrNotFound) {
			return ErrTeamNotInGame
		}
		if err != nil {
			return err
		}
		if _, err := r.LockTeam(gt.ID); err != nil {
			return mapRepoErr(err)
		}
		devices, err := r.ListActiveDevices(gt.ID)
		if err != nil {
			return err
		}
		if len(devices) >= maxTeamDevices {
			return ErrTeamDeviceLimit
		}
		d, token, err := a.createDevice(r, gt, label)
		if err != nil {
			return err
		}
		res = &JoinResult{Token: token, DeviceID: d.ID, Team: *gt, GameID: g.ID, GameTitle: g.Title, DefaultLocale: g.DefaultLocale}
		return nil
	})
	if err != nil {
		return nil, err
	}
	a.revoker.ContentChanged(res.GameID)
	return res, nil
}

func (a *Access) createDevice(r *repository.Repo, t *models.GameTeam, label string) (*models.PlayerDevice, string, error) {
	token, hash, err := newToken(PrefixPlayer)
	if err != nil {
		return nil, "", err
	}
	now := a.clock.Now()
	d := &models.PlayerDevice{TeamID: t.ID, GameID: t.GameID, TokenHash: hash,
		Label: optional(truncateRunes(label, maxDeviceLabelRunes)), LastSeenAt: now, CreatedAt: now}
	if err := r.CreateDevice(d); err != nil {
		return nil, "", fmt.Errorf("create device: %w", err)
	}
	return d, token, nil
}

// PlayerPrincipal doğrulanmış player cihazıdır; grup kimlikten türetilir (gövdeden değil).
type PlayerPrincipal struct {
	DeviceID uuid.UUID
	TeamID   uuid.UUID
	GameID   uuid.UUID
}

// AuthenticatePlayer player belirtecini doğrular; iptal edilmiş cihaz ve oyun bittikten 24 saat
// sonra belirteç geçersizdir.
func (a *Access) AuthenticatePlayer(ctx context.Context, token string) (*PlayerPrincipal, error) {
	if !strings.HasPrefix(token, PrefixPlayer) {
		return nil, ErrUnauthorized
	}
	r := a.store.Repo(ctx)
	d, err := r.FindDeviceByHash(hashToken(token))
	if err != nil {
		return nil, mapUnauthorized(err)
	}
	if d.RevokedAt != nil {
		return nil, ErrUnauthorized
	}
	g, err := r.FindGame(d.GameID)
	if err != nil {
		return nil, mapUnauthorized(err)
	}
	now := a.clock.Now()
	if gameExpired(g, now) {
		return nil, ErrUnauthorized
	}
	if now.Sub(d.LastSeenAt) >= touchInterval {
		if err := r.TouchDevice(d.ID, now); err != nil {
			return nil, fmt.Errorf("touch device: %w", err)
		}
	}
	return &PlayerPrincipal{DeviceID: d.ID, TeamID: d.TeamID, GameID: d.GameID}, nil
}

// RevokePlayerDevice player cihazını kendi isteğiyle iptal eder (DELETE /play/session). Açık girişte grup da
// çıkar: cevap/puan geçmişi yoksa silinir ve ad serbest kalır, varsa süren etaptan çekilir (PC §8.10, E47).
// Biten oyunun sıralaması değişmez.
func (a *Access) RevokePlayerDevice(ctx context.Context, p *PlayerPrincipal) error {
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		g, err := r.LockGame(p.GameID)
		if err != nil {
			return mapRepoErr(err)
		}
		now := a.clock.Now()
		if _, err := r.RevokeDevice(p.DeviceID, p.TeamID, now); err != nil {
			return err
		}
		if g.JoinMode != models.JoinOpen {
			return nil
		}
		if g.Status != models.GameOpen {
			_, err = deleteTeamIfNoHistory(r, p.TeamID)
			return err
		}
		_, err = removeGameTeam(r, p.GameID, p.TeamID, "", nil, now)
		return err
	})
	if err != nil {
		return err
	}
	a.revoker.RevokeDevice(p.DeviceID)
	a.revoker.ContentChanged(p.GameID)
	return nil
}

// deleteTeamIfNoHistory grubun cevap/puan olayı yoksa grubu (etap kayıtları ve cihazlarıyla) siler.
// Çağıran oyun satırını kilitlemiştir; etap satırları oyun → etap sırasıyla kilitlenir.
func deleteTeamIfNoHistory(r *repository.Repo, teamID uuid.UUID) (bool, error) {
	n, err := r.TeamHistoryCount(teamID)
	if err != nil {
		return false, fmt.Errorf("team history: %w", err)
	}
	if n > 0 {
		return false, nil
	}
	rows, err := r.ListTeamStageTeams(teamID)
	if err != nil {
		return false, err
	}
	stageIDs := make([]uuid.UUID, len(rows))
	for i, row := range rows {
		stageIDs[i] = row.StageID
	}
	if err := r.LockStages(stageIDs); err != nil {
		return false, err
	}
	if err := r.DeleteGameTeam(teamID); err != nil {
		return false, fmt.Errorf("delete game team: %w", err)
	}
	for _, sid := range stageIDs {
		if err := compactStageTeams(r, sid); err != nil {
			return false, err
		}
	}
	return true, nil
}

// DeviceInfo cihaz listesi satırı (token özeti dönmez).
type DeviceInfo struct {
	ID         uuid.UUID
	Label      *string
	LastSeenAt time.Time
}

// teamInGame grubun oyuna ait olduğunu doğrular (host kapsam kontrolü; başka oyunun grubu 404).
func teamInGame(r *repository.Repo, gameID, teamID uuid.UUID) (*models.GameTeam, error) {
	t, err := r.FindTeam(teamID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if t.GameID != gameID {
		return nil, ErrNotFound
	}
	return t, nil
}

// ListDevices grubun geçerli cihazlarını döner; grup başka oyundaysa ErrNotFound.
func (a *Access) ListDevices(ctx context.Context, gameID, teamID uuid.UUID) ([]DeviceInfo, error) {
	r := a.store.Repo(ctx)
	if _, err := teamInGame(r, gameID, teamID); err != nil {
		return nil, err
	}
	ds, err := r.ListActiveDevices(teamID)
	if err != nil {
		return nil, err
	}
	out := make([]DeviceInfo, 0, len(ds))
	for _, d := range ds {
		out = append(out, DeviceInfo{ID: d.ID, Label: d.Label, LastSeenAt: d.LastSeenAt})
	}
	return out, nil
}

// RevokeDevice cihazı iptal eder (host); bulunamazsa ErrNotFound.
func (a *Access) RevokeDevice(ctx context.Context, gameID, teamID, deviceID uuid.UUID) error {
	r := a.store.Repo(ctx)
	if _, err := teamInGame(r, gameID, teamID); err != nil {
		return err
	}
	n, err := r.RevokeDevice(deviceID, teamID, a.clock.Now())
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	a.revoker.RevokeDevice(deviceID)
	a.revoker.ContentChanged(gameID)
	return nil
}

// RotateCode hazır grubun katılım kodunu yeniler; açık oyundaki kopyasının tüm cihazları iptal
// edilir (PC §3.6, §8.4, E25).
func (a *Access) RotateCode(ctx context.Context, competitionTeamID uuid.UUID) (string, error) {
	for try := 0; try < joinCodeInsertTries; try++ {
		code, err := GenerateJoinCode()
		if err != nil {
			return "", err
		}
		var copies []models.GameTeam
		err = a.store.InTx(ctx, func(r *repository.Repo) error {
			copies = nil
			qt, err := r.FindCompetitionTeam(competitionTeamID)
			if err != nil {
				return mapRepoErr(err)
			}
			if _, err := r.LockCompetition(qt.CompetitionID); err != nil { // kilit sırası: yarışma → hazır grup
				return mapRepoErr(err)
			}
			if _, err := r.LockCompetitionTeam(competitionTeamID); err != nil {
				return mapRepoErr(err)
			}
			now := a.clock.Now()
			if err := r.UpdateCompetitionTeam(competitionTeamID, map[string]any{"join_code": code, "join_code_rotated_at": now, "updated_at": now}); err != nil {
				return err
			}
			games, err := r.ListJoinableGames(qt.CompetitionID)
			if err != nil {
				return err
			}
			for _, g := range games {
				gt, err := r.FindGameTeamBySource(g.ID, competitionTeamID)
				if errors.Is(err, repository.ErrNotFound) {
					continue
				}
				if err != nil {
					return err
				}
				if err := r.RevokeTeamDevices(gt.ID, now); err != nil {
					return err
				}
				copies = append(copies, *gt)
			}
			return nil
		})
		if repository.IsUniqueViolation(err, models.ConstraintCompetitionTeamJoinCode) {
			continue
		}
		if err != nil {
			return "", err
		}
		for _, gt := range copies {
			a.revoker.RevokeTeam(gt.ID)
			a.revoker.ContentChanged(gt.GameID)
		}
		return code, nil
	}
	return "", errors.New("rotate join code: no unique code found")
}
