package services

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"net/mail"
	"regexp"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
	"golang.org/x/crypto/bcrypt"
)

// Bu dosya hesap yönetimidir (S42, S50): `cmd/seed account` ve Yönetim paneli aynı kuralları kullanır.
// Her değişiklik aynı transaction'da platform_events'e yazılır.

// Hesap yönetimi hataları.
var (
	ErrInvalidEmail = newErr("invalid_email")
	ErrInvalidName  = newErr("invalid_name")
	ErrEmailTaken   = newErr("email_taken")
	// ErrAccountFrozen dondurulmuş hesaba bağlantı üretilemez. account_disabled 401'dir ve stüdyo oturumunu siler.
	ErrAccountFrozen = newErr("account_frozen")
	// ErrOwnAccount site sahibi panelden kendi hesabını donduramaz.
	ErrOwnAccount = newErr("own_account")
)

const (
	accountLinkTTL    = 48 * time.Hour
	platformEventsMax = 50
	// activeGameWindow içinde işlem gören açık oyun "şu an oynanıyor" sayılır (PC §8.2a).
	activeGameWindow = 30 * time.Minute
)

// AccountActor işlemi kimin yaptığıdır; UserID yalnız panelde doludur.
type AccountActor struct {
	Source string
	UserID *uuid.UUID
}

// CommandActor sunucu komutudur (cmd/seed).
var CommandActor = AccountActor{Source: models.PlatformSourceCommand}

// PanelActor Yönetim panelinden işlem yapan site sahibidir.
func PanelActor(id uuid.UUID) AccountActor {
	return AccountActor{Source: models.PlatformSourcePanel, UserID: &id}
}

// AccountLink üretilen şifre bağlantısıdır; Token ham değerdir ve yalnız bir kez döner.
type AccountLink struct {
	Token     string
	ExpiresAt time.Time
}

// NewAccount açılacak hesaptır. Locale boşsa stüdyo tarayıcı dilinde açılır.
type NewAccount struct {
	Email, Name, Locale, Password string
}

// Accounts hesap yönetimi servisidir.
type Accounts struct {
	store   *repository.Store
	clock   Clock
	revoker Revoker
	quota   int64
}

// NewAccounts Accounts üretir; clock nil ise gerçek saat.
func NewAccounts(store *repository.Store, clock Clock) *Accounts {
	if clock == nil {
		clock = RealClock{}
	}
	return &Accounts{store: store, clock: clock, revoker: nopRevoker{}, quota: defaultMediaQuota}
}

// WithMediaQuota site varsayılanı ayarlanmamışken geçerli medya kotasını (MEDIA_QUOTA_MB, bayt) ayarlar ve a'yı döner.
func (a *Accounts) WithMediaQuota(bytes int64) *Accounts {
	a.quota = bytes
	return a
}

// WithRevoker iptal bildirimlerini r'ye bağlar ve a'yı döner.
func (a *Accounts) WithRevoker(r Revoker) *Accounts {
	a.revoker = r
	return a
}

// Validate e-posta, ad ve şifreyi denetler. Hata şifreyi içermez.
func (n NewAccount) Validate() error {
	if err := n.validateIdentity(); err != nil {
		return err
	}
	return ValidatePassword(n.Password)
}

func (n NewAccount) validateIdentity() error {
	addr, err := mail.ParseAddress(n.Email)
	if err != nil || addr.Address != n.Email || len(n.Email) > emailMaxLen {
		return ErrInvalidEmail
	}
	return validateAccountName(n.Name)
}

var emailInName = regexp.MustCompile(`[^\s@]+@[^\s@]+\.[^\s@]+`)

// emailLikeName adın bir e-posta adresi olduğunu ya da içerdiğini söyler. Ad Keşfet'te görünür; yalnız ad değişirken
// ve paylaşırken aranır, var olan ad bozulmaz.
func emailLikeName(name string) bool { return emailInName.MatchString(name) }

func validateAccountName(name string) error {
	if c := utf8.RuneCountInString(name); c < 1 || c > nameMaxRunes {
		return ErrInvalidName
	}
	return nil
}

