package realtime

import (
	"context"
	"log/slog"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
)

const lookupTimeout = 2 * time.Second

// SessionFinder oturum satırını kilitsiz okur. realtime veritabanını bilmez (CODING_RULES §2);
// uygulamayı kompozisyon kökü (cmd/api) repository'den bağlar.
type SessionFinder interface {
	FindSession(ctx context.Context, id uuid.UUID) (*models.GameSession, error)
}

// SessionFinderFunc düz bir fonksiyonu SessionFinder'a uyarlar.
type SessionFinderFunc func(ctx context.Context, id uuid.UUID) (*models.GameSession, error)

// FindSession SessionFinder.
func (f SessionFinderFunc) FindSession(ctx context.Context, id uuid.UUID) (*models.GameSession, error) {
	return f(ctx, id)
}

// Notifier services.Notifier'ı uygular: oturum değişikliğini hub'a iletir. Mevcut arayüz yalnızca
// (sessionID, rev) taşıdığından yarışma kimliği ve version, oturum satırından kilitsiz okunur
// (tek PK okuması; bildirim transaction dışında çağrılır).
type Notifier struct {
	hub      *Hub
	sessions SessionFinder
}

// NewNotifier hub'a bağlı bir Notifier üretir.
func NewNotifier(hub *Hub, sessions SessionFinder) *Notifier {
	return &Notifier{hub: hub, sessions: sessions}
}

// SessionChanged services.Notifier: herkese `changed` yayınlar.
func (n *Notifier) SessionChanged(sessionID uuid.UUID, rev int64) {
	if s, v, ok := n.lookup(sessionID, rev); ok {
		n.hub.SessionChanged(s.GameID, sessionID, v, s.Version)
	}
}

// TeamAnswered services.Notifier: cevabı değişen grubun telefonlarına, host'a ve display'e `changed` yayınlar.
func (n *Notifier) TeamAnswered(sessionID, teamID uuid.UUID, rev int64) {
	if s, v, ok := n.lookup(sessionID, rev); ok {
		n.hub.TeamAnswered(s.GameID, sessionID, teamID, v, s.Version)
	}
}

// lookup oturum satırını ve bilinen en büyük rev'i döner.
func (n *Notifier) lookup(sessionID uuid.UUID, rev int64) (*models.GameSession, int64, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), lookupTimeout)
	defer cancel()
	s, err := n.sessions.FindSession(ctx, sessionID)
	if err != nil {
		// Bildirim gecikir; istemcinin 5 sn güvenlik ağı ve bir sonraki olay durumu tazeler.
		slog.Warn("sse notify lookup failed", "session_id", sessionID, "err", err)
		return nil, 0, false
	}
	return s, max(rev, s.Rev), true
}

// PresenceChanged grup kopunca/dönünce yalnız host ve display'e `changed` gönderir; telefonlar boşuna çekmez.
func (n *Notifier) PresenceChanged(gameID uuid.UUID) { n.hub.PublishStaff(gameID) }

// ContentChanged canlı içerik/tema değişikliğinde yarışma kanalına anında `changed` gönderir (PC §7.3).
func (n *Notifier) ContentChanged(gameID uuid.UUID) {
	n.hub.Publish(gameID, 0, true)
}

// RevokeHostSession host oturumunun akışlarına `revoked` gönderir (PC §7.3).
func (n *Notifier) RevokeHostSession(id uuid.UUID) { n.hub.Revoke(HostKey(id)) }

// RevokeDevice player cihazının akışlarına `revoked` gönderir.
func (n *Notifier) RevokeDevice(id uuid.UUID) { n.hub.Revoke(PlayerKey(id)) }

// RevokeDisplaySession display anahtarının akışlarına `revoked` gönderir.
func (n *Notifier) RevokeDisplaySession(id uuid.UUID) { n.hub.Revoke(DisplayKey(id)) }

// RevokeTeam grubun tüm cihaz akışlarına `revoked` gönderir (kod döndürme).
func (n *Notifier) RevokeTeam(teamID uuid.UUID) { n.hub.RevokeTeam(teamID) }

// KeyConnected host oturumunun ya da display oturumunun açık akışı var mı.
func (n *Notifier) HostSessionConnected(id uuid.UUID) bool { return n.hub.KeyConnected(HostKey(id)) }

// DisplayConnected oyunda açık display akışı var mı.
func (n *Notifier) DisplayConnected(gameID uuid.UUID) bool {
	return n.hub.RoleConnected(gameID, RoleDisplay)
}

// DisplaySessionConnected display oturumunun açık akışı var mı.
func (n *Notifier) DisplaySessionConnected(id uuid.UUID) bool {
	return n.hub.KeyConnected(DisplayKey(id))
}

// GameHostConnected oyunda host akışı var mı; HostConnected'ın oturumsuz hâli (15 sn tolerans, PC §4.9).
func (n *Notifier) GameHostConnected(gameID uuid.UUID) bool { return n.hub.HostConnected(gameID) }

// HostConnected controllers.Deps.HostConnected kancasıdır: oturumun yarışmasında host akışı var mı
// (15 sn tolerans, PC §4.9). Eşleme önbellekte yoksa oturum okunur; okunamazsa true (yanlış alarm yok).
func (n *Notifier) HostConnected(sessionID uuid.UUID) bool {
	comp, ok := n.hub.SessionGame(sessionID)
	if !ok {
		ctx, cancel := context.WithTimeout(context.Background(), lookupTimeout)
		defer cancel()
		s, err := n.sessions.FindSession(ctx, sessionID)
		if err != nil {
			slog.Warn("sse host_connected lookup failed", "session_id", sessionID, "err", err)
			return true
		}
		comp = s.GameID
		n.hub.RememberSession(sessionID, comp)
	}
	return n.hub.HostConnected(comp)
}

// Belirteç anahtarları (middleware.PrincipalID ile aynı biçim).

// HostKey host oturumu anahtarı.
func HostKey(id uuid.UUID) string { return "h:" + id.String() }

// PlayerKey player cihazı anahtarı.
func PlayerKey(id uuid.UUID) string { return "p:" + id.String() }

// DisplayKey display anahtarı.
func DisplayKey(id uuid.UUID) string { return "d:" + id.String() }
