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
	"github.com/MSheker20/Sorla/backend/pkg/netkey"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

// Bu dosya kimlik katmanının servis tarafıdır: host PIN girişi ve oturumları, player katılımı ve
// cihazları, display anahtarları, grup kodu (PC §3.15–§3.17, §9.3, §9.4). Belirteçler opaktır:
// 32 bayt crypto/rand, istemciye önekli base64url; veritabanında önekli dizgenin SHA-256 hex özeti.

// Belirteç önekleri (PC §8.1).
const (
	PrefixHost    = "shk_"
	PrefixPlayer  = "spk_"
	PrefixDisplay = "sdk_"
)

// Kimlik katmanı hataları (PC §8.1, §8.8, §8.10).
var (
	ErrUnauthorized      = newErr("unauthorized")
	ErrInvalidPIN        = newErr("invalid_pin")
	ErrWeakPIN           = newErr("weak_pin")
	ErrHostPINNotSet     = newErr("host_pin_not_set")
	ErrPINLocked         = newErr("pin_locked")
	ErrInvalidCode       = newErr("invalid_code")
	ErrTeamDeviceLimit   = newErr("team_device_limit")
	ErrCompetitionClosed = newErr("competition_closed")
	ErrDisplayKeyLimit   = newErr("display_key_limit")
)

// PINLockedError kilit süresini taşır (Retry-After için).
type PINLockedError struct{ RetryAfter time.Duration }

func (e *PINLockedError) Error() string { return ErrPINLocked.Code }

// Unwrap Code() ve errors.Is(err, ErrPINLocked) eşleşmesini sağlar.
func (e *PINLockedError) Unwrap() error { return ErrPINLocked }

const (
	hostSessionTTL      = 12 * time.Hour
	hostSessionMaxAge   = 48 * time.Hour
	hostSessionSlideAt  = time.Hour
	touchInterval       = time.Minute
	maxHostSessions     = 3
	maxTeamDevices      = 5
	maxDisplayKeys      = 5
	pinBcryptCost       = 10
	pinAttemptIdle      = 24 * time.Hour // dokunulmayan IP sayacı bu süreden sonra budanır
	closedGrace         = 24 * time.Hour
	joinCodeLen         = 8
	joinCodeAlphabet    = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
	maxLabelRunes       = 60
	joinCodeInsertTries = 5
)

// PINPolicy host PIN deneme sınırlarıdır (PC §9.3; config HOST_PIN_*).
type PINPolicy struct {
	// IPMaxFailures (yarışma, istemci IP'si / IPv6 /64) başına ardışık hata eşiği.
	IPMaxFailures int
	// MaxFailures yarışma genelinde (tüm istemciler) ardışık hata eşiği; IPMaxFailures'tan çok yüksek.
	MaxFailures int
	// LockFor iki kilidin de süresi.
	LockFor time.Duration
}

// DefaultPINPolicy varsayılan sınırlardır: IP başına 5, yarışma başına 50 ardışık hata, 15 dk kilit.
func DefaultPINPolicy() PINPolicy {
	return PINPolicy{IPMaxFailures: 5, MaxFailures: 50, LockFor: 15 * time.Minute}
}

// Access kimlik, katılım ve cihaz servisidir.
type Access struct {
	store *repository.Store
	clock Clock
	pin   PINPolicy
}

// NewAccess Access üretir; clock nil ise gerçek saat kullanılır. PIN sınırları varsayılandır.
func NewAccess(store *repository.Store, clock Clock) *Access {
	if clock == nil {
		clock = RealClock{}
	}
	return &Access{store: store, clock: clock, pin: DefaultPINPolicy()}
}

