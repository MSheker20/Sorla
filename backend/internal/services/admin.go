package services

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"net/mail"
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
	ErrEmailTaken         = newErr("email_taken")
	ErrLastAdmin          = newErr("last_admin")
	ErrCannotDeleteSelf   = newErr("cannot_delete_self")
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
	jwt.RegisteredClaims
}

// AuthOptions Auth yapılandırmasıdır.
type AuthOptions struct {
	Store  *repository.Store
	Clock  Clock
	Secret string
	// BcryptCost 0 ise AdminBcryptCost; yalnızca testler düşürür.
	BcryptCost int
}

// Auth yönetici kimlik servisidir.
type Auth struct {
	store     *repository.Store
	clock     Clock
	secret    []byte
	cost      int
	dummyHash []byte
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
	return &Auth{store: o.Store, clock: o.Clock, secret: []byte(o.Secret), cost: cost, dummyHash: dummy}, nil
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

func (a *Auth) issue(u uuid.UUID, tv int) (AdminToken, error) {
	now := a.clock.Now().UTC()
	exp := now.Add(AdminTokenTTL)
	claims := adminClaims{TV: tv, RegisteredClaims: jwt.RegisteredClaims{
		Subject: u.String(), IssuedAt: jwt.NewNumericDate(now), ExpiresAt: jwt.NewNumericDate(exp)}}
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
	now := a.clock.Now()
	if err := repo.TouchLogin(u.ID, now); err != nil {
		return nil, fmt.Errorf("touch login: %w", err)
	}
	u.LastLoginAt = &now
	tok, err := a.issue(u.ID, u.TokenVersion)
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
	if u.TokenVersion != claims.TV {
		return nil, ErrUnauthorized
	}
	return &AdminPrincipal{UserID: u.ID, Email: u.Email}, nil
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

// ListUsers tüm yöneticileri döner.
func (a *Auth) ListUsers(ctx context.Context) ([]models.User, error) {
	return a.store.Repo(ctx).ListUsers()
}

// CreateUser yeni yönetici ekler (açık kayıt yoktur; yalnızca admin ucundan çağrılır).
func (a *Auth) CreateUser(ctx context.Context, email, name, password string) (*models.User, error) {
	email = NormalizeEmail(email)
	name = strings.TrimSpace(name)
	addr, err := mail.ParseAddress(email)
	if err != nil || addr.Address != email || len(email) > emailMaxLen {
		return nil, ErrValidation
	}
	if n := utf8.RuneCountInString(name); n < 1 || n > nameMaxRunes {
		return nil, ErrValidation
	}
	if err := ValidatePassword(password); err != nil {
		return nil, err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), a.cost)
	if err != nil {
		return nil, fmt.Errorf("hash password: %w", err)
	}
	u := &models.User{Email: email, Name: name, PasswordHash: string(hash), TokenVersion: 1}
	if err := a.store.Repo(ctx).CreateUser(u); err != nil {
		if repository.IsUniqueViolation(err, "users_email_key") {
			return nil, ErrEmailTaken
		}
		return nil, fmt.Errorf("create user: %w", err)
	}
	return u, nil
}

// DeleteUser yöneticiyi siler. Kendini silemez; son yönetici silinemez. Tüm satırlar kilitlenir,
// böylece iki eşzamanlı silme son yöneticiyi birlikte kaldıramaz.
func (a *Auth) DeleteUser(ctx context.Context, actor, id uuid.UUID) error {
	if actor == id {
		return ErrCannotDeleteSelf
	}
	return a.store.InTx(ctx, func(r *repository.Repo) error {
		n, err := r.LockAllUserIDs()
		if err != nil {
			return err
		}
		if _, err := r.FindUserByID(id); err != nil {
			if errors.Is(err, repository.ErrNotFound) {
				return ErrNotFound
			}
			return fmt.Errorf("find user: %w", err)
		}
		if n <= 1 {
			return ErrLastAdmin
		}
		if err := r.DeleteUser(id); err != nil {
			return fmt.Errorf("delete user: %w", err)
		}
		return nil
	})
}

// ChangePassword eski parolayı doğrular, yenisini yazar ve token_version'ı artırır (eski tokenlar
// geçersiz); yeni sürümle taze bir belirteç döner.
func (a *Auth) ChangePassword(ctx context.Context, id uuid.UUID, current, next string) (AdminToken, error) {
	if err := ValidatePassword(next); err != nil {
		return AdminToken{}, err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(next), a.cost)
	if err != nil {
		return AdminToken{}, fmt.Errorf("hash password: %w", err)
	}
	var tv int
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
		tv, err = r.SetPasswordAndBumpVersion(id, string(hash), a.clock.Now())
		return err
	})
	if err != nil {
		return AdminToken{}, err
	}
	return a.issue(id, tv)
}

// RevokeAll token_version'ı artırır: tüm eski belirteçler geçersiz olur; taze belirteç döner.
func (a *Auth) RevokeAll(ctx context.Context, id uuid.UUID) (AdminToken, error) {
	tv, err := a.store.Repo(ctx).BumpTokenVersion(id, a.clock.Now())
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return AdminToken{}, ErrUnauthorized
		}
		return AdminToken{}, err
	}
	return a.issue(id, tv)
}
