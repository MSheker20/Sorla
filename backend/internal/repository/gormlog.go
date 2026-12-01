package repository

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"gorm.io/gorm/utils"
)

// Bağlantı havuzu ayarları. Boşta bağlantı sınırı açık bağlantı sınırına eşittir: yük altında
// açılan bağlantılar iş bitince kapatılıp hemen yeniden açılmaz (MaxIdle < MaxOpen iken her dalgada
// fazlası kapanıyordu).
const (
	PoolMaxOpenConns    = 25
	PoolMaxIdleConns    = PoolMaxOpenConns
	PoolConnMaxLifetime = time.Hour
)

// ConfigurePool havuz ayarlarını uygular (API ve seed aynı değerleri kullanır).
func ConfigurePool(db *sql.DB) {
	db.SetMaxOpenConns(PoolMaxOpenConns)
	db.SetMaxIdleConns(PoolMaxIdleConns)
	db.SetConnMaxLifetime(PoolConnMaxLifetime)
}

// DefaultSlowQuery bu süreyi aşan sorgular uyarı olarak loglanır.
const DefaultSlowQuery = 500 * time.Millisecond

// GormLogger GORM logger.Interface'ini slog'a bağlar. SQL metni ve parametreleri asla loglanmaz
// (join kodu, belirteç özeti, doğru cevap gibi değerler WHERE/INSERT içinde yer alabilir; CLAUDE.md
// cevap sızıntısı yasağı). Yalnızca hata, süre, satır sayısı ve çağıran konum yazılır.
type GormLogger struct {
	log           *slog.Logger
	level         logger.LogLevel
	SlowThreshold time.Duration
	// IgnoreRecordNotFoundError true iken gorm.ErrRecordNotFound loglanmaz: ıska (ör. açık oturum
	// yok) olağan akıştır, servis katmanı ErrNotFound'a çevirip ele alır.
	IgnoreRecordNotFoundError bool
}

// NewGormLogger slog tabanlı GORM günlükçüsü üretir (seviye Warn, ıskalar loglanmaz).
func NewGormLogger(l *slog.Logger) *GormLogger {
	if l == nil {
		l = slog.Default()
	}
	return &GormLogger{log: l, level: logger.Warn, SlowThreshold: DefaultSlowQuery, IgnoreRecordNotFoundError: true}
}

// LogMode logger.Interface.
func (g *GormLogger) LogMode(level logger.LogLevel) logger.Interface {
	c := *g
	c.level = level
	return &c
}

// Info logger.Interface. GORM iç mesajları biçim dizgisiyle gelir; değerleri loglanmaz.
func (g *GormLogger) Info(ctx context.Context, msg string, _ ...any) {
	if g.level >= logger.Info {
		g.log.InfoContext(ctx, "gorm: "+msg)
	}
}

// Warn logger.Interface.
func (g *GormLogger) Warn(ctx context.Context, msg string, _ ...any) {
	if g.level >= logger.Warn {
		g.log.WarnContext(ctx, "gorm: "+msg)
	}
}

// Error logger.Interface.
func (g *GormLogger) Error(ctx context.Context, msg string, _ ...any) {
	if g.level >= logger.Error {
		g.log.ErrorContext(ctx, "gorm: "+msg)
	}
}

// Trace her sorgudan sonra çağrılır. fc (SQL metni) yalnızca satır sayısı için çağrılır; SQL atılır.
func (g *GormLogger) Trace(ctx context.Context, begin time.Time, fc func() (string, int64), err error) {
	if g.level <= logger.Silent {
		return
	}
	elapsed := time.Since(begin)
	switch {
	case err != nil && g.level >= logger.Error &&
		!(g.IgnoreRecordNotFoundError && errors.Is(err, gorm.ErrRecordNotFound)):
		_, rows := fc()
		lvl := slog.LevelError
		if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
			// İstemci koptu (SSE/iptal) ya da çağıranın süre sınırı doldu: çağıran sınırda kendisi loglar
			// (ör. SSE belirteç denetimi zaman aşımı sse.go'da); burada ikinci kez Error yazılmaz (§3.2).
			lvl = slog.LevelDebug
		}
		attrs := append(errAttrs(err), "elapsed_ms", elapsed.Milliseconds(), "rows", rows,
			"caller", utils.FileWithLineNum())
		g.log.Log(ctx, lvl, "db query failed", attrs...)
	case g.SlowThreshold > 0 && elapsed > g.SlowThreshold && g.level >= logger.Warn:
		_, rows := fc()
		g.log.WarnContext(ctx, "db query slow", "elapsed_ms", elapsed.Milliseconds(), "rows", rows,
			"threshold_ms", g.SlowThreshold.Milliseconds(), "caller", utils.FileWithLineNum())
	}
}

// errAttrs hata için log alanlarını üretir. Postgres hatasının Message/Detail/Where alanları kullanıcı
// girdisini taşıyabilir (`invalid input syntax for type uuid: "…"`, `Key (join_code)=(…)`); PgError
// ise yalnızca SQLSTATE kodu, kısıt ve tablo adı yazılır, sarmalayan metin dahil hata metni yazılmaz.
func errAttrs(err error) []any {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return []any{"pg_code", pgErr.Code, "pg_constraint", pgErr.ConstraintName, "pg_table", pgErr.TableName}
	}
	return []any{"err", err}
}