// WithPINPolicy PIN deneme sınırlarını ayarlar (geçersiz alanlar varsayılanda kalır) ve a'yı döner.
func (a *Access) WithPINPolicy(p PINPolicy) *Access {
	d := DefaultPINPolicy()
	if p.IPMaxFailures > 0 {
		d.IPMaxFailures = p.IPMaxFailures
	}
	if p.MaxFailures > 0 {
		d.MaxFailures = p.MaxFailures
	}
	if p.LockFor > 0 {
		d.LockFor = p.LockFor
	}
	a.pin = d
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

// ---- host PIN

// ValidatePIN PIN biçimini (6–8 rakam) ve zayıf örüntüleri (aynı rakam, ardışık) denetler (PC §9.3).
func ValidatePIN(pin string) error {
	if len(pin) < 6 || len(pin) > 8 {
		return ErrValidation
	}
	for _, c := range pin {
		if c < '0' || c > '9' {
			return ErrValidation
		}
	}
	same, up, down := true, true, true
	for i := 1; i < len(pin); i++ {
		if pin[i] != pin[0] {
			same = false
		}
		if pin[i] != pin[i-1]+1 {
			up = false
		}
		if pin[i] != pin[i-1]-1 {
			down = false
		}
	}
	if same || up || down {
		return ErrWeakPIN
	}
	return nil
}

// SetHostPIN yarışmanın host PIN'ini bcrypt ile yazar; sayaç ve kilidi sıfırlar, mevcut host
// oturumlarını iptal eder (PC §9.3). PIN loglanmaz.
func (a *Access) SetHostPIN(ctx context.Context, competitionID uuid.UUID, pin string) error {
	if err := ValidatePIN(pin); err != nil {
		return err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(pin), pinBcryptCost)
	if err != nil {
		return fmt.Errorf("hash pin: %w", err)
	}
	now := a.clock.Now()
	return a.store.InTx(ctx, func(r *repository.Repo) error {
		if _, err := r.LockCompetition(competitionID); err != nil {
			return mapRepoErr(err)
		}
		if err := r.UpdateCompetition(competitionID, map[string]any{
			"host_pin_hash": string(hash), "host_pin_set_at": now,
			"host_pin_failed_count": 0, "host_pin_locked_until": nil, "updated_at": now,
		}); err != nil {
			return err
		}
		if err := r.DeleteHostPINAttempts(competitionID); err != nil {
			return err
		}
		return r.RevokeCompetitionHostSessions(competitionID, now)
	})
}

// HostLoginRequest POST /host/sessions.
type HostLoginRequest struct {
	CompetitionID uuid.UUID
	PIN           string
	Label         string
	IP            string
	UserAgent     string
}

// HostLoginResult başarılı girişin sonucu; ham belirteç yalnızca burada döner.
type HostLoginResult struct {
	Token     string
	SessionID uuid.UUID
	ExpiresAt time.Time
}

// HostLogin PIN'i doğrular (PC §9.3). İki katmanlı kilit:
//   - (yarışma, istemci anahtarı) başına IPMaxFailures ardışık hata → o istemci LockFor süre kilitli;
//   - yarışma genelinde MaxFailures ardışık hata → yarışmaya yeni host girişi LockFor süre kilitli.
//
// Kilit süresince doğru PIN de reddedilir (PINLockedError); eşiği dolduran deneme de PINLockedError
// döner. Zaten açılmış host oturumları kilitten etkilenmez. Başarılı giriş yarışma sayacını ve o
// istemcinin sayacını sıfırlar. Yarışma satırı FOR UPDATE ile kilitlenir: denemeler serileşir.
func (a *Access) HostLogin(ctx context.Context, req HostLoginRequest) (*HostLoginResult, error) {
	if len(req.PIN) < 6 || len(req.PIN) > 8 {
		return nil, ErrInvalidPIN
	}
	clientKey := netkey.ClientKey(req.IP)
	var res *HostLoginResult
	var outcome error
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		res, outcome = nil, nil // yeniden denemede önceki turun sonucu taşınmaz
		now := a.clock.Now()
		comp, err := r.LockCompetition(req.CompetitionID)
		if errors.Is(err, repository.ErrNotFound) {
			outcome = ErrInvalidPIN // yarışmanın varlığı sızdırılmaz
			return nil
		}
		if err != nil {
			return err
		}
		if comp.HostPINHash == nil {
			outcome = ErrHostPINNotSet
			return nil
		}
		if comp.HostPINLockedUntil != nil && now.Before(*comp.HostPINLockedUntil) {
			outcome = &PINLockedError{RetryAfter: comp.HostPINLockedUntil.Sub(now)}
			return nil
		}
		att, err := r.FindHostPINAttempt(comp.ID, clientKey)
		switch {
		case errors.Is(err, repository.ErrNotFound):
			att = &models.HostPINAttempt{CompetitionID: comp.ID, ClientKey: clientKey}
		case err != nil:
			return err
		}
		if att.LockedUntil != nil && now.Before(*att.LockedUntil) {
			outcome = &PINLockedError{RetryAfter: att.LockedUntil.Sub(now)}
			return nil
		}
		if bcrypt.CompareHashAndPassword([]byte(*comp.HostPINHash), []byte(req.PIN)) != nil {
			outcome = ErrInvalidPIN
			att.FailedCount++
			att.LockedUntil = nil
			att.UpdatedAt = now
			if att.FailedCount >= a.pin.IPMaxFailures {
				until := now.Add(a.pin.LockFor)
				att.FailedCount, att.LockedUntil = 0, &until
				outcome = &PINLockedError{RetryAfter: a.pin.LockFor}
			}
			if err := r.SaveHostPINAttempt(att); err != nil {
				return fmt.Errorf("save pin attempt: %w", err)
			}
			fields := map[string]any{"host_pin_failed_count": comp.HostPINFailedCount + 1}
			if comp.HostPINFailedCount+1 >= a.pin.MaxFailures {
				until := now.Add(a.pin.LockFor)
				fields["host_pin_failed_count"] = 0
				fields["host_pin_locked_until"] = until
				outcome = &PINLockedError{RetryAfter: a.pin.LockFor}
			}
			if err := r.UpdateCompetition(comp.ID, fields); err != nil {
				return err
			}
			return r.PruneHostPINAttempts(comp.ID, now.Add(-pinAttemptIdle), now)
		}
		if comp.HostPINFailedCount != 0 || comp.HostPINLockedUntil != nil {
			if err := r.UpdateCompetition(comp.ID, map[string]any{"host_pin_failed_count": 0, "host_pin_locked_until": nil}); err != nil {
				return err
			}
		}
		if err := r.DeleteHostPINAttempt(comp.ID, clientKey); err != nil {
			return err
		}
		active, err := r.ListActiveHostSessions(comp.ID, now)
		if err != nil {
			return err
		}
		for len(active) >= maxHostSessions {
			if err := r.RevokeHostSession(active[0].ID, now); err != nil {
				return err
			}
			active = active[1:]
		}
		token, hash, err := newToken(PrefixHost)
		if err != nil {
			return err
		}
		h := &models.HostSession{CompetitionID: comp.ID, TokenHash: hash, Label: optional(truncateRunes(req.Label, maxLabelRunes)),
			ExpiresAt: now.Add(hostSessionTTL), LastSeenAt: now, IP: optional(truncateRunes(req.IP, 64)),
			UserAgent: optional(truncateRunes(req.UserAgent, 200)), CreatedAt: now}
		if err := r.CreateHostSession(h); err != nil {
			return fmt.Errorf("create host session: %w", err)
		}
		res = &HostLoginResult{Token: token, SessionID: h.ID, ExpiresAt: h.ExpiresAt}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if outcome != nil {
		return nil, outcome
	}
	return res, nil
}

// HostPrincipal doğrulanmış host oturumudur.
type HostPrincipal struct {
	SessionID     uuid.UUID
	CompetitionID uuid.UUID
}

// AuthenticateHost host belirtecini doğrular; süresi 1 saatin altına inen oturumu kaydırır
// (mutlak üst sınır oluşturma + 48 saat).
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
	if now.Sub(h.LastSeenAt) >= touchInterval {
		exp := h.ExpiresAt
		if exp.Sub(now) < hostSessionSlideAt {
			exp = now.Add(hostSessionTTL)
			if limit := h.CreatedAt.Add(hostSessionMaxAge); exp.After(limit) {
				exp = limit
			}
		}
		if err := r.TouchHostSession(h.ID, now, exp); err != nil {
			return nil, fmt.Errorf("touch host session: %w", err)
		}
	}
	return &HostPrincipal{SessionID: h.ID, CompetitionID: h.CompetitionID}, nil
}