// Create hesabı açar. E-posta normalleştirilmiş olmalıdır (NormalizeEmail).
func (a *Accounts) Create(ctx context.Context, by AccountActor, n NewAccount) (*models.User, error) {
	if err := n.Validate(); err != nil {
		return nil, err
	}
	u, _, err := a.create(ctx, by, n, false)
	return u, err
}

// CreateWithLink hesabı şifresiz açar ve sahibinin şifresini belirleyeceği bağlantıyı döner. Bağlantı
// kullanılana dek hesapta kimsenin bilmediği rastgele bir şifre durur: giriş ve zamanlaması değişmez.
func (a *Accounts) CreateWithLink(ctx context.Context, by AccountActor, n NewAccount) (*models.User, *AccountLink, error) {
	if err := n.validateIdentity(); err != nil {
		return nil, nil, err
	}
	n.Password = rand.Text()
	return a.create(ctx, by, n, true)
}

func (a *Accounts) create(ctx context.Context, by AccountActor, n NewAccount, withLink bool) (*models.User, *AccountLink, error) {
	hash, err := hashPassword(n.Password)
	if err != nil {
		return nil, nil, err
	}
	var u *models.User
	var link *AccountLink
	err = a.store.InTx(ctx, func(r *repository.Repo) error {
		var err error
		u, link, err = a.createIn(r, by, n, hash, withLink)
		return err
	})
	if err != nil {
		return nil, nil, err
	}
	return u, link, nil
}

// createIn hesabı çağıranın transaction'ında açar; hash n.Password yerine yazılır.
func (a *Accounts) createIn(r *repository.Repo, by AccountActor, n NewAccount, hash string, withLink bool) (*models.User, *AccountLink, error) {
	u := models.User{Email: n.Email, Name: n.Name, PasswordHash: hash, PasswordPending: withLink, TokenVersion: 1, UILocale: optional(n.Locale)}
	if err := r.CreateUser(&u); err != nil {
		if repository.IsUniqueViolation(err, "users_email_key") {
			return nil, nil, ErrEmailTaken
		}
		return nil, nil, fmt.Errorf("create user: %w", err)
	}
	var link *AccountLink
	if withLink {
		var err error
		if link, err = a.putLink(r, u.ID); err != nil {
			return nil, nil, err
		}
	}
	return &u, link, a.record(r, by, models.PlatformAccountCreated, u.ID)
}

// CreateLink hesaba yeni şifre bağlantısı üretir; eskisi geçersiz olur. Eski şifre bağlantı kullanılana dek çalışır.
func (a *Accounts) CreateLink(ctx context.Context, by AccountActor, id uuid.UUID) (*AccountLink, error) {
	var link *AccountLink
	err := a.change(ctx, id, func(r *repository.Repo, u *models.User) error {
		if u.DisabledAt != nil {
			return ErrAccountFrozen
		}
		var err error
		if link, err = a.putLink(r, id); err != nil {
			return err
		}
		return a.record(r, by, models.PlatformLinkCreated, id)
	})
	if err != nil {
		return nil, err
	}
	return link, nil
}

func (a *Accounts) putLink(r *repository.Repo, id uuid.UUID) (*AccountLink, error) {
	token, hash, err := newToken(PrefixTicket)
	if err != nil {
		return nil, err
	}
	l := models.AccountLink{UserID: id, LinkHash: hash, ExpiresAt: a.clock.Now().UTC().Add(accountLinkTTL)}
	if err := r.PutAccountLink(&l); err != nil {
		return nil, err
	}
	return &AccountLink{Token: token, ExpiresAt: l.ExpiresAt}, nil
}

