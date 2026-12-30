// Package models veri tabanı tablolarının yapılarını ve şema kurulumunu tanımlar (PC §3).
// Kısıtlar (FK, CHECK, kısmi benzersiz indeks, tetikleyici) schema_extras.go'daki
// idempotent SQL adımında kurulur; GORM etiketleri yalnızca sütun tipini ve NOT NULL'u taşır.
package models

import (
	"time"

	"github.com/google/uuid"
)

// Oturum durumları (PC §4.1).
const (
	StatusLobby         = "lobby"
	StatusQuestionShown = "question_shown"
	// StatusSlideShown sorular arasında ara slayt (görsel/video/başlık) ekranda; cevap yok.
	StatusSlideShown   = "slide_shown"
	StatusAnswering    = "answering"
	StatusPaused       = "paused"
	StatusLocked       = "locked"
	StatusRevealed     = "revealed"
	StatusScoreboard   = "scoreboard"
	StatusStageResults = "stage_results"
	StatusFinished     = "finished"
	StatusAborted      = "aborted"
)

// Canlı büyütme (GameSession.Zoom, PC §3.11).
const (
	ZoomNone  = "none"
	ZoomText  = "text"
	ZoomMedia = "media"
)

// Oyun bitince display görünümü (GameSession.FinalView, PC §3.11).
const (
	FinalCurtain = "curtain" // büyük final adımları (perde → podyum), sırasıyla
	FinalRace    = "race"
	FinalThird   = "third"
	FinalSecond  = "second"
	FinalFirst   = "first"
	FinalPodium  = "podium"
	FinalHardest = "hardest"
	FinalFastest = "fastest"
	FinalStreak  = "streak"
)

// SessionQuestion durumları (PC §3.12).
const (
	SQShown     = "shown"
	SQAnswering = "answering"
	SQLocked    = "locked"
	SQRevealed  = "revealed"
	SQSkipped   = "skipped"
	SQVoided    = "voided"
)

// Cevap modları (PC §4.6).
const (
	ModePlayers = "players"
	ModeHost    = "host"
	ModeBoth    = "both"
)

// Oyun durumları ve giriş modları (PC §3.3).
const (
	GameOpen     = "open"
	GameFinished = "finished"
	JoinOpen     = "open"
	JoinTeams    = "teams"
)

// Host oturumu kökenleri ve bilet türleri (PC §3.15, §3.17).
const (
	OriginAdmin    = "admin"
	OriginPairing  = "pairing"
	TicketDisplay  = "display"
	TicketHostPair = "host_pair"
)

// Etap durumları (PC §3.5).
const (
	StagePending   = "pending"
	StageLive      = "live"
	StageCompleted = "completed"
)

// StageTeam durum ve giriş değerleri (PC §3.7).
const (
	StageTeamActive     = "active"
	StageTeamWithdrawn  = "withdrawn"
	StageTeamAdvanced   = "advanced"
	StageTeamEliminated = "eliminated"
	EntryManual         = "manual"
	EntryAdvanced       = "advanced"
)

// Eşleşme durumları (VersusMatch.Status) ve karar yolları (VersusMatch.DecidedBy), PC §3.8b.
const (
	MatchPending = "pending"
	MatchOpen    = "open"
	MatchClosed  = "closed"
	MatchDecided = "decided"

	DecidedVotes = "votes"
	DecidedCoin  = "coin"
	DecidedHost  = "host"
	DecidedBye   = "bye"
)

// Cevap kaynakları (PC §3.13).
const (
	SourcePlayer = "player"
	SourceHost   = "host"
)

// Puan olayı türleri (PC §3.14).
const (
	ScoreKindAnswer   = "answer"
	ScoreKindManual   = "manual"
	ScoreKindReversal = "reversal"
	ScoreKindCarryIn  = "carry_in"
)

// Aktör türleri.
const (
	ActorSystem = "system"
	ActorHost   = "host"
	ActorAdmin  = "admin"
)

// Hesap işlemi kaynakları ve türleri (PC §3.2a).
const (
	PlatformSourcePanel   = "panel"
	PlatformSourceCommand = "command"
	PlatformSourceLink    = "link"

	PlatformAccountCreated  = "account_created"
	PlatformPasswordReset   = "password_reset"
	PlatformAccountDisabled = "account_disabled"
	PlatformAccountEnabled  = "account_enabled"
	PlatformOwnerSet        = "owner_set"
	PlatformLinkCreated     = "password_link_created"
	PlatformPasswordSet     = "password_set"
	PlatformNameChanged     = "name_changed"
	PlatformOwnNameChanged  = "own_name_changed" // kişi kendi adını değiştirdi; panel işlemi değildir
	PlatformDutyChanged     = "duty_changed"
	PlatformPlanChanged     = "plan_changed"
	PlatformOverrideSet     = "override_set"
	PlatformOverrideRemoved = "override_removed"
	// PlatformDefaultQuotaChanged site ayarıdır; hesap alanında işlemi yapan site sahibi durur.
	PlatformDefaultQuotaChanged = "default_quota_changed"

	// Keşfet işlemleri; hesap quizin sahibidir.
	PlatformQuizRemoved      = "quiz_removed"
	PlatformQuizUnlocked     = "quiz_unlocked"
	PlatformQuizDeleted      = "quiz_deleted"
	PlatformReportsDismissed = "reports_dismissed"
	PlatformShareSuspended   = "share_suspended"
)

// Yalnız bildirim olan türler; öbürleri Platform* işlem adlarıdır. NotifyQuizCopied okunmamış satırda toplanır.
const (
	NotifyOverrideExpired  = "override_expired"
	NotifyQuizCopied       = "quiz_copied"
	NotifyReportReviewed   = "report_reviewed"
	NotifyAccountRequested = "account_requested"
	NotifyFeedbackReceived = "feedback_received"
	NotifyFeedbackResolved = "feedback_resolved"
)

// Hesap görevleri. Site sahibi ayrı bir işarettir (User.IsPlatformOwner).
const (
	DutyMember    = "member"
	DutyModerator = "moderator"
)

// Hesap paketleri; sınırları services/capabilities.go'dadır.
const (
	PlanLimited     = "limited"
	PlanStandard    = "standard"
	PlanTrusted     = "trusted"
	PlanInstitution = "institution"
)

// İstisnayla değişebilen yetkiler. Depolamanın varsayılanı site ayarından, öbürlerininki paketten gelir.
const (
	CapExplore      = "explore"
	CapShare        = "share"
	CapMediaQuotaMB = "media_quota_mb"
	CapOpenGames    = "open_games"
	CapTeamsPerGame = "teams_per_game"
)

// Quizin Keşfet'teki görünürlüğü.
const (
	VisibilityPrivate = "private"
	VisibilityPublic  = "public"
)