// RevokeHostSession host oturumunu kapatır (DELETE /host/sessions/current).
func (a *Access) RevokeHostSession(ctx context.Context, id uuid.UUID) error {
	return a.store.Repo(ctx).RevokeHostSession(id, a.clock.Now())
}

// ---- grup kodu ve player katılımı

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
	Token            string
	DeviceID         uuid.UUID
	Team             models.Team
	CompetitionID    uuid.UUID
	CompetitionTitle models.LocalizedText
	DefaultLocale    string
}

// Join grup kodunu doğrular ve cihaz oluşturur. Biçimsiz, bilinmeyen ve döndürülmüş kodlar
// aynı ErrInvalidCode yanıtını verir (PC §8.10).
func (a *Access) Join(ctx context.Context, code, label string) (*JoinResult, error) {
	norm, ok := NormalizeJoinCode(code)
	if !ok {
		return nil, ErrInvalidCode
	}
	var res *JoinResult
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		t, err := r.FindTeamByJoinCode(norm)
		if errors.Is(err, repository.ErrNotFound) {
			return ErrInvalidCode
		}
		if err != nil {
			return err
		}
		// Cihaz sınırı yarışması için grup satırını kilitle; kod bu arada döndürüldüyse reddet.
		if t, err = r.LockTeam(t.ID); err != nil {
			return mapRepoErr(err)
		}
		if t.JoinCode != norm {
			return ErrInvalidCode
		}
		comp, err := r.FindCompetition(t.CompetitionID)
		if err != nil {
			return mapRepoErr(err)
		}
		now := a.clock.Now()
		switch comp.Status {
		case models.CompetitionDraft:
			return ErrInvalidCode
		case models.CompetitionFinished, models.CompetitionArchived:
			if now.After(comp.UpdatedAt.Add(closedGrace)) {
				return ErrCompetitionClosed
			}
		}
		devices, err := r.ListActiveDevices(t.ID)
		if err != nil {
			return err
		}
		if len(devices) >= maxTeamDevices {
			return ErrTeamDeviceLimit
		}
		token, hash, err := newToken(PrefixPlayer)
		if err != nil {
			return err
		}
		d := &models.PlayerDevice{TeamID: t.ID, CompetitionID: comp.ID, TokenHash: hash,
			Label: optional(truncateRunes(label, 40)), LastSeenAt: now, CreatedAt: now}
		if err := r.CreateDevice(d); err != nil {
			return fmt.Errorf("create device: %w", err)
		}
		res = &JoinResult{Token: token, DeviceID: d.ID, Team: *t, CompetitionID: comp.ID,
			CompetitionTitle: comp.Title, DefaultLocale: comp.DefaultLocale}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return res, nil
}