// UseLink bağlantıyla şifreyi belirler, hesabın bütün oturumlarını kapatır ve hesabın e-postasını döner.
// Bağlantı yok, kullanılmış, süresi dolmuş ya da hesap dondurulmuşsa hepsi ErrInvalidTicket'tır.
func (a *Accounts) UseLink(ctx context.Context, token, password string) (email string, err error) {
	if err := ValidatePassword(password); err != nil {
		return "", err
	}
	hash := hashToken(token)
	find := func(r *repository.Repo) (*models.AccountLink, error) {
		l, err := r.FindAccountLink(hash, a.clock.Now().UTC())
		if errors.Is(err, repository.ErrNotFound) {
			return nil, ErrInvalidTicket
		}
		return l, err
	}
	// bcrypt'ten önce: kimliksiz uç geçersiz kodla işlemci harcatamaz.
	l, err := find(a.store.Repo(ctx))
	if err != nil {
		return "", err
	}
	pwHash, err := hashPassword(password)
	if err != nil {
		return "", err
	}
	var hosts, displays []uuid.UUID
	err = a.change(ctx, l.UserID, func(r *repository.Repo, u *models.User) error {
		// Kullanıcı satırı kilitliyken yeniden: eşzamanlı kullanım, yenileme ya da dondurma satırı silmiş olabilir.
		if _, err := find(r); err != nil {
			return err
		}
		now := a.clock.Now().UTC()
		if err := r.ResetPassword(u.ID, pwHash, now); err != nil {
			return fmt.Errorf("set password: %w", err)
		}
		var err error
		if hosts, displays, err = r.RevokeOwnerSessions(u.ID, now); err != nil {
			return err
		}
		email = u.Email
		return a.record(r, AccountActor{Source: models.PlatformSourceLink}, models.PlatformPasswordSet, u.ID)
	})
	if err != nil {
		return "", err
	}
	notifyRevoked(a.revoker, hosts, displays)
	return email, nil
}

// ResetPassword şifreyi değiştirir, token sürümünü artırır (oturumlar düşer), hesabın host ve display
// oturumlarını iptal eder ve giriş kilidini temizler. Ayrı süreçten çağrılınca canlı host akışları
// yenilenene dek (en çok ~10 dk) olay alır; istekleri hemen reddedilir.
func (a *Accounts) ResetPassword(ctx context.Context, by AccountActor, id uuid.UUID, password string) error {
	if err := ValidatePassword(password); err != nil {
		return err
	}
	hash, err := hashPassword(password)
	if err != nil {
		return err
	}
	return a.change(ctx, id, func(r *repository.Repo, _ *models.User) error {
		now := a.clock.Now().UTC()
		if err := r.ResetPassword(id, hash, now); err != nil {
			return fmt.Errorf("reset password: %w", err)
		}
		if _, _, err := r.RevokeOwnerSessions(id, now); err != nil {
			return err
		}
		return a.record(r, by, models.PlatformPasswordReset, id)
	})
}

// SetDisabled hesabı dondurur (giriş kapanır, stüdyo oturumları düşer) ya da açar. Veri silinmez; açık
// oyunlar sürer (host/display/play token'ları oyuna bağlıdır). Zaten o durumdaysa hiçbir şey yazılmaz.
func (a *Accounts) SetDisabled(ctx context.Context, by AccountActor, id uuid.UUID, disabled bool) error {
	if disabled && by.UserID != nil && *by.UserID == id {
		return ErrOwnAccount
	}
	return a.change(ctx, id, func(r *repository.Repo, u *models.User) error {
		if (u.DisabledAt != nil) == disabled {
			return nil
		}
		if err := r.SetUserDisabled(id, disabled, a.clock.Now().UTC()); err != nil {
			return fmt.Errorf("set disabled: %w", err)
		}
		action := models.PlatformAccountEnabled
		if disabled {
			action = models.PlatformAccountDisabled
		}
		return a.record(r, by, action, id)
	})
}

// SetOwner site sahibi işaretini hesaba verir ya da eski sahibinden taşır. Yalnız cmd/seed çağırır (S50).
func (a *Accounts) SetOwner(ctx context.Context, id uuid.UUID) error {
	return a.change(ctx, id, func(r *repository.Repo, u *models.User) error {
		if u.IsPlatformOwner {
			return nil
		}
		if err := r.SetPlatformOwner(id, a.clock.Now().UTC()); err != nil {
			return fmt.Errorf("set platform owner: %w", err)
		}
		return a.record(r, CommandActor, models.PlatformOwnerSet, id)
	})
}

// FindByEmail e-postadan hesabı döner; yoksa ErrNotFound.
func (a *Accounts) FindByEmail(ctx context.Context, email string) (*models.User, error) {
	u, err := a.store.Repo(ctx).FindUserByEmail(email)
	return u, mapRepoErr(err)
}

// Account hesap listesi satırıdır; Overrides yalnız geçerli istisnalardır.
type Account struct {
	repository.AccountRow
	Overrides    []models.AccountOverride
	Capabilities Capabilities
}

