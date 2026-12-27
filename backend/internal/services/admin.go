package services

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

// Bu dosya yönetici kimliğidir: giriş, JWT, hesap yönetimi (PC §3.2, §8.2, §9.2).

// Yönetici kimliği hataları (PC §8.2).
var (
	ErrInvalidCredentials = newErr("invalid_credentials")
	ErrAccountLocked      = newErr("account_locked")
	ErrWrongPassword      = newErr("wrong_password")
	ErrWeakPassword       = newErr("weak_password")
)

const (
	// AdminTokenTTL admin JWT ömrüdür (PC §8.2).
	AdminTokenTTL = 12 * time.Hour
	// MinJWTSecretLen JWT_SECRET alt sınırı (bayt).
	MinJWTSecretLen = 32
	// AdminBcryptCost PC §3.2 / §9.2.
	AdminBcryptCost = 12

	passwordMinRunes = 10
	passwordMaxRunes = 128
	// bcrypt girdiyi 72 bayta kırpar/reddeder; sessiz kırpma yerine açıkça reddedilir.
	passwordMaxBytes = 72
	emailMaxLen      = 254
	nameMaxRunes     = 80
	maxJWTLen        = 1024
)

// AdminPrincipal doğrulanmış yönetici kimliğidir.
type AdminPrincipal struct {
	UserID uuid.UUID
	Email  string
	// PlatformOwner site sahibi işaretidir; her istekte kullanıcı satırından okunur, JWT'de yoktur (S50).
	PlatformOwner bool
	// Moderator bildirimlere bakabilir (moderatör ya da site sahibi); o da her istekte satırdan okunur.
	Moderator bool
	// SessionID belirteç hatırlanan bir cihazdan üretildiyse o cihazdır; değilse uuid.Nil.
	SessionID uuid.UUID
}

// AdminToken yeni oturum belirteci ve bitiş zamanıdır.
type AdminToken struct {
	Token     string
	ExpiresAt time.Time
}

// LoginResult giriş yanıtıdır.
type LoginResult struct {
	AdminToken
	User models.User
}

type adminClaims struct {
	TV int `json:"tv"`
	// SID hatırlanan cihazdır; satırı silinince belirteç de hemen düşer.
	SID string `json:"sid,omitempty"`
	jwt.RegisteredClaims
}

// AuthOptions Auth yapılandırmasıdır.
type AuthOptions struct {
	Store  *repository.Store
	Clock  Clock
	Secret string
	// BcryptCost 0 ise AdminBcryptCost; yalnızca testler düşürür.
	BcryptCost int
	// Revoker "tüm oturumları kapat"ta iptal edilen host akışlarına `revoked` gönderir; boşsa no-op.
	Revoker Revoker
}

// Auth yönetici kimlik servisidir.
type Auth struct {
	store     *repository.Store
	clock     Clock
	secret    []byte
	cost      int
	dummyHash []byte
	revoker   Revoker
}

// NewAuth Auth üretir. Sır en az 32 bayt olmalıdır; sahte hash (kullanıcı yokken sabit-süreli
// karşılaştırma için) gerçek hash'lerle aynı maliyette üretilir.
func NewAuth(o AuthOptions) (*Auth, error) {
	if len(o.Secret) < MinJWTSecretLen {
		return nil, fmt.Errorf("JWT secret must be at least %d bytes", MinJWTSecretLen)
	}
	if o.Clock == nil {
		o.Clock = RealClock{}
	}
	cost := o.BcryptCost
	if cost == 0 {
		cost = AdminBcryptCost
	}
	var rnd [24]byte
	if _, err := rand.Read(rnd[:]); err != nil {
		return nil, fmt.Errorf("random dummy password: %w", err)
	}
	dummy, err := bcrypt.GenerateFromPassword(rnd[:], cost)
	if err != nil {
		return nil, fmt.Errorf("dummy hash: %w", err)
	}
	if o.Revoker == nil {
		o.Revoker = nopRevoker{}
	}
	return &Auth{store: o.Store, clock: o.Clock, secret: []byte(o.Secret), cost: cost, dummyHash: dummy, revoker: o.Revoker}, nil
}

// NormalizeEmail e-postayı kırpıp küçük harfe çevirir.
func NormalizeEmail(s string) string { return strings.ToLower(strings.TrimSpace(s)) }