// Keşfet'in sabit listeleri. RemovalReasons bildirme ve kaldırmada ortaktır.
var (
	QuizCategories = []string{"history", "science", "music", "film", "sports", "general", "geography", "literature", "math", "technology", "art", "language", "other"}
	QuizAudiences  = []string{"child", "middle_school", "high_school", "adult", "everyone"}
	RemovalReasons = []string{"wrong_info", "inappropriate", "copyright", "personal_info", "spam", "other"}
)

// Duties, Plans ve AccountCapabilities kabul edilen değerlerdir.
var (
	Duties              = []string{DutyMember, DutyModerator}
	Plans               = []string{PlanLimited, PlanStandard, PlanTrusted, PlanInstitution}
	AccountCapabilities = []string{CapExplore, CapShare, CapMediaQuotaMB, CapOpenGames, CapTeamsPerGame}
)

// AccountPlaces hesap isteğinde "nerede kullanacaksınız" cevaplarıdır.
var AccountPlaces = []string{"school", "club", "organization", "personal"}

// FeedbackKinds geri bildirim türleridir.
var FeedbackKinds = []string{"bug", "idea", "other"}

// User yöneticidir (PC §3.2).
type User struct {
	ID               uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()" json:"id"`
	Email            string     `gorm:"type:varchar(254);not null" json:"email"`
	Name             string     `gorm:"type:varchar(80);not null" json:"name"`
	PasswordHash     string     `gorm:"type:varchar(100);not null" json:"-"`
	UILocale         *string    `gorm:"column:ui_locale;type:varchar(5)" json:"ui_locale"`
	TokenVersion     int        `gorm:"not null;default:1" json:"-"`
	FailedLoginCount int        `gorm:"not null;default:0" json:"-"`
	LockedUntil      *time.Time `gorm:"type:timestamptz" json:"-"`
	LastLoginAt      *time.Time `gorm:"type:timestamptz" json:"last_login_at"`
	// DisabledAt doluysa hesap dondurulmuştur: giriş ve JWT reddedilir (S42).
	DisabledAt *time.Time `gorm:"type:timestamptz" json:"-"`
	// IsPlatformOwner site sahibidir; en çok bir hesapta doğrudur, yalnız `seed account set-owner` yazar (S50).
	IsPlatformOwner bool `gorm:"not null;default:false" json:"-"`
	// PasswordPending panelden açılan hesabın sahibi şifresini henüz belirlemedi (S50).
	PasswordPending bool      `gorm:"not null;default:false" json:"-"`
	Duty            string    `gorm:"type:varchar(16);not null;default:member" json:"-"`
	Plan            string    `gorm:"type:varchar(16);not null;default:standard" json:"-"`
	CreatedAt       time.Time `gorm:"type:timestamptz;not null;default:now()" json:"created_at"`
	UpdatedAt       time.Time `gorm:"type:timestamptz;not null;default:now()" json:"updated_at"`
}

// AccountOverride hesabın paketinden ayrılan tek yetkisidir; ExpiresAt doluysa sürelidir. Yetki başına en çok
// bir kalıcı ve bir süreli kayıt durur.
type AccountOverride struct {
	ID         int64      `gorm:"primaryKey"`
	UserID     uuid.UUID  `gorm:"type:uuid;not null"`
	Capability string     `gorm:"type:varchar(16);not null"`
	Value      *int       `gorm:"type:integer"` // anahtarlarda 0/1; NULL yalnız open_games'te: sınırsız
	ExpiresAt  *time.Time `gorm:"type:timestamptz"`
	Reason     *string    `gorm:"type:varchar(200)"`
	CreatedBy  uuid.UUID  `gorm:"type:uuid;not null"`
	CreatedAt  time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// AccountNotification stüdyodaki zilin bir satırıdır; Data türe göre değişir ve işlemi yapanı içermez.
type AccountNotification struct {
	ID        int64      `gorm:"primaryKey"`
	UserID    uuid.UUID  `gorm:"type:uuid;not null"`
	Kind      string     `gorm:"type:varchar(32);not null"`
	Data      JSON       `gorm:"type:jsonb;not null"`
	CreatedAt time.Time  `gorm:"type:timestamptz;not null;default:now()"`
	ReadAt    *time.Time `gorm:"type:timestamptz"`
}

// AccountLink hesabın bekleyen tek şifre belirleme bağlantısıdır (PC §3.2b); kullanılınca satır silinir.
type AccountLink struct {
	UserID    uuid.UUID `gorm:"type:uuid;primaryKey"`
	LinkHash  string    `gorm:"type:varchar(64);not null"`
	ExpiresAt time.Time `gorm:"type:timestamptz;not null"`
}

// AccountRequest bekleyen hesap isteğidir (PC §3.2f); onaylanınca ya da reddedilince satır silinir.
type AccountRequest struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	Name      string    `gorm:"type:varchar(80);not null"`
	Email     string    `gorm:"type:varchar(254);not null"`
	Place     string    `gorm:"type:varchar(16);not null"`
	Note      string    `gorm:"type:varchar(500);not null"`
	Locale    string    `gorm:"type:varchar(5);not null"`
	CreatedAt time.Time `gorm:"type:timestamptz;not null"`
}

// FeedbackMessage stüdyodan ya da host ekranından yazılan geri bildirimdir (PC §3.2g). UserID yazan hesap, host
// ekranında oyunun sahibidir. ResolvedAt boşsa bekliyordur.
type FeedbackMessage struct {
	ID         uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	UserID     uuid.UUID  `gorm:"type:uuid;not null"`
	Kind       string     `gorm:"type:varchar(16);not null"`
	Message    string     `gorm:"type:varchar(2000);not null"`
	Page       string     `gorm:"type:varchar(200);not null"`
	AppVersion string     `gorm:"type:varchar(20);not null"`
	Device     string     `gorm:"type:varchar(60);not null"`
	Error      string     `gorm:"type:varchar(300);not null"`
	CreatedAt  time.Time  `gorm:"type:timestamptz;not null"`
	ResolvedAt *time.Time `gorm:"type:timestamptz"`
}

// AdminSession hatırlanan stüdyo cihazıdır ("Bu cihazda oturumumu açık tut"). TokenVersion hesabınkiyle
// eşleşmeyen satır geçersizdir: şifre sıfırlama ve dondurma bütün cihazları böyle düşürür.
type AdminSession struct {
	ID           uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	UserID       uuid.UUID `gorm:"type:uuid;not null"`
	TokenHash    string    `gorm:"type:varchar(64);not null"`
	TokenVersion int       `gorm:"type:integer;not null"`
	Label        string    `gorm:"type:varchar(60);not null"`
	CreatedAt    time.Time `gorm:"type:timestamptz;not null"`
	LastUsedAt   time.Time `gorm:"type:timestamptz;not null"`
	ExpiresAt    time.Time `gorm:"type:timestamptz;not null"`
}