// PlayerPrincipal doğrulanmış player cihazıdır; grup kimlikten türetilir (gövdeden değil).
type PlayerPrincipal struct {
	DeviceID      uuid.UUID
	TeamID        uuid.UUID
	CompetitionID uuid.UUID
}

// AuthenticatePlayer player belirtecini doğrular; iptal edilmiş cihaz ve yarışma bittikten
// 24 saat sonra belirteç geçersizdir.
func (a *Access) AuthenticatePlayer(ctx context.Context, token string) (*PlayerPrincipal, error) {
	if !strings.HasPrefix(token, PrefixPlayer) {
		return nil, ErrUnauthorized
	}
	r := a.store.Repo(ctx)
	d, err := r.FindDeviceByHash(hashToken(token))
	if errors.Is(err, repository.ErrNotFound) {
		return nil, ErrUnauthorized
	}
	if err != nil {
		return nil, err
	}
	if d.RevokedAt != nil {
		return nil, ErrUnauthorized
	}
	now := a.clock.Now()
	comp, err := r.FindCompetition(d.CompetitionID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if (comp.Status == models.CompetitionFinished || comp.Status == models.CompetitionArchived) &&
		now.After(comp.UpdatedAt.Add(closedGrace)) {
		return nil, ErrUnauthorized
	}
	if now.Sub(d.LastSeenAt) >= touchInterval {
		if err := r.TouchDevice(d.ID, now); err != nil {
			return nil, fmt.Errorf("touch device: %w", err)
		}
	}
	return &PlayerPrincipal{DeviceID: d.ID, TeamID: d.TeamID, CompetitionID: d.CompetitionID}, nil
}

// RevokePlayerDevice player cihazını kendi isteğiyle iptal eder (DELETE /play/session).
func (a *Access) RevokePlayerDevice(ctx context.Context, p *PlayerPrincipal) error {
	_, err := a.store.Repo(ctx).RevokeDevice(p.DeviceID, p.TeamID, a.clock.Now())
	return err
}

// DeviceInfo cihaz listesi satırı (token özeti dönmez).
type DeviceInfo struct {
	ID         uuid.UUID
	Label      *string
	LastSeenAt time.Time
}

// teamInCompetition grubun yarışmaya ait olduğunu doğrular (host kapsam kontrolü).
func teamInCompetition(r *repository.Repo, competitionID, teamID uuid.UUID) (*models.Team, error) {
	t, err := r.FindTeam(teamID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if t.CompetitionID != competitionID {
		return nil, ErrNotFound
	}
	return t, nil
}

// TeamCompetitionID grubun yarışmasını döner (admin uçlarında host kapsamı yerine); yoksa ErrNotFound.
func (a *Access) TeamCompetitionID(ctx context.Context, teamID uuid.UUID) (uuid.UUID, error) {
	t, err := a.store.Repo(ctx).FindTeam(teamID)
	if err != nil {
		return uuid.Nil, mapRepoErr(err)
	}
	return t.CompetitionID, nil
}

// ListDevices grubun geçerli cihazlarını döner; grup başka yarışmadaysa ErrNotFound.
func (a *Access) ListDevices(ctx context.Context, competitionID, teamID uuid.UUID) ([]DeviceInfo, error) {
	r := a.store.Repo(ctx)
	if _, err := teamInCompetition(r, competitionID, teamID); err != nil {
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

// RevokeDevice cihazı iptal eder (host/admin); bulunamazsa ErrNotFound.
func (a *Access) RevokeDevice(ctx context.Context, competitionID, teamID, deviceID uuid.UUID) error {
	r := a.store.Repo(ctx)
	if _, err := teamInCompetition(r, competitionID, teamID); err != nil {
		return err
	}
	n, err := r.RevokeDevice(deviceID, teamID, a.clock.Now())
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// RotateCode grubun katılım kodunu yeniler ve tüm cihazlarını iptal eder (PC §8.4, E25).
func (a *Access) RotateCode(ctx context.Context, competitionID, teamID uuid.UUID) (string, error) {
	for try := 0; try < joinCodeInsertTries; try++ {
		code, err := GenerateJoinCode()
		if err != nil {
			return "", err
		}
		err = a.store.InTx(ctx, func(r *repository.Repo) error {
			if _, err := teamInCompetition(r, competitionID, teamID); err != nil {
				return err
			}
			if _, err := r.LockTeam(teamID); err != nil {
				return mapRepoErr(err)
			}
			now := a.clock.Now()
			if err := r.UpdateTeam(teamID, map[string]any{"join_code": code, "join_code_rotated_at": now, "updated_at": now}); err != nil {
				return err
			}
			return r.RevokeTeamDevices(teamID, now)
		})
		if repository.IsUniqueViolation(err, "") {
			continue
		}
		if err != nil {
			return "", err
		}
		return code, nil
	}
	return "", errors.New("rotate join code: no unique code found")
}

// ---- display anahtarları

// DisplayKeyResult yeni anahtar; ham anahtar yalnızca burada döner.
type DisplayKeyResult struct {
	ID  uuid.UUID
	Key string
}

// DisplayKeyInfo anahtar listesi satırı (ham anahtar dönmez).
type DisplayKeyInfo struct {
	ID         uuid.UUID
	Label      *string
	CreatedAt  time.Time
	LastSeenAt *time.Time
}

// CreateDisplayKey yarışma başına en fazla 5 geçerli anahtar üretir (PC §3.17).
func (a *Access) CreateDisplayKey(ctx context.Context, competitionID uuid.UUID, label string, byType string, byID *uuid.UUID) (*DisplayKeyResult, error) {
	var res *DisplayKeyResult
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		if _, err := r.LockCompetition(competitionID); err != nil {
			return mapRepoErr(err)
		}
		active, err := r.ListActiveDisplayKeys(competitionID)
		if err != nil {
			return err
		}
		if len(active) >= maxDisplayKeys {
			return ErrDisplayKeyLimit
		}
		key, hash, err := newToken(PrefixDisplay)
		if err != nil {
			return err
		}
		k := &models.DisplayKey{CompetitionID: competitionID, KeyHash: hash, Label: optional(truncateRunes(label, maxLabelRunes)),
			CreatedByType: &byType, CreatedByID: byID, CreatedAt: a.clock.Now()}
		if err := r.CreateDisplayKey(k); err != nil {
			return fmt.Errorf("create display key: %w", err)
		}
		res = &DisplayKeyResult{ID: k.ID, Key: key}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return res, nil
}

// ListDisplayKeys yarışmanın geçerli anahtarlarını döner.
func (a *Access) ListDisplayKeys(ctx context.Context, competitionID uuid.UUID) ([]DisplayKeyInfo, error) {
	ks, err := a.store.Repo(ctx).ListActiveDisplayKeys(competitionID)
	if err != nil {
		return nil, err
	}
	out := make([]DisplayKeyInfo, 0, len(ks))
	for _, k := range ks {
		out = append(out, DisplayKeyInfo{ID: k.ID, Label: k.Label, CreatedAt: k.CreatedAt, LastSeenAt: k.LastSeenAt})
	}
	return out, nil
}

// RevokeDisplayKey anahtarı iptal eder; bulunamazsa ErrNotFound.
func (a *Access) RevokeDisplayKey(ctx context.Context, competitionID, keyID uuid.UUID) error {
	n, err := a.store.Repo(ctx).RevokeDisplayKey(keyID, competitionID, a.clock.Now())
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// DisplayPrincipal doğrulanmış display anahtarıdır.
type DisplayPrincipal struct {
	KeyID         uuid.UUID
	CompetitionID uuid.UUID
}

// AuthenticateDisplay display anahtarını doğrular.
func (a *Access) AuthenticateDisplay(ctx context.Context, token string) (*DisplayPrincipal, error) {
	if !strings.HasPrefix(token, PrefixDisplay) {
		return nil, ErrUnauthorized
	}
	r := a.store.Repo(ctx)
	k, err := r.FindDisplayKeyByHash(hashToken(token))
	if errors.Is(err, repository.ErrNotFound) {
		return nil, ErrUnauthorized
	}
	if err != nil {
		return nil, err
	}
	if k.RevokedAt != nil {
		return nil, ErrUnauthorized
	}
	now := a.clock.Now()
	if k.LastSeenAt == nil || now.Sub(*k.LastSeenAt) >= touchInterval {
		if err := r.TouchDisplayKey(k.ID, now); err != nil {
			return nil, fmt.Errorf("touch display key: %w", err)
		}
	}
	return &DisplayPrincipal{KeyID: k.ID, CompetitionID: k.CompetitionID}, nil
}

// HostPublicInfo PIN ekranı için yarışmanın herkese açık özeti (PC §8.8): yalnızca başlık ve PIN durumu.
type HostPublicInfo struct {
	Title         models.LocalizedText
	DefaultLocale string
	HostPINSet    bool
}

// HostPublic PIN ekranının başlığını döner; yarışma yoksa ErrNotFound.
func (a *Access) HostPublic(ctx context.Context, competitionID uuid.UUID) (*HostPublicInfo, error) {
	comp, err := a.store.Repo(ctx).FindCompetition(competitionID)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return &HostPublicInfo{Title: comp.Title, DefaultLocale: comp.DefaultLocale, HostPINSet: comp.HostPINHash != nil}, nil
}

// ClearHostPIN yarışmanın host PIN'ini kaldırır, sayaç ve kilidi sıfırlar, host oturumlarını iptal eder
// (PC §8.8). Yarışma yoksa ErrNotFound.
func (a *Access) ClearHostPIN(ctx context.Context, competitionID uuid.UUID) error {
	now := a.clock.Now()
	return a.store.InTx(ctx, func(r *repository.Repo) error {
		if _, err := r.LockCompetition(competitionID); err != nil {
			return mapRepoErr(err)
		}
		if err := r.UpdateCompetition(competitionID, map[string]any{
			"host_pin_hash": nil, "host_pin_set_at": nil,
			"host_pin_failed_count": 0, "host_pin_locked_until": nil, "updated_at": now,
		}); err != nil {
			return err
		}
		if err := r.DeleteHostPINAttempts(competitionID); err != nil {
			return err
		}
		return r.RevokeCompetitionHostSessions(competitionID, now)
	})
}

// HostSessionInfo host oturumu listesi satırıdır (token ve ağ bilgisi dönmez).
type HostSessionInfo struct {
	ID         uuid.UUID
	Label      *string
	CreatedAt  time.Time
	LastSeenAt time.Time
	ExpiresAt  time.Time
}

// ListHostSessions yarışmanın geçerli host oturumlarını döner (admin). Yarışma yoksa ErrNotFound.
func (a *Access) ListHostSessions(ctx context.Context, competitionID uuid.UUID) ([]HostSessionInfo, error) {
	r := a.store.Repo(ctx)
	if _, err := r.FindCompetition(competitionID); err != nil {
		return nil, mapRepoErr(err)
	}
	hs, err := r.ListActiveHostSessions(competitionID, a.clock.Now())
	if err != nil {
		return nil, err
	}
	out := make([]HostSessionInfo, 0, len(hs))
	for _, h := range hs {
		out = append(out, HostSessionInfo{ID: h.ID, Label: h.Label, CreatedAt: h.CreatedAt, LastSeenAt: h.LastSeenAt, ExpiresAt: h.ExpiresAt})
	}
	return out, nil
}

// RevokeCompetitionHostSession yarışmanın tek host oturumunu iptal eder; bulunamazsa ErrNotFound.
func (a *Access) RevokeCompetitionHostSession(ctx context.Context, competitionID, id uuid.UUID) error {
	n, err := a.store.Repo(ctx).RevokeCompetitionHostSessionByID(id, competitionID, a.clock.Now())
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// ListDisplayKeysAdmin ListDisplayKeys gibidir ama yarışma yoksa ErrNotFound döner (admin ucu).
func (a *Access) ListDisplayKeysAdmin(ctx context.Context, competitionID uuid.UUID) ([]DisplayKeyInfo, error) {
	if _, err := a.store.Repo(ctx).FindCompetition(competitionID); err != nil {
		return nil, mapRepoErr(err)
	}
	return a.ListDisplayKeys(ctx, competitionID)
}