// ValidatePassword PC §8.2 kuralı: 10–128 karakter (ek olarak bcrypt sınırı 72 bayt).
func ValidatePassword(p string) error {
	n := utf8.RuneCountInString(p)
	if n < passwordMinRunes || n > passwordMaxRunes || len(p) > passwordMaxBytes || !utf8.ValidString(p) {
		return ErrWeakPassword
	}
	return nil
}

func (a *Auth) issue(u uuid.UUID, tv int, session uuid.UUID) (AdminToken, error) {
	now := a.clock.Now().UTC()
	exp := now.Add(AdminTokenTTL)
	claims := adminClaims{TV: tv, RegisteredClaims: jwt.RegisteredClaims{
		Subject: u.String(), IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(exp)}}
	if session != uuid.Nil {
		claims.SID = session.String()
	}
	s, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(a.secret)
	if err != nil {
		return AdminToken{}, fmt.Errorf("sign jwt: %w", err)
	}
	return AdminToken{Token: s, ExpiresAt: exp}, nil
}

// Login e-posta + parolayı doğrular. Kullanıcı yoksa da bir bcrypt karşılaştırması yapılır ve aynı
// ErrInvalidCredentials döner (zamanlama/yanıt farkıyla kullanıcı sızdırılmaz). Parola loglanmaz.
func (a *Auth) Login(ctx context.Context, email, password string) (*LoginResult, error) {
	email = NormalizeEmail(email)
	if email == "" || len(email) > emailMaxLen || utf8.RuneCountInString(password) > passwordMaxRunes {
		// Yine de maliyet eşitlenir.
		_ = bcrypt.CompareHashAndPassword(a.dummyHash, []byte("x"))
		return nil, ErrInvalidCredentials
	}
	repo := a.store.Repo(ctx)
	u, err := repo.FindUserByEmail(email)
	hash := a.dummyHash
	switch {
	case err == nil:
		hash = []byte(u.PasswordHash)
	case errors.Is(err, repository.ErrNotFound):
		u = nil
	default:
		return nil, fmt.Errorf("find user: %w", err)
	}
	cmpErr := bcrypt.CompareHashAndPassword(hash, []byte(password))
	if u == nil || cmpErr != nil {
		return nil, ErrInvalidCredentials
	}
	// Yalnız doğru parolayı bilene söylenir; kilit sayacını artırmaz (S42).
	if u.DisabledAt != nil {
		return nil, ErrAccountDisabled
	}
	now := a.clock.Now()
	if err := repo.TouchLogin(u.ID, now); err != nil {
		return nil, fmt.Errorf("touch login: %w", err)
	}
	u.LastLoginAt = &now
	tok, err := a.issue(u.ID, u.TokenVersion, uuid.Nil)
	if err != nil {
		return nil, err
	}
	return &LoginResult{AdminToken: tok, User: *u}, nil
}

// AuthenticateAdmin admin JWT'yi doğrular: yalnızca HS256, exp ve iat zorunlu, `tv` DB ile eşleşmeli,
// kullanıcı silinmemiş olmalı. Her kimlik hatası ErrUnauthorized'dır.
func (a *Auth) AuthenticateAdmin(ctx context.Context, token string) (*AdminPrincipal, error) {
	if token == "" || len(token) > maxJWTLen {
		return nil, ErrUnauthorized
	}
	var claims adminClaims
	_, err := jwt.ParseWithClaims(token, &claims, func(t *jwt.Token) (any, error) {
		if t.Method != jwt.SigningMethodHS256 {
			return nil, errors.New("unexpected signing method")
		}
		return a.secret, nil
	}, jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}),
		jwt.WithExpirationRequired(), jwt.WithIssuedAt(), jwt.WithTimeFunc(a.clock.Now))
	if err != nil || claims.IssuedAt == nil || claims.ExpiresAt == nil {
		return nil, ErrUnauthorized
	}
	id, err := uuid.Parse(claims.Subject)
	if err != nil || id == uuid.Nil {
		return nil, ErrUnauthorized
	}
	u, err := a.store.Repo(ctx).FindUserByID(id)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return nil, ErrUnauthorized
		}
		return nil, fmt.Errorf("find user: %w", err)
	}
	if u.TokenVersion != claims.TV || u.DisabledAt != nil {
		return nil, ErrUnauthorized
	}
	session := uuid.Nil
	if claims.SID != "" {
		if session, err = uuid.Parse(claims.SID); err != nil {
			return nil, ErrUnauthorized
		}
		if err := a.store.Repo(ctx).CheckAdminSession(session, u.ID, u.TokenVersion, a.clock.Now()); err != nil {
			if errors.Is(err, repository.ErrNotFound) {
				return nil, ErrUnauthorized
			}
			return nil, fmt.Errorf("check admin session: %w", err)
		}
	}
	return &AdminPrincipal{UserID: u.ID, Email: u.Email, SessionID: session, PlatformOwner: u.IsPlatformOwner,
		Moderator: u.IsPlatformOwner || u.Duty == models.DutyModerator}, nil
}

