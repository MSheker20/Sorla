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
	StatusAnswering     = "answering"
	StatusPaused        = "paused"
	StatusLocked        = "locked"
	StatusRevealed      = "revealed"
	StatusScoreboard    = "scoreboard"
	StatusStageResults  = "stage_results"
	StatusFinished      = "finished"
	StatusAborted       = "aborted"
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

// Yarışma durumları (PC §3.3).
const (
	CompetitionDraft    = "draft"
	CompetitionReady    = "ready"
	CompetitionLive     = "live"
	CompetitionFinished = "finished"
	CompetitionArchived = "archived"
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
	CreatedAt        time.Time  `gorm:"type:timestamptz;not null;default:now()" json:"created_at"`
	UpdatedAt        time.Time  `gorm:"type:timestamptz;not null;default:now()" json:"updated_at"`
}

// Competition yarışmadır (PC §3.3).
type Competition struct {
	ID             uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	Title          LocalizedText `gorm:"type:jsonb;not null"`
	Description    LocalizedText `gorm:"type:jsonb"`
	Status         string        `gorm:"type:varchar(16);not null;default:draft"`
	ContentLocales StringArray   `gorm:"type:text[];not null;default:'{tr}'"`
	DefaultLocale  string        `gorm:"type:varchar(5);not null;default:tr"`
	AnswerMode     string        `gorm:"type:varchar(8);not null;default:players"`
	// PlayersEnabled DB varsayılanı (true) schema_extras'ta kurulur; GORM default etiketi
	// konmaz, aksi hâlde false değeri yazılamaz (GORM sıfır değeri atlar).
	PlayersEnabled     bool       `gorm:"not null"`
	ThemeID            *uuid.UUID `gorm:"type:uuid"`
	HostPINHash        *string    `gorm:"column:host_pin_hash;type:varchar(100)" json:"-"`
	HostPINSetAt       *time.Time `gorm:"column:host_pin_set_at;type:timestamptz"`
	HostPINFailedCount int        `gorm:"column:host_pin_failed_count;not null;default:0"`
	HostPINLockedUntil *time.Time `gorm:"column:host_pin_locked_until;type:timestamptz"`
	CreatedBy          *uuid.UUID `gorm:"type:uuid"`
	CreatedAt          time.Time  `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt          time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// Theme yeniden kullanılabilir temadır (PC §3.4).
type Theme struct {
	ID         uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	Name       string    `gorm:"type:varchar(80);not null"`
	Colors     JSON      `gorm:"type:jsonb;not null"`
	FontFamily string    `gorm:"type:varchar(40);not null;default:system"`
	CreatedAt  time.Time `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt  time.Time `gorm:"type:timestamptz;not null;default:now()"`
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
	ID           uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	Kind         string     `gorm:"type:varchar(8);not null"`
	Mime         string     `gorm:"type:varchar(40);not null"`
	StorageKey   string     `gorm:"type:varchar(64);not null"`
	SizeBytes    int        `gorm:"not null"`
	SHA256       string     `gorm:"column:sha256;type:char(64);not null"`
	Width        *int       `gorm:"type:integer"`
	Height       *int       `gorm:"type:integer"`
	OriginalName string     `gorm:"type:varchar(120);not null"`
	Label        *string    `gorm:"type:varchar(80)"`
	UploadedBy   *uuid.UUID `gorm:"type:uuid"`
	CreatedAt    time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// Stage etaptır (PC §3.5).
type Stage struct {
	ID            uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	CompetitionID uuid.UUID     `gorm:"type:uuid;not null"`
	Position      int16         `gorm:"type:smallint;not null"`
	Title         LocalizedText `gorm:"type:jsonb;not null"`
	AnswerMode    *string       `gorm:"type:varchar(8)"`
	ScoringRule   string        `gorm:"type:varchar(40);not null;default:fixed"`
	AdvanceCount  *int16        `gorm:"type:smallint"`
	CarryPoints   bool          `gorm:"not null;default:false"`
	Status        string        `gorm:"type:varchar(12);not null;default:pending"`
	CompletedAt   *time.Time    `gorm:"type:timestamptz"`
	CreatedAt     time.Time     `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt     time.Time     `gorm:"type:timestamptz;not null;default:now()"`
}

// Team gruptur (PC §3.6).
type Team struct {
	ID                uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	CompetitionID     uuid.UUID     `gorm:"type:uuid;not null"`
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
	ID           uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	StageID      uuid.UUID     `gorm:"type:uuid;not null"`
	Position     int16         `gorm:"type:smallint;not null"`
	Type         string        `gorm:"type:varchar(20);not null;default:multiple_choice"`
	Text         LocalizedText `gorm:"type:jsonb;not null"`
	Passage      LocalizedText `gorm:"type:jsonb"`
	Explanation  LocalizedText `gorm:"type:jsonb" json:"-"`
	TimeLimitSec int16         `gorm:"type:smallint;not null;default:20"`
	Points       int           `gorm:"not null;default:10"`
	AnswerMode   *string       `gorm:"type:varchar(8)"`
	AudioAssetID *uuid.UUID    `gorm:"type:uuid"`
	ImageAssetID *uuid.UUID    `gorm:"type:uuid"`
	CreatedAt    time.Time     `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt    time.Time     `gorm:"type:timestamptz;not null;default:now()"`
}

// Option şıktır (PC §3.9). IsCorrect JSON'a asla doğrudan çıkmaz (PC §5).
type Option struct {
	ID           uuid.UUID     `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	QuestionID   uuid.UUID     `gorm:"type:uuid;not null"`
	Position     int16         `gorm:"type:smallint;not null"`
	Text         LocalizedText `gorm:"type:jsonb;not null"`
	IsCorrect    bool          `gorm:"not null;default:false" json:"-"`
	AudioAssetID *uuid.UUID    `gorm:"type:uuid"`
	CreatedAt    time.Time     `gorm:"type:timestamptz;not null;default:now()"`
	UpdatedAt    time.Time     `gorm:"type:timestamptz;not null;default:now()"`
}

// GameSession bir etabın canlı oynanışı ve oyun durumunun tek kaynağıdır (PC §3.11).
type GameSession struct {
	ID            uuid.UUID `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	CompetitionID uuid.UUID `gorm:"type:uuid;not null"`
	StageID       uuid.UUID `gorm:"type:uuid;not null"`
	Status        string    `gorm:"type:varchar(16);not null;default:lobby"`
	// Version yalnızca host'un iyimser kilidi (from_version) içindir: durum geçişleri, ayar
	// eylemleri ve puan olayı yazan işlemler artırır; cevap kabulü ve host cevap girişi artırmaz.
	Version int64 `gorm:"not null;default:1"`
	// Rev her başarılı değişiklikte artar (cevaplar dahil): SSE olay kimliği ve görünüm tazeliği.
	Rev                  int64      `gorm:"not null;default:1"`
	CurrentSQID          *uuid.UUID `gorm:"column:current_sq_id;type:uuid"`
	ContentLocale        string     `gorm:"type:varchar(5);not null"`
	PlayersEnabled       bool       `gorm:"not null"`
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

// SessionQuestion bir sorunun oturumdaki oynanış kaydıdır (PC §3.12).
type SessionQuestion struct {
	ID                uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	SessionID         uuid.UUID  `gorm:"type:uuid;not null"`
	QuestionID        uuid.UUID  `gorm:"type:uuid;not null"`
	Ordinal           int16      `gorm:"type:smallint;not null"`
	Status            string     `gorm:"type:varchar(12);not null"`
	AnswerMode        string     `gorm:"type:varchar(8);not null"`
	Points            int        `gorm:"not null"`
	CorrectOptionID   uuid.UUID  `gorm:"type:uuid;not null" json:"-"`
	ScoringRule       string     `gorm:"type:varchar(40);not null"`
	ShownAt           time.Time  `gorm:"type:timestamptz;not null"`
	FirstOpenedAt     *time.Time `gorm:"type:timestamptz"`
	ClosedAt          *time.Time `gorm:"type:timestamptz"`
	RevealedAt        *time.Time `gorm:"type:timestamptz"`
	ScoringGeneration int16      `gorm:"type:smallint;not null;default:0"`
}

// TableName GORM tablo adı.
func (SessionQuestion) TableName() string { return "session_questions" }

// Answer bir grubun bir sorudaki cevabıdır (PC §3.13).
type Answer struct {
	ID                  uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	SessionID           uuid.UUID  `gorm:"type:uuid;not null"`
	SQID                uuid.UUID  `gorm:"column:sq_id;type:uuid;not null"`
	TeamID              uuid.UUID  `gorm:"type:uuid;not null"`
	OptionID            uuid.UUID  `gorm:"type:uuid;not null"`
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

// HostPINAttempt (yarışma, istemci anahtarı) başına ardışık hatalı PIN sayacı ve kilididir (PC §9.3).
// ClientKey IPv4 adresi ya da IPv6 /64 önekidir (pkg/netkey).
type HostPINAttempt struct {
	CompetitionID uuid.UUID  `gorm:"type:uuid;primaryKey"`
	ClientKey     string     `gorm:"type:varchar(64);primaryKey"`
	FailedCount   int        `gorm:"not null;default:0"`
	LockedUntil   *time.Time `gorm:"type:timestamptz"`
	UpdatedAt     time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// HostSession PIN ile açılan host oturumudur (PC §3.15).
type HostSession struct {
	ID            uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	CompetitionID uuid.UUID  `gorm:"type:uuid;not null"`
	TokenHash     string     `gorm:"type:char(64);not null" json:"-"`
	Label         *string    `gorm:"type:varchar(60)"`
	ExpiresAt     time.Time  `gorm:"type:timestamptz;not null"`
	LastSeenAt    time.Time  `gorm:"type:timestamptz;not null"`
	RevokedAt     *time.Time `gorm:"type:timestamptz"`
	IP            *string    `gorm:"column:ip;type:varchar(64)"`
	UserAgent     *string    `gorm:"type:varchar(200)"`
	CreatedAt     time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// PlayerDevice bir grubun bağlı cihazıdır (PC §3.16).
type PlayerDevice struct {
	ID            uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	TeamID        uuid.UUID  `gorm:"type:uuid;not null"`
	CompetitionID uuid.UUID  `gorm:"type:uuid;not null"`
	TokenHash     string     `gorm:"type:char(64);not null" json:"-"`
	Label         *string    `gorm:"type:varchar(40)"`
	LastSeenAt    time.Time  `gorm:"type:timestamptz;not null"`
	RevokedAt     *time.Time `gorm:"type:timestamptz"`
	CreatedAt     time.Time  `gorm:"type:timestamptz;not null;default:now()"`
}

// DisplayKey display istemcisi anahtarıdır (PC §3.17).
type DisplayKey struct {
	ID            uuid.UUID  `gorm:"type:uuid;primaryKey;default:gen_random_uuid()"`
	CompetitionID uuid.UUID  `gorm:"type:uuid;not null"`
	KeyHash       string     `gorm:"type:char(64);not null" json:"-"`
	Label         *string    `gorm:"type:varchar(60)"`
	CreatedByType *string    `gorm:"type:varchar(8)"`
	CreatedByID   *uuid.UUID `gorm:"type:uuid"`
	RevokedAt     *time.Time `gorm:"type:timestamptz"`
	LastSeenAt    *time.Time `gorm:"type:timestamptz"`
	CreatedAt     time.Time  `gorm:"type:timestamptz;not null;default:now()"`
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
		&User{}, &MediaAsset{}, &Theme{}, &ThemeAsset{}, &Competition{}, &Stage{}, &Team{},
		&StageTeam{}, &Question{}, &Option{}, &HostSession{}, &GameSession{}, &SessionQuestion{},
		&Answer{}, &ScoreEvent{}, &PlayerDevice{}, &DisplayKey{}, &SessionTransition{}, &HostPINAttempt{},
	}
}