// List bütün hesapları döner.
func (a *Accounts) List(ctx context.Context) ([]Account, error) {
	r := a.store.Repo(ctx)
	rows, err := r.ListAccounts()
	if err != nil {
		return nil, err
	}
	overrides, err := r.ListAccountOverrides()
	if err != nil {
		return nil, err
	}
	quota, err := defaultQuota(r, a.quota)
	if err != nil {
		return nil, err
	}
	now := a.clock.Now()
	byUser := map[uuid.UUID][]models.AccountOverride{}
	for _, o := range activeOverrides(overrides, now) {
		byUser[o.UserID] = append(byUser[o.UserID], o)
	}
	out := make([]Account, 0, len(rows))
	for _, row := range rows {
		own := byUser[row.ID]
		out = append(out, Account{AccountRow: row, Overrides: own, Capabilities: effectiveCapabilities(row.Plan, own, now, quota)})
	}
	return out, nil
}

// OwnAccount hesabın kendine gösterilen sınırları ve kullanımıdır.
type OwnAccount struct {
	Capabilities Capabilities
	Overrides    []models.AccountOverride // yalnız geçerli olanlar
	MediaBytes   int64
}

// Own hesabın şu an geçerli yetkilerini, istisnalarını ve kullandığı depolamayı döner.
func (a *Accounts) Own(ctx context.Context, u *models.User) (*OwnAccount, error) {
	r := a.store.Repo(ctx)
	overrides, err := r.ListAccountOverrides(u.ID)
	if err != nil {
		return nil, err
	}
	used, err := r.MediaBytes(u.ID)
	if err != nil {
		return nil, err
	}
	quota, err := defaultQuota(r, a.quota)
	if err != nil {
		return nil, err
	}
	now := a.clock.Now()
	overrides = activeOverrides(overrides, now)
	return &OwnAccount{Capabilities: effectiveCapabilities(u.Plan, overrides, now, quota), Overrides: overrides, MediaBytes: used}, nil
}

// AccountPatch değişecek hesap alanlarıdır; nil olan aynı kalır. Site sahibi işareti bilerek yoktur (SetOwner).
type AccountPatch struct {
	Name, Duty, Plan *string
}

// Update hesabın adını, görevini ve paketini değiştirir. Her gerçek değişiklik ayrı kayda geçer.
func (a *Accounts) Update(ctx context.Context, by AccountActor, id uuid.UUID, p AccountPatch) error {
	if p == (AccountPatch{}) || (p.Duty != nil && !slices.Contains(models.Duties, *p.Duty)) || (p.Plan != nil && !slices.Contains(models.Plans, *p.Plan)) {
		return ErrValidation
	}
	if p.Name != nil {
		if err := validateAccountName(*p.Name); err != nil {
			return err
		}
	}
	return a.change(ctx, id, func(r *repository.Repo, u *models.User) error {
		for _, f := range []struct {
			column, old string
			next        *string
			action      string
		}{
			{"name", u.Name, p.Name, models.PlatformNameChanged},
			{"duty", u.Duty, p.Duty, models.PlatformDutyChanged},
			{"plan", u.Plan, p.Plan, models.PlatformPlanChanged},
		} {
			if f.next == nil || *f.next == f.old {
				continue
			}
			if f.column == "name" && emailLikeName(*f.next) {
				return ErrInvalidName
			}
			if err := r.UpdateUser(id, map[string]any{f.column: *f.next, "updated_at": a.clock.Now().UTC()}); err != nil {
				return fmt.Errorf("update account %s: %w", f.column, err)
			}
			change := valueChange{From: f.old, To: *f.next}
			if err := a.recordDetail(r, by, f.action, id, change); err != nil {
				return err
			}
			if err := a.notifyChange(r, by, id, f.action, change); err != nil {
				return err
			}
		}
		return nil
	})
}