// Me yöneticinin kendi kaydını döner.
func (a *Auth) Me(ctx context.Context, id uuid.UUID) (*models.User, error) {
	u, err := a.store.Repo(ctx).FindUserByID(id)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return nil, ErrUnauthorized
		}
		return nil, fmt.Errorf("find user: %w", err)
	}
	return u, nil
}

// ChangePassword eski parolayı doğrular, yenisini yazar ve token_version'ı artırır (eski tokenlar
// geçersiz); hesabın tüm host ve display oturumlarını iptal eder; yeni sürümle taze bir belirteç döner.
// Hatırlanan cihazlardan yalnız session (işlemi yapan; yoksa uuid.Nil) kalır.
func (a *Auth) ChangePassword(ctx context.Context, id, session uuid.UUID, current, next string) (AdminToken, error) {
	if err := ValidatePassword(next); err != nil {
		return AdminToken{}, err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(next), a.cost)
	if err != nil {
		return AdminToken{}, fmt.Errorf("hash password: %w", err)
	}
	var tv int
	var hosts, displays []uuid.UUID
	err = a.store.InTx(ctx, func(r *repository.Repo) error {
		u, err := r.LockUserByID(id)
		if err != nil {
			if errors.Is(err, repository.ErrNotFound) {
				return ErrUnauthorized
			}
			return fmt.Errorf("lock user: %w", err)
		}
		if bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(current)) != nil {
			return ErrWrongPassword
		}
		now := a.clock.Now()
		if tv, err = r.SetPasswordAndBumpVersion(id, string(hash), now); err != nil {
			return err
		}
		if err = r.KeepOnlyAdminSession(id, session, tv); err != nil {
			return err
		}
		hosts, displays, err = r.RevokeOwnerSessions(id, now)
		return err
	})
	if err != nil {
		return AdminToken{}, err
	}
	notifyRevoked(a.revoker, hosts, displays)
	return a.issue(id, tv, session)
}

// RevokeAll token_version'ı artırır (tüm eski belirteçler geçersiz) ve hesabın tüm host
// ve display oturumlarını iptal eder (PC §8.2); taze belirteç döner. Parola istenir: çalınan belirteç
// kendini süresiz yenileyemez. Hatırlanan cihazlardan yalnız session kalır.
func (a *Auth) RevokeAll(ctx context.Context, id, session uuid.UUID, password string) (AdminToken, error) {
	var tv int
	var hosts, displays []uuid.UUID
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		u, err := r.LockUserByID(id)
		if err != nil {
			if errors.Is(err, repository.ErrNotFound) {
				return ErrUnauthorized
			}
			return fmt.Errorf("lock user: %w", err)
		}
		if bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(password)) != nil {
			return ErrWrongPassword
		}
		now := a.clock.Now()
		if tv, err = r.BumpTokenVersion(id, now); err != nil {
			return err
		}
		if err = r.KeepOnlyAdminSession(id, session, tv); err != nil {
			return err
		}
		hosts, displays, err = r.RevokeOwnerSessions(id, now)
		return err
	})
	if err != nil {
		return AdminToken{}, err
	}
	notifyRevoked(a.revoker, hosts, displays)
	return a.issue(id, tv, session)
}

// CheckPassword hesabın kendi şifresini doğrular (panelde hesap değiştiren işlemler, S50).
func (a *Auth) CheckPassword(ctx context.Context, id uuid.UUID, password string) error {
	u, err := a.Me(ctx, id)
	if err != nil {
		return err
	}
	if bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(password)) != nil {
		return ErrWrongPassword
	}
	return nil
}

// notifyRevoked iptal edilen oturumların canlı akışlarını kapatır (commit'ten sonra).
func notifyRevoked(r Revoker, hosts, displays []uuid.UUID) {
	for _, id := range hosts {
		r.RevokeHostSession(id)
	}
	for _, id := range displays {
		r.RevokeDisplaySession(id)
	}
}