// PlatformEvent hesap işlemlerinin değişmez kaydıdır (PC §3.2a). Şifre ve bağlantı yazılmaz.
type PlatformEvent struct {
	ID     int64  `gorm:"primaryKey"`
	Source string `gorm:"type:varchar(8);not null"`
	// ActorID yalnız panelden yapılan işlemde doludur.
	ActorID   *uuid.UUID `gorm:"type:uuid"`
	Action    string     `gorm:"type:varchar(24);not null"`
	AccountID uuid.UUID  `gorm:"type:uuid;not null"`
	Detail    JSON       `gorm:"type:jsonb"` // eski ve yeni değer; değeri olmayan işlemde boştur
	CreatedAt time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// SiteSettings site sahibinin yönetimden değiştirdiği ayarlardır: tek satır (ID 1), hiç ayarlanmamışsa satır yoktur.
type SiteSettings struct {
	ID           int16     `gorm:"type:smallint;primaryKey;autoIncrement:false"`
	MediaQuotaMB int       `gorm:"column:media_quota_mb;type:integer;not null"`
	UpdatedAt    time.Time `gorm:"type:timestamptz;not null"`
}

// Quiz içeriktir; durumu yoktur (PC §3.3).
type Quiz struct {
	ID             uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	OwnerID        uuid.UUID     `gorm:"type:uuid;not null"`
	Title          LocalizedText `gorm:"type:jsonb;not null"`
	Description    LocalizedText `gorm:"type:jsonb"`
	ContentLocales StringArray   `gorm:"type:text[];not null;default:'{tr}'"`
	DefaultLocale  string        `gorm:"type:varchar(5);not null;default:tr"`
	AnswerMode     string        `gorm:"type:varchar(8);not null;default:players"`
	// PlayersEnabled DB varsayılanı (true) schema_extras'ta kurulur; GORM default etiketi
	// konmaz, aksi hâlde false değeri yazılamaz (GORM sıfır değeri atlar).
	PlayersEnabled bool `gorm:"not null"`
	// OptionsWithTimer açıksa display'de şıklar süre başlayınca gelir; oyunun oturumlarına varsayılan olur.
	OptionsWithTimer bool `gorm:"not null;default:false"`
	// GrandFinal son sorularda puanları gizler ve kazananı törenle açar. DB varsayılanı (true) PlayersEnabled gibi schema_extras'tadır.
	GrandFinal   bool       `gorm:"not null"`
	ThemeID      *uuid.UUID `gorm:"type:uuid"`
	CoverAssetID *uuid.UUID `gorm:"type:uuid"`
	// IsDemo canlı demonun geçici quiz'idir: listelerde görünmez, oyunuyla birlikte silinir (PC §3.3).
	IsDemo bool `gorm:"not null;default:false"`
	// Paylaşım alanları updated_at'i ilerletmez. SharedAt ilk paylaşımdır ve değişmez; RemovedAt doluysa quiz
	// kilitlidir. RemovedBy sahibine hiçbir yanıtta gitmez.
	Visibility    string     `gorm:"type:varchar(8);not null;default:private"`
	Category      *string    `gorm:"type:varchar(24)"`
	Audience      *string    `gorm:"type:varchar(16)"`
	SharedAt      *time.Time `gorm:"type:timestamptz"`
	RemovedAt     *time.Time `gorm:"type:timestamptz"`
	RemovedBy     *uuid.UUID `gorm:"type:uuid" json:"-"`
	RemovedReason *string    `gorm:"type:varchar(16)"`
	RemovedNote   *string    `gorm:"type:varchar(300)"`
	CreatedAt     time.Time  `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt     time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// QuizCopy Keşfet'ten bir kopyalamadır; eklenme sayısı farklı hesapların sayısıdır. Kopya silinmiş olabileceği için
// ResultQuizID'nin yabancı anahtarı yoktur.
type QuizCopy struct {
	ID            uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	SourceQuizID  uuid.UUID `gorm:"type:uuid;not null"`
	AccountID     uuid.UUID `gorm:"type:uuid;not null"`
	RequestID     uuid.UUID `gorm:"type:uuid;not null"`
	ResultQuizID  uuid.UUID `gorm:"type:uuid;not null"`
	QuestionCount int       `gorm:"not null"`
	MissingMedia  int       `gorm:"not null"`
	ThemeReset    bool      `gorm:"not null"`
	CreatedAt     time.Time `gorm:"type:timestamptz;not null;default:now()"`
}

// QuizReport.Outcome değerleri.
const (
	ReportDismissed = "dismissed"
	ReportRemoved   = "removed"
)

// QuizReport Keşfet'teki bir quiz için hesabın bildirimidir. QuizTitle bildirim anındaki başlıktır. ReporterID yalnız site
// sahibinin listesinde ada çevrilir.
type QuizReport struct {
	ID         uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	QuizID     uuid.UUID     `gorm:"type:uuid;not null"`
	QuizTitle  LocalizedText `gorm:"type:jsonb;not null"`
	ReporterID uuid.UUID     `gorm:"type:uuid;not null"`
	Reason     string        `gorm:"type:varchar(16);not null"`
	Note       *string       `gorm:"type:varchar(300)"`
	CreatedAt  time.Time     `gorm:"type:timestamptz;not null;default:now()"`
	ClosedAt   *time.Time    `gorm:"type:timestamptz"`
	ClosedBy   *uuid.UUID    `gorm:"type:uuid"`
	Outcome    *string       `gorm:"type:varchar(16)"`
}

type Competition struct {
	ID             uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	OwnerID        uuid.UUID     `gorm:"type:uuid;not null"`
	Title          LocalizedText `gorm:"type:jsonb;not null"`
	Description    LocalizedText `gorm:"type:jsonb"`
	ContentLocales StringArray   `gorm:"type:text[];not null;default:'{tr}'"`
	DefaultLocale  string        `gorm:"type:varchar(5);not null;default:tr"`
	AnswerMode     string        `gorm:"type:varchar(8);not null;default:players"`
	// PlayersEnabled DB varsayılanı (true) schema_extras'ta kurulur; GORM default etiketi
	// konmaz, aksi hâlde false değeri yazılamaz (GORM sıfır değeri atlar).
	PlayersEnabled bool `gorm:"not null"`
	// OptionsWithTimer açıksa display'de şıklar süre başlayınca gelir; oyunun oturumlarına varsayılan olur.
	OptionsWithTimer bool `gorm:"not null;default:false"`
	// GrandFinal son sorularda puanları gizler ve kazananı törenle açar. DB varsayılanı (true) PlayersEnabled gibi schema_extras'tadır.
	GrandFinal     bool       `gorm:"not null"`
	ThemeID        *uuid.UUID `gorm:"type:uuid"`
	CoverAssetID   *uuid.UUID `gorm:"type:uuid"`
	TiebreakQuizID *uuid.UUID `gorm:"type:uuid"`
	CreatedAt      time.Time  `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt      time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

type CompetitionStage struct {
	ID            uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	CompetitionID uuid.UUID     `gorm:"type:uuid;not null"`
	Position      int16         `gorm:"type:smallint;not null"`
	QuizID        uuid.UUID     `gorm:"type:uuid;not null"`
	Title         LocalizedText `gorm:"type:jsonb"`
	QuestionCount *int          `gorm:"type:integer"`
	AdvanceCount  *int16        `gorm:"type:smallint"`
	CarryPoints   bool          `gorm:"not null;default:false"`
	AnswerMode    *string       `gorm:"type:varchar(8)"`
	ScoringRule   string        `gorm:"type:varchar(40);not null;default:fixed"`
}

// Game bir quiz veya yarışmanın bir oynatmasıdır (PC §3.3). İçerik açılışta kopyalanır.
type Game struct {
	ID               uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	QuizID           *uuid.UUID    `gorm:"type:uuid"`
	CompetitionID    *uuid.UUID    `gorm:"type:uuid"`
	JoinMode         string        `gorm:"type:varchar(8);not null"`
	Status           string        `gorm:"type:varchar(12);not null;default:open"`
	PIN              *string       `gorm:"column:pin;type:char(6)" json:"-"`
	JoinClosed       bool          `gorm:"not null;default:false"` // açık girişte yeni grup alınmaz (PC §3.6)
	Title            LocalizedText `gorm:"type:jsonb;not null"`
	ContentLocales   StringArray   `gorm:"type:text[];not null"`
	DefaultLocale    string        `gorm:"type:varchar(5);not null"`
	AnswerMode       string        `gorm:"type:varchar(8);not null"`
	PlayersEnabled   bool          `gorm:"not null"`
	OptionsWithTimer bool          `gorm:"not null;default:false"`
	GrandFinal       bool          `gorm:"not null;default:false"` // host set_grand_final ile değiştirir; bütün etaplar için tektir
	ThemeID          *uuid.UUID    `gorm:"type:uuid"`
	IsDemo           bool          `gorm:"not null;default:false"`             // canlı demo: listelerde görünmez, kapanınca silinir (PC §3.3)
	DemoOwnerID      *uuid.UUID    `gorm:"type:uuid"`                          // yalnız başka hesabın quizinden açılan demoda: demoyu açan hesap
	MaxTeams         int16         `gorm:"type:smallint;not null;default:100"` // açılışta hesabın yetkisinden yazılır, sonra değişmez
	StartedAt        time.Time     `gorm:"type:timestamptz;not null"`
	FinishedAt       *time.Time    `gorm:"type:timestamptz"`
	CreatedAt        time.Time     `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt        time.Time     `gorm:"type:timestamptz;not null;default:now()"`
}

// ThemeStyleStamp Sorla'nın kendi görünümüdür (varsayılan tema stili).
const ThemeStyleStamp = "stamp"

// ThemeStyles kabul edilen tema stilleridir; her birinin paketi frontend/src/themes altındadır (DESIGN §4.1).
var ThemeStyles = []string{ThemeStyleStamp, "cyberpunk", "arcade", "studio", "chalk", "space", "minimal"}

// Theme yeniden kullanılabilir temadır (PC §3.4).
type Theme struct {
	ID uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	// OwnerID nil ise sistem temasıdır: herkes seçer, kimse düzenlemez (S42).
	OwnerID    *uuid.UUID `gorm:"type:uuid"`
	Name       string     `gorm:"type:varchar(80);not null"`
	Colors     JSON       `gorm:"type:jsonb;not null"`
	FontFamily string     `gorm:"type:varchar(40);not null;default:system"`
	Style      string     `gorm:"type:varchar(16);not null;default:stamp"`
	CreatedAt  time.Time  `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt  time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// ThemeAsset tema başına tür başına bir medya kaydıdır (PC §3.4).
type ThemeAsset struct {
	ID           uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	ThemeID      uuid.UUID `gorm:"type:uuid;not null"`
	Kind         string    `gorm:"type:varchar(24);not null"`
	MediaAssetID uuid.UUID `gorm:"type:uuid;not null"`
	CreatedAt    time.Time `gorm:"type:timestamptz;not null;default:now()"`
}

// MediaAsset ortak medya kütüphanesi kaydıdır (PC §3.10).
type MediaAsset struct {
	ID           uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	Kind         string    `gorm:"type:varchar(8);not null"`
	Mime         string    `gorm:"type:varchar(40);not null"`
	StorageKey   string    `gorm:"type:varchar(64);not null"`
	SizeBytes    int       `gorm:"not null"`
	SHA256       string    `gorm:"column:sha256;type:char(64);not null"`
	Width        *int      `gorm:"type:integer"`
	Height       *int      `gorm:"type:integer"`
	OriginalName string    `gorm:"type:varchar(120);not null"`
	Label        *string   `gorm:"type:varchar(80)"`
	// OwnerID nil ise sistem medyasıdır (sistem temalarının dosyaları; S42).
	OwnerID   *uuid.UUID `gorm:"type:uuid"`
	CreatedAt time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// GameStage oyunun etabıdır (PC §3.5).
type GameStage struct {
	ID           uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	GameID       uuid.UUID     `gorm:"type:uuid;not null"`
	Position     int16         `gorm:"type:smallint;not null"`
	Title        LocalizedText `gorm:"type:jsonb;not null"`
	AnswerMode   *string       `gorm:"type:varchar(8)"`
	ScoringRule  string        `gorm:"type:varchar(40);not null;default:fixed"`
	AdvanceCount *int16        `gorm:"type:smallint"`
	CarryPoints  bool          `gorm:"not null;default:false"`
	Status       string        `gorm:"type:varchar(12);not null;default:pending"`
	CompletedAt  *time.Time    `gorm:"type:timestamptz"`
	CreatedAt    time.Time     `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt    time.Time     `gorm:"type:timestamptz;not null;default:now()"`
}

// CompetitionTeam hazır grup tanımıdır (PC §3.6).
type CompetitionTeam struct {
	ID                uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	CompetitionID     uuid.UUID     `gorm:"type:uuid;not null"`
	Position          int16         `gorm:"type:smallint;not null"`
	Name              LocalizedText `gorm:"type:jsonb;not null"`
	Color             string        `gorm:"type:varchar(24);not null"`
	Shape             string        `gorm:"type:varchar(16);not null"`
	Fill              string        `gorm:"type:varchar(8);not null;default:solid"`
	LogoAssetID       *uuid.UUID    `gorm:"type:uuid"`
	JoinCode          string        `gorm:"type:char(8);not null" json:"-"`
	JoinCodeRotatedAt time.Time     `gorm:"type:timestamptz;not null;default:now()"`
	CreatedAt         time.Time     `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt         time.Time     `gorm:"type:timestamptz;not null;default:now()"`
}

// GameTeam bir oyundaki gruptur (PC §3.6).
type GameTeam struct {
	ID                uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	GameID            uuid.UUID     `gorm:"type:uuid;not null"`
	CompetitionTeamID *uuid.UUID    `gorm:"type:uuid"`
	Name              LocalizedText `gorm:"type:jsonb;not null"`
	NameKey           *string       `gorm:"type:varchar(24)"`
	Color             string        `gorm:"type:varchar(24);not null"`
	Shape             string        `gorm:"type:varchar(16);not null"`
	Fill              string        `gorm:"type:varchar(8);not null;default:solid"`
	LogoAssetID       *uuid.UUID    `gorm:"type:uuid"`
	CreatedAt         time.Time     `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt         time.Time     `gorm:"type:timestamptz;not null;default:now()"`
}

// StageTeam grubun bir etaptaki kaydıdır (PC §3.7).
type StageTeam struct {
	ID          uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	StageID     uuid.UUID  `gorm:"type:uuid;not null"`
	TeamID      uuid.UUID  `gorm:"type:uuid;not null"`
	Position    int16      `gorm:"type:smallint;not null"`
	Status      string     `gorm:"type:varchar(12);not null;default:active"`
	Entry       string     `gorm:"type:varchar(12);not null;default:manual"`
	FinalRank   *int16     `gorm:"type:smallint"`
	WithdrawnAt *time.Time `gorm:"type:timestamptz"`
	// WithdrawReason ve WithdrawnBy çekilmenin kalıcı denetim izidir (PC §3.7, §8.4).
	WithdrawReason *string   `gorm:"type:varchar(200)"`
	WithdrawnBy    *string   `gorm:"type:varchar(8)"`
	CreatedAt      time.Time `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt      time.Time `gorm:"type:timestamptz;not null;default:now()"`
}

// Question sorudur (PC §3.8).
type Question struct {
	ID       uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	QuizID   uuid.UUID `gorm:"type:uuid;not null"`
	Position int16     `gorm:"type:smallint;not null"`
	Type     string    `gorm:"type:varchar(20);not null;default:multiple_choice"`
	// CorrectValue yalnız değer tahmini (numeric) sorusunda dolu: doğru sayı (ondalık olabilir).
	CorrectValue *float64      `gorm:"type:double precision"`
	Text         LocalizedText `gorm:"type:jsonb;not null"`
	Passage      LocalizedText `gorm:"type:jsonb"`
	Explanation  LocalizedText `gorm:"type:jsonb" json:"-"`
	TimeLimitSec int16         `gorm:"type:smallint;not null;default:20"`
	Points       int           `gorm:"not null;default:10"`
	// ShuffleEntries ve LiveTally yalnız versus'ta anlamlıdır (PC §3.8b).
	ShuffleEntries bool       `gorm:"not null;default:false"`
	LiveTally      bool       `gorm:"not null;default:false"`
	AnswerMode     *string    `gorm:"type:varchar(8)"`
	AudioAssetID   *uuid.UUID `gorm:"type:uuid"`
	ImageAssetID   *uuid.UUID `gorm:"type:uuid"`
	// ImageLayout display'de görselin (ya da videonun) yeri: side (sorunun yanında) | below (soru üstte, medya altta).
	ImageLayout string `gorm:"type:varchar(8);not null;default:side"`
	// TextSize display'de soru cümlesinin başlangıç boyutu: normal | large | huge.
	TextSize string `gorm:"type:varchar(8);not null;default:normal"`
	// Font display'de sorunun yazı tipi: theme (temanınki) ya da hazır tiplerden biri (DESIGN §3.2).
	Font string `gorm:"type:varchar(16);not null;default:theme"`
	// ThemeID sorunun kendi teması; NULL = quiz'in teması. Yalnız SetQuestionValues yazar.
	ThemeID *uuid.UUID `gorm:"type:uuid"`
	// VideoID YouTube video kimliği (11 karakter); görselle birlikte olamaz.
	VideoID       *string `gorm:"type:varchar(11)"`
	VideoStartSec *int    `gorm:"type:integer"`
	VideoEndSec   *int    `gorm:"type:integer"`
	VideoAutoplay bool    `gorm:"not null;default:false"`
	// AudioStartSec/AudioEndSec yalnız soru sesinin aralığıdır; AudioManual true ise sesi (şık sesleri dahil) host başlatır.
	AudioStartSec *int      `gorm:"type:integer"`
	AudioEndSec   *int      `gorm:"type:integer"`
	AudioManual   bool      `gorm:"not null;default:false"`
	CreatedAt     time.Time `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt     time.Time `gorm:"type:timestamptz;not null;default:now()"`
	// Entries versus girişleridir; sütun değildir, repository.LoadEntries doldurur.
	Entries []QuestionEntry `gorm:"-"`
}

// EntryContent "O mu bu mu" girişinin içeriğidir (stüdyo ve oyun kopyasında ortak, PC §3.8b).
type EntryContent struct {
	Position     int16         `gorm:"type:smallint;not null"`
	Text         LocalizedText `gorm:"type:jsonb;not null"`
	ImageAssetID *uuid.UUID    `gorm:"type:uuid"`
}

// QuestionEntry versus sorusunun girişidir.
type QuestionEntry struct {
	ID           uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	QuestionID   uuid.UUID `gorm:"type:uuid;not null"`
	EntryContent `gorm:"embedded"`
}

// GameEntry girişin oyundaki kopyasıdır; kimliği yeni ve rastgeledir.
type GameEntry struct {
	ID             uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	GameQuestionID uuid.UUID `gorm:"type:uuid;not null"`
	EntryContent   `gorm:"embedded"`
}

// VersusMatch tek eleme tablosunun bir eşleşmesidir. Bay'de EntryBID boştur; sonraki turların
// girişleri önceki eşleşmeler sonuçlandıkça dolar.
type VersusMatch struct {
	ID            uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	SQID          uuid.UUID  `gorm:"column:sq_id;type:uuid;not null"`
	Round         int16      `gorm:"type:smallint;not null"`
	Slot          int16      `gorm:"type:smallint;not null"`
	EntryAID      *uuid.UUID `gorm:"column:entry_a_id;type:uuid"`
	EntryBID      *uuid.UUID `gorm:"column:entry_b_id;type:uuid"`
	WinnerEntryID *uuid.UUID `gorm:"type:uuid"`
	DecidedBy     *string    `gorm:"type:varchar(8)"`
	Status        string     `gorm:"type:varchar(8);not null;default:pending"`
	OpenedAt      *time.Time `gorm:"type:timestamptz"`
	ClosedAt      *time.Time `gorm:"type:timestamptz"`
	RevoteUsed    bool       `gorm:"not null;default:false"`
}

// TableName GORM tablo adı.
func (VersusMatch) TableName() string { return "versus_matches" }

// VersusVote bir grubun bir eşleşmedeki oyudur; silinmez, VoidedAt ile geçersiz sayılır.
type VersusVote struct {
	ID         uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	MatchID    uuid.UUID  `gorm:"type:uuid;not null"`
	TeamID     uuid.UUID  `gorm:"type:uuid;not null"`
	EntryID    uuid.UUID  `gorm:"type:uuid;not null"`
	Source     string     `gorm:"type:varchar(8);not null"`
	RequestID  uuid.UUID  `gorm:"type:uuid;not null"`
	AcceptedAt time.Time  `gorm:"type:timestamptz;not null"`
	VoidedAt   *time.Time `gorm:"type:timestamptz"`
}

// Option şıktır (PC §3.9). IsCorrect JSON'a asla doğrudan çıkmaz (PC §5).
type Option struct {
	ID            uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	QuestionID    uuid.UUID     `gorm:"type:uuid;not null"`
	Position      int16         `gorm:"type:smallint;not null"`
	Text          LocalizedText `gorm:"type:jsonb;not null"`
	IsCorrect     bool          `gorm:"not null;default:false" json:"-"`
	AudioAssetID  *uuid.UUID    `gorm:"type:uuid"`
	AudioStartSec *int          `gorm:"type:integer"`
	AudioEndSec   *int          `gorm:"type:integer"`
	CreatedAt     time.Time     `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt     time.Time     `gorm:"type:timestamptz;not null;default:now()"`
}

// GameQuestion oyundaki soru kopyasıdır (PC §3.8); açılıştan sonra içerik değişmez.
type GameQuestion struct {
	ID               uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	GameID           uuid.UUID     `gorm:"type:uuid;not null"`
	StageID          *uuid.UUID    `gorm:"type:uuid"` // NULL ⇔ eşitlik havuzu sorusu (PC §3.8)
	Position         int16         `gorm:"type:smallint;not null"`
	SourceQuestionID *uuid.UUID    `gorm:"type:uuid"`
	Type             string        `gorm:"type:varchar(20);not null;default:multiple_choice"`
	CorrectValue     *float64      `gorm:"type:double precision"` // numeric; rekey günceller
	Text             LocalizedText `gorm:"type:jsonb;not null"`
	Passage          LocalizedText `gorm:"type:jsonb"`
	Explanation      LocalizedText `gorm:"type:jsonb" json:"-"`
	TimeLimitSec     int16         `gorm:"type:smallint;not null;default:20"`
	Points           int           `gorm:"not null;default:10"`
	ShuffleEntries   bool          `gorm:"not null;default:false"`
	LiveTally        bool          `gorm:"not null;default:false"`
	AnswerMode       *string       `gorm:"type:varchar(8)"`
	AudioAssetID     *uuid.UUID    `gorm:"type:uuid"`
	ImageAssetID     *uuid.UUID    `gorm:"type:uuid"`
	ImageLayout      string        `gorm:"type:varchar(8);not null;default:side"`
	TextSize         string        `gorm:"type:varchar(8);not null;default:normal"`
	Font             string        `gorm:"type:varchar(16);not null;default:theme"`
	ThemeID          *uuid.UUID    `gorm:"type:uuid"` // NULL = oyunun teması; yarışmada hep NULL
	VideoID          *string       `gorm:"type:varchar(11)"`
	VideoStartSec    *int          `gorm:"type:integer"`
	VideoEndSec      *int          `gorm:"type:integer"`
	VideoAutoplay    bool          `gorm:"not null;default:false"`
	AudioStartSec    *int          `gorm:"type:integer"`
	AudioEndSec      *int          `gorm:"type:integer"`
	AudioManual      bool          `gorm:"not null;default:false"`
	CreatedAt        time.Time     `gorm:"type:timestamptz;not null;default:now()"`
}

// GameOption oyundaki şık kopyasıdır (PC §3.9); kimliği yeni ve rastgeledir.
type GameOption struct {
	ID             uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	GameQuestionID uuid.UUID     `gorm:"type:uuid;not null"`
	Position       int16         `gorm:"type:smallint;not null"`
	Text           LocalizedText `gorm:"type:jsonb;not null"`
	IsCorrect      bool          `gorm:"not null;default:false" json:"-"`
	AudioAssetID   *uuid.UUID    `gorm:"type:uuid"`
	AudioStartSec  *int          `gorm:"type:integer"`
	AudioEndSec    *int          `gorm:"type:integer"`
	CreatedAt      time.Time     `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt      time.Time     `gorm:"type:timestamptz;not null;default:now()"`
}

// GameSession bir etabın canlı oynanışı ve oyun durumunun tek kaynağıdır (PC §3.11).
type GameSession struct {
	ID      uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	GameID  uuid.UUID `gorm:"type:uuid;not null"`
	StageID uuid.UUID `gorm:"type:uuid;not null"`
	Status  string    `gorm:"type:varchar(16);not null;default:lobby"`
	// Version yalnızca host'un iyimser kilidi (from_version) içindir: durum geçişleri, ayar
	// eylemleri ve puan olayı yazan işlemler artırır; cevap kabulü ve host cevap girişi artırmaz.
	Version int64 `gorm:"not null;default:1"`
	// Rev her başarılı değişiklikte artar (cevaplar dahil): SSE olay kimliği ve görünüm tazeliği.
	Rev         int64      `gorm:"not null;default:1"`
	CurrentSQID *uuid.UUID `gorm:"column:current_sq_id;type:uuid"`
	// CurrentMatchID geçerli soru versus ise oylanan eşleşme, değilse NULL.
	CurrentMatchID *uuid.UUID `gorm:"column:current_match_id;type:uuid"`
	// CurrentSlideID yalnız slide_shown iken dolu: ekrandaki ara slayt. CurrentSQID bu sırada son
	// gösterilen soruda kalır (sıradaki öğe ondan hesaplanır).
	CurrentSlideID *uuid.UUID `gorm:"column:current_slide_id;type:uuid"`
	ContentLocale  string     `gorm:"type:varchar(5);not null"`
	PlayersEnabled bool       `gorm:"not null"`
	// OptionsWithTimer: question_shown'da şıklar display'e gitmez, süre başlayınca gelir; host set_options_with_timer ile değiştirir.
	OptionsWithTimer bool `gorm:"not null;default:false"`
	// VideoPlaying ekrandaki sorunun ya da ara slaydın videosu oynuyor mu; show_question/show_slide
	// öğenin otomatik oynatma ayarıyla kurar, host set_video_playing ile değiştirir.
	VideoPlaying bool `gorm:"not null;default:false"`
	// AudioPlaying ekrandaki sorunun sesi çalıyor mu; show_question kurar, host set_audio_playing ile değiştirir.
	AudioPlaying bool `gorm:"not null;default:false"`
	// AudioTrack çalan ses: NULL = soru, sonra şıklar sırayla; 0 = soru; 1-6 = şık (konum + 1).
	AudioTrack *int16 `gorm:"type:smallint"`
	// Zoom display'de büyütülen parça: none | text | media; soru/slayt açılınca none, host set_zoom ile değiştirir.
	Zoom string `gorm:"type:varchar(8);not null;default:none"`
	// FinalView oyun bitince display'deki görünüm: büyük final adımı, podium ya da özet bulgusu; host set_final_view ile değiştirir.
	FinalView string `gorm:"type:varchar(8);not null;default:podium"`
	// ScoresClosedAt puanların salona kapandığı andır (büyük final): ilk kapalı sorunun açılışı. Bir kez yazılır, puan yarışı burada durur.
	ScoresClosedAt       *time.Time `gorm:"type:timestamptz"`
	AnswersOpenAt        *time.Time `gorm:"type:timestamptz"`
	DeadlineAt           *time.Time `gorm:"type:timestamptz"`
	PausedRemainingMS    *int       `gorm:"column:paused_remaining_ms;type:integer"`
	TieResolution        JSON       `gorm:"type:jsonb"`
	StartedAt            time.Time  `gorm:"type:timestamptz;not null;default:now()"`
	EndedAt              *time.Time `gorm:"type:timestamptz"`
	CreatedByHostSession *uuid.UUID `gorm:"column:created_by_host_session;type:uuid"`
	CreatedAt            time.Time  `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt            time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// IsTerminal oturumun son durumda olup olmadığını döner.
func (s GameSession) IsTerminal() bool {
	return s.Status == StatusFinished || s.Status == StatusAborted
}

// SlideContent ara slaydın içeriğidir (quiz ve oyun kopyasında ortak): isteğe bağlı başlık ve
// görsel ya da YouTube videosu (ikisi birlikte olmaz). En az biri dolu olmalıdır.
type SlideContent struct {
	Title         LocalizedText `gorm:"type:jsonb"`
	ImageAssetID  *uuid.UUID    `gorm:"type:uuid"`
	VideoID       *string       `gorm:"type:varchar(11)"`
	VideoStartSec *int          `gorm:"type:integer"`
	VideoEndSec   *int          `gorm:"type:integer"`
	VideoAutoplay bool          `gorm:"not null;default:false"`
	ThemeID       *uuid.UUID    `gorm:"type:uuid"` // nil: quiz'in/oyunun teması
}

// QuizSlide sorular arasına giren ara slayttır. AfterQuestionID NULL: ilk sorudan önce.
// Aynı sorunun arkasındaki slaytlar Position sırasıyla gösterilir; soru taşınınca slayt onunla gider.
type QuizSlide struct {
	ID              uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	QuizID          uuid.UUID  `gorm:"type:uuid;not null"`
	AfterQuestionID *uuid.UUID `gorm:"type:uuid"`
	Position        int16      `gorm:"type:smallint;not null;default:0"`
	SlideContent    `gorm:"embedded"`
	CreatedAt       time.Time `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt       time.Time `gorm:"type:timestamptz;not null;default:now()"`
}

// GameSlide oyundaki ara slayt kopyasıdır; etabına göre dondurulur. AfterGameQuestionID NULL: etabın başı.
type GameSlide struct {
	ID                  uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	GameID              uuid.UUID  `gorm:"type:uuid;not null"`
	StageID             uuid.UUID  `gorm:"type:uuid;not null"`
	AfterGameQuestionID *uuid.UUID `gorm:"type:uuid"`
	Position            int16      `gorm:"type:smallint;not null;default:0"`
	SlideContent        `gorm:"embedded"`
	CreatedAt           time.Time `gorm:"type:timestamptz;not null;default:now()"`
}

// SessionSlide oturumda gösterilmiş ara slayttır (sıradaki öğe hesabı için).
type SessionSlide struct {
	SessionID   uuid.UUID `gorm:"type:uuid;primaryKey"`
	GameSlideID uuid.UUID `gorm:"type:uuid;primaryKey"`
	ShownAt     time.Time `gorm:"type:timestamptz;not null"`
}

// SessionQuestion bir sorunun oturumdaki oynanış kaydıdır (PC §3.12).
type SessionQuestion struct {
	ID             uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	SessionID      uuid.UUID `gorm:"type:uuid;not null"`
	GameQuestionID uuid.UUID `gorm:"type:uuid;not null"`
	Ordinal        int16     `gorm:"type:smallint;not null"`
	Status         string    `gorm:"type:varchar(12);not null"`
	AnswerMode     string    `gorm:"type:varchar(8);not null"`
	Points         int       `gorm:"not null"`
	// CorrectOptionID ilk doğru şıktır; değer tahmini sorusunda NULL (doğru değer GameQuestion'dadır).
	CorrectOptionID   *uuid.UUID `gorm:"type:uuid" json:"-"`
	ScoringRule       string     `gorm:"type:varchar(40);not null"`
	ShownAt           time.Time  `gorm:"type:timestamptz;not null"`
	FirstOpenedAt     *time.Time `gorm:"type:timestamptz"`
	ClosedAt          *time.Time `gorm:"type:timestamptz"`
	RevealedAt        *time.Time `gorm:"type:timestamptz"`
	ScoringGeneration int16      `gorm:"type:smallint;not null;default:0"`
	// TiebreakTeamIDs dolu ⇔ eşitlik turu sorusu; yalnız bu gruplar cevap verir (PC §3.12).
	TiebreakTeamIDs StringArray `gorm:"type:uuid[]"`
}

// TableName GORM tablo adı.
func (SessionQuestion) TableName() string { return "session_questions" }

// Answer bir grubun bir sorudaki cevabıdır (PC §3.13).
type Answer struct {
	ID        uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	SessionID uuid.UUID `gorm:"type:uuid;not null"`
	SQID      uuid.UUID `gorm:"column:sq_id;type:uuid;not null"`
	TeamID    uuid.UUID `gorm:"type:uuid;not null"`
	// OptionID şıklı sorularda, NumericValue değer tahmininde doludur (biri ve yalnız biri).
	OptionID            *uuid.UUID `gorm:"type:uuid"`
	NumericValue        *float64   `gorm:"type:double precision"`
	Source              string     `gorm:"type:varchar(8);not null"`
	PlayerDeviceID      *uuid.UUID `gorm:"type:uuid"`
	HostSessionID       *uuid.UUID `gorm:"type:uuid"`
	AcceptedAt          time.Time  `gorm:"type:timestamptz;not null"`
	ResponseMS          *int       `gorm:"column:response_ms;type:integer"`
	RequestID           uuid.UUID  `gorm:"type:uuid;not null"`
	VoidedAt            *time.Time `gorm:"type:timestamptz"`
	VoidedByHostSession *uuid.UUID `gorm:"column:voided_by_host_session;type:uuid"`
	VoidReason          *string    `gorm:"type:varchar(200)"`
	CreatedAt           time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// ScoreEvent değişmez puan log'u satırıdır (PC §3.14). updated_at yoktur.
// Seq sütunu (BIGSERIAL) schema_extras'ta eklenir; GORM yalnızca okur.
type ScoreEvent struct {
	ID              uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	Seq             int64      `gorm:"->;-:migration"`
	SessionID       uuid.UUID  `gorm:"type:uuid;not null"`
	StageID         uuid.UUID  `gorm:"type:uuid;not null"`
	TeamID          uuid.UUID  `gorm:"type:uuid;not null"`
	SQID            *uuid.UUID `gorm:"column:sq_id;type:uuid"`
	Kind            string     `gorm:"type:varchar(16);not null"`
	Delta           int        `gorm:"not null"`
	ReversesEventID *uuid.UUID `gorm:"type:uuid"`
	RuleID          *string    `gorm:"type:varchar(40)"`
	IdempotencyKey  string     `gorm:"type:varchar(120);not null"`
	Reason          *string    `gorm:"type:varchar(200)"`
	ActorType       string     `gorm:"type:varchar(8);not null"`
	ActorID         *uuid.UUID `gorm:"type:uuid"`
	CreatedAt       time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// HostSession host oturumudur (PC §3.15): admin JWT'siyle ya da eşleştirme biletiyle açılır.
type HostSession struct {
	ID         uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	GameID     uuid.UUID  `gorm:"type:uuid;not null"`
	TokenHash  string     `gorm:"type:char(64);not null" json:"-"`
	Label      *string    `gorm:"type:varchar(60)"`
	Origin     string     `gorm:"type:varchar(8);not null"`
	ExpiresAt  time.Time  `gorm:"type:timestamptz;not null"`
	LastSeenAt time.Time  `gorm:"type:timestamptz;not null"`
	RevokedAt  *time.Time `gorm:"type:timestamptz"`
	IP         *string    `gorm:"column:ip;type:varchar(64)"`
	UserAgent  *string    `gorm:"type:varchar(200)"`
	// PairedBy bu telefonu eşleştiren host oturumudur; admin'in açtığında NULL.
	PairedBy *uuid.UUID `gorm:"type:uuid"`
	// StartedAt eşleştirme zincirinin başıdır: 48 saatlik mutlak süre buradan sayılır.
	StartedAt time.Time `gorm:"type:timestamptz;not null;default:now()"`
	CreatedAt time.Time `gorm:"type:timestamptz;not null;default:now()"`
}

// PlayerDevice bir grubun bağlı cihazıdır (PC §3.16).
type PlayerDevice struct {
	ID         uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	TeamID     uuid.UUID  `gorm:"type:uuid;not null"`
	GameID     uuid.UUID  `gorm:"type:uuid;not null"`
	TokenHash  string     `gorm:"type:char(64);not null" json:"-"`
	Label      *string    `gorm:"type:varchar(40)"`
	LastSeenAt time.Time  `gorm:"type:timestamptz;not null"`
	RevokedAt  *time.Time `gorm:"type:timestamptz"`
	CreatedAt  time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// AccessTicket host oturumundan türetilen tek kullanımlık bilettir (PC §3.17).
type AccessTicket struct {
	ID                   uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	Kind                 string    `gorm:"type:varchar(12);not null"`
	GameID               uuid.UUID `gorm:"type:uuid;not null"`
	TicketHash           string    `gorm:"type:char(64);not null" json:"-"`
	CreatedByHostSession uuid.UUID `gorm:"column:created_by_host_session;type:uuid;not null"`
	// Label display biletinde açılacak display oturumunun adıdır (host "Ekranı aç" isteğinden).
	Label     *string    `gorm:"type:varchar(60)"`
	ExpiresAt time.Time  `gorm:"type:timestamptz;not null"`
	UsedAt    *time.Time `gorm:"type:timestamptz"`
	CreatedAt time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// DisplaySession bir display penceresinin oturumudur (PC §3.17).
type DisplaySession struct {
	ID                   uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	GameID               uuid.UUID  `gorm:"type:uuid;not null"`
	TokenHash            string     `gorm:"type:char(64);not null" json:"-"`
	Label                *string    `gorm:"type:varchar(60)"`
	CreatedByHostSession *uuid.UUID `gorm:"column:created_by_host_session;type:uuid"`
	LastSeenAt           *time.Time `gorm:"type:timestamptz"`
	RevokedAt            *time.Time `gorm:"type:timestamptz"`
	CreatedAt            time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// SessionTransition yalnızca eklenen geçiş log'u ve idempotency kaydıdır (PC §3.18).
type SessionTransition struct {
	ID           uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	SessionID    uuid.UUID  `gorm:"type:uuid;not null"`
	VersionAfter int64      `gorm:"not null"`
	Action       string     `gorm:"type:varchar(24);not null"`
	FromStatus   string     `gorm:"type:varchar(16);not null"`
	ToStatus     string     `gorm:"type:varchar(16);not null"`
	Params       JSON       `gorm:"type:jsonb"`
	ActorType    *string    `gorm:"type:varchar(8)"`
	ActorID      *uuid.UUID `gorm:"type:uuid"`
	RequestID    *uuid.UUID `gorm:"type:uuid"`
	CreatedAt    time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// All AutoMigrate sırasıyla tüm modelleri döner.
func All() []any {
	return []any{
		&User{}, &MediaAsset{}, &Theme{}, &ThemeAsset{}, &Quiz{}, &Question{}, &Option{}, &CompetitionTeam{},
		&Competition{}, &CompetitionStage{},
		&Game{}, &GameStage{}, &GameTeam{}, &StageTeam{}, &GameQuestion{}, &GameOption{},
		&HostSession{}, &GameSession{}, &SessionQuestion{}, &Answer{}, &ScoreEvent{}, &PlayerDevice{},
		&AccessTicket{}, &DisplaySession{}, &SessionTransition{}, &QuizSlide{}, &GameSlide{}, &SessionSlide{},
		&QuestionEntry{}, &GameEntry{}, &VersusMatch{}, &VersusVote{},
		&PlatformEvent{}, &AccountLink{}, &AccountOverride{}, &AccountNotification{}, &QuizCopy{}, &QuizReport{},
		&SiteSettings{}, &AdminSession{}, &AccountRequest{}, &FeedbackMessage{},
	}
}