// Rename hesabın kendi adını değiştirmesidir (PUT /me/name): ayrı işlem adıyla yazılır, bildirim üretmez.
func (a *Accounts) Rename(ctx context.Context, id uuid.UUID, name string) error {
	if err := validateAccountName(name); err != nil {
		return err
	}
	return a.change(ctx, id, func(r *repository.Repo, u *models.User) error {
		if u.Name == name {
			return nil
		}
		if emailLikeName(name) {
			return ErrInvalidName
		}
		if err := r.UpdateUser(id, map[string]any{"name": name, "updated_at": a.clock.Now().UTC()}); err != nil {
			return fmt.Errorf("rename account: %w", err)
		}
		return a.recordDetail(r, PanelActor(id), models.PlatformOwnNameChanged, id, valueChange{From: u.Name, To: name})
	})
}

// valueChange ad, görev ve paket değişikliğinin ayrıntısıdır.
type valueChange struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// overrideChange istisna değişikliğinin ayrıntısıdır; From nil ise önceden yoktu, To nil ise kaldırıldı ya da doldu.
type overrideChange struct {
	Capability string         `json:"capability"`
	From       *overrideState `json:"from"`
	To         *overrideState `json:"to"`
}

type overrideState struct {
	Value     *int       `json:"value"`
	ExpiresAt *time.Time `json:"expires_at"`
	Reason    *string    `json:"reason"` // hesap sahibi de görür
}

func toOverrideState(o *models.AccountOverride) *overrideState {
	if o == nil {
		return nil
	}
	s := &overrideState{Value: o.Value, Reason: o.Reason}
	if o.ExpiresAt != nil {
		until := o.ExpiresAt.UTC() // veritabanından yerel dilimle okunur; kayıtta tek biçim dursun
		s.ExpiresAt = &until
	}
	return s
}

// overrideChanged istisna işlemini hem değişmez kayda hem hesabın bildirimlerine yazar.
func (a *Accounts) overrideChanged(r *repository.Repo, by AccountActor, action string, id uuid.UUID, capability string, from, to *models.AccountOverride) error {
	change := overrideChange{capability, toOverrideState(from), toOverrideState(to)}
	if err := a.recordDetail(r, by, action, id, change); err != nil {
		return err
	}
	return a.notifyChange(r, by, id, action, change)
}

// OverrideInput bir yetkinin istisnasıdır. Value nil yalnız open_games'te geçerlidir (sınırsız); Days nil ise kalıcıdır.
type OverrideInput struct {
	Capability string
	Value      *int
	Days       *int
	Reason     string
}

// SetOverride istisnayı yazar; aynı türdeki (kalıcı/süreli) eskisinin yerine geçer.
func (a *Accounts) SetOverride(ctx context.Context, admin, id uuid.UUID, in OverrideInput) error {
	reason, ok := cleanText(in.Reason, false)
	if !ok || utf8.RuneCountInString(reason) > maxOverrideReasonRunes || !validOverride(in.Capability, in.Value) ||
		(in.Days != nil && (*in.Days < 1 || *in.Days > maxOverrideDays)) {
		return ErrValidation
	}
	return a.change(ctx, id, func(r *repository.Repo, _ *models.User) error {
		now := a.clock.Now().UTC()
		o := models.AccountOverride{UserID: id, Capability: in.Capability, Value: in.Value, Reason: optional(reason), CreatedBy: admin, CreatedAt: now}
		if in.Days != nil {
			until := now.Add(time.Duration(*in.Days) * 24 * time.Hour)
			o.ExpiresAt = &until
		}
		if err := a.notifyExpired(r, id); err != nil { // dolmuş kaydın yerine yazılırsa bildirimi kaybolmasın
			return err
		}
		old, err := r.PutAccountOverride(&o)
		if err != nil {
			return err
		}
		return a.overrideChanged(r, PanelActor(admin), models.PlatformOverrideSet, id, in.Capability, old, &o)
	})
}

// RemoveOverride kalıcı ya da süreli istisnayı kaldırır. Zaten yoksa hiçbir şey yazılmaz.
func (a *Accounts) RemoveOverride(ctx context.Context, admin, id uuid.UUID, capability string, temporary bool) error {
	if !slices.Contains(models.AccountCapabilities, capability) {
		return ErrValidation
	}
	return a.change(ctx, id, func(r *repository.Repo, _ *models.User) error {
		if err := a.notifyExpired(r, id); err != nil {
			return err
		}
		old, err := r.DeleteAccountOverride(id, capability, temporary)
		if err != nil || old == nil {
			return err
		}
		return a.overrideChanged(r, PanelActor(admin), models.PlatformOverrideRemoved, id, capability, old, nil)
	})
}

