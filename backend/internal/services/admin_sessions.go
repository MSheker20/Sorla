package services

import (
	"context"
	"errors"
	"log/slog"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya hatırlanan stüdyo cihazlarıdır: "Bu cihazda oturumumu açık tut" (PC §3.2e, §9.2).

const (
	// AdminSessionIdle cihazın son kullanımdan sonraki ömrüdür.
	AdminSessionIdle = 30 * 24 * time.Hour
	// AdminSessionMax ilk girişten sonraki üst sınırdır; ardından şifre yeniden istenir.
	AdminSessionMax = 90 * 24 * time.Hour
	// AdminSessionSweepEvery eski satırların temizlik aralığıdır.
	AdminSessionSweepEvery = time.Hour

	prefixAdminSession = "sst_"
)

// RememberedToken cihaz anahtarı ve onunla üretilen 12 saatlik belirteçtir.
type RememberedToken struct {
	AdminToken
	// Key yalnız çereze yazılır.
	Key string
	// KeyExpiresAt cihazın bitişidir.
	KeyExpiresAt time.Time
}

// Remember girişi yeni doğrulanmış hesap için cihazı kaydeder.
func (a *Auth) Remember(ctx context.Context, u models.User, userAgent string) (*RememberedToken, error) {
	key, hash, err := newToken(prefixAdminSession)
	if err != nil {
		return nil, err
	}
	now := a.clock.Now().UTC()
	s := models.AdminSession{ID: uuid.New(), UserID: u.ID, TokenHash: hash, TokenVersion: u.TokenVersion, Label: deviceLabel(userAgent),
		CreatedAt: now, LastUsedAt: now, ExpiresAt: now.Add(AdminSessionIdle)}
	if err := a.store.Repo(ctx).CreateAdminSession(&s); err != nil {
		return nil, err
	}
	return a.remembered(key, &s)
}

// Refresh cihaz anahtarıyla yeni belirteç verir ve cihazın süresini uzatır. Anahtar bilerek değişmez: aynı anda
// yenileyen sekmeler birbirini düşürürdü. Geçersiz anahtarın bütün nedenleri ErrUnauthorized'dır.
func (a *Auth) Refresh(ctx context.Context, key string) (*RememberedToken, error) {
	if !strings.HasPrefix(key, prefixAdminSession) {
		return nil, ErrUnauthorized
	}
	s, err := a.store.Repo(ctx).UseAdminSession(hashToken(key), a.clock.Now().UTC(), AdminSessionIdle, AdminSessionMax)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, ErrUnauthorized
	}
	if err != nil {
		return nil, err
	}
	return a.remembered(key, s)
}

func (a *Auth) remembered(key string, s *models.AdminSession) (*RememberedToken, error) {
	tok, err := a.issue(s.UserID, s.TokenVersion, s.ID)
	if err != nil {
		return nil, err
	}
	return &RememberedToken{AdminToken: tok, Key: key, KeyExpiresAt: s.ExpiresAt}, nil
}

// Forget anahtarın cihazını siler (çıkış); o cihazın belirteçleri de hemen düşer.
func (a *Auth) Forget(ctx context.Context, key string) error {
	if !strings.HasPrefix(key, prefixAdminSession) {
		return nil
	}
	return a.store.Repo(ctx).DeleteAdminSessionByHash(hashToken(key))
}

// Sessions hesabın hatırlanan cihazlarını döner.
func (a *Auth) Sessions(ctx context.Context, user uuid.UUID) ([]models.AdminSession, error) {
	return a.store.Repo(ctx).ListAdminSessions(user, a.clock.Now())
}

// RevokeSession hesabın tek cihazını kapatır; başka hesabınki ErrNotFound'dur.
func (a *Auth) RevokeSession(ctx context.Context, user, id uuid.UUID) error {
	err := a.store.Repo(ctx).DeleteAdminSession(user, id)
	if errors.Is(err, repository.ErrNotFound) {
		return ErrNotFound
	}
	return err
}

// SweepSessions geçersiz cihaz satırlarını siler.
func (a *Auth) SweepSessions(ctx context.Context) {
	if err := a.store.Repo(ctx).DeleteStaleAdminSessions(a.clock.Now()); err != nil {
		slog.ErrorContext(ctx, "delete stale admin sessions", "error", err)
	}
}

// Sıra önemlidir: Edge ve Opera kendini Chrome, Chrome kendini Safari, Android kendini Linux olarak da tanıtır.
var (
	uaBrowsers = [][2]string{{"Edg", "Edge"}, {"OPR/", "Opera"}, {"SamsungBrowser/", "Samsung Internet"}, {"Firefox/", "Firefox"}, {"FxiOS/", "Firefox"},
		{"CriOS/", "Chrome"}, {"Chrome/", "Chrome"}, {"Safari/", "Safari"}}
	uaSystems = [][2]string{{"iPhone", "iPhone"}, {"iPad", "iPad"}, {"Android", "Android"}, {"Windows", "Windows"}, {"CrOS", "ChromeOS"},
		{"Macintosh", "Mac"}, {"Linux", "Linux"}}
)

// deviceLabel User-Agent'tan "Chrome, Mac" gibi kısa bir ad çıkarır; tanınmayan parça atlanır, hiçbiri yoksa boştur.
func deviceLabel(ua string) string {
	var parts []string
	for _, names := range [][][2]string{uaBrowsers, uaSystems} {
		for _, n := range names {
			if strings.Contains(ua, n[0]) {
				parts = append(parts, n[1])
				break
			}
		}
	}
	return strings.Join(parts, ", ")
}