// DefaultMediaQuotaMB sitenin depolama varsayılanıdır (MiB).
func (a *Accounts) DefaultMediaQuotaMB(ctx context.Context) (int, error) {
	quota, err := defaultQuota(a.store.Repo(ctx), a.quota)
	return int(quota >> 20), err
}

// quotaChange depolama varsayılanı değişikliğinin ayrıntısıdır (MiB).
type quotaChange struct {
	From int `json:"from"`
	To   int `json:"to"`
}

// SetDefaultMediaQuotaMB depolama varsayılanını değiştirir; aralığı istisnanınkidir. Dosya silmez, hesaplara bildirim yazmaz.
// Site sahibinin satırı kilitlenir: eşzamanlı değişikliklerde kayıttaki eski değer doğru kalır.
func (a *Accounts) SetDefaultMediaQuotaMB(ctx context.Context, owner uuid.UUID, mb *int) error {
	if mb == nil || !validOverride(models.CapMediaQuotaMB, mb) {
		return ErrValidation
	}
	return a.change(ctx, owner, func(r *repository.Repo, _ *models.User) error {
		old, err := defaultQuota(r, a.quota)
		if err != nil {
			return err
		}
		if err := r.PutDefaultMediaQuotaMB(*mb, a.clock.Now().UTC()); err != nil {
			return err
		}
		from := int(old >> 20)
		if from == *mb {
			return nil
		}
		return a.recordDetail(r, PanelActor(owner), models.PlatformDefaultQuotaChanged, owner, quotaChange{from, *mb})
	})
}

// Events son hesap işlemlerini yeniden eskiye döner.
func (a *Accounts) Events(ctx context.Context) ([]repository.PlatformEventRow, error) {
	return a.store.Repo(ctx).ListPlatformEvents(platformEventsMax)
}

// LiveGame açık oyunun paneldeki satırıdır; Playing son 30 dakikada işlem gördüğünü söyler.
type LiveGame struct {
	repository.OpenGameActivity
	Playing bool
}

// LiveGames bütün hesapların açık oyunlarını son işleme göre döner.
func (a *Accounts) LiveGames(ctx context.Context) ([]LiveGame, error) {
	rows, err := a.store.Repo(ctx).ListOpenGameActivity()
	if err != nil {
		return nil, err
	}
	cutoff := a.clock.Now().Add(-activeGameWindow)
	out := make([]LiveGame, 0, len(rows))
	for _, r := range rows {
		out = append(out, LiveGame{OpenGameActivity: r, Playing: !r.LastActivityAt.Before(cutoff)})
	}
	return out, nil
}

// change hesap satırını kilitleyip fn'i aynı transaction'da çalıştırır; hesap yoksa ErrNotFound.
func (a *Accounts) change(ctx context.Context, id uuid.UUID, fn func(*repository.Repo, *models.User) error) error {
	return a.store.InTx(ctx, func(r *repository.Repo) error {
		u, err := r.LockUserByID(id)
		if err != nil {
			return mapRepoErr(err)
		}
		return fn(r, u)
	})
}

func (a *Accounts) record(r *repository.Repo, by AccountActor, action string, account uuid.UUID) error {
	return a.recordDetail(r, by, action, account, nil)
}

// recordDetail kaydı eski ve yeni değeriyle ekler; detail nil ise boş kalır.
func (a *Accounts) recordDetail(r *repository.Repo, by AccountActor, action string, account uuid.UUID, detail any) error {
	e := models.PlatformEvent{Source: by.Source, ActorID: by.UserID, Action: action, AccountID: account, CreatedAt: a.clock.Now().UTC()}
	if detail != nil {
		b, err := json.Marshal(detail)
		if err != nil {
			return fmt.Errorf("platform event detail: %w", err)
		}
		e.Detail = b
	}
	if err := r.AddPlatformEvent(&e); err != nil {
		return fmt.Errorf("platform event: %w", err)
	}
	return nil
}

func hashPassword(p string) (string, error) {
	h, err := bcrypt.GenerateFromPassword([]byte(p), AdminBcryptCost)
	if err != nil {
		return "", fmt.Errorf("hash password: %w", err)
	}
	return string(h), nil
}
