package repository

import (
	"bytes"
	"context"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type syncBuf struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (s *syncBuf) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.Write(p)
}

func (s *syncBuf) String() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.String()
}

func captureGormLogger() (*GormLogger, *syncBuf) {
	buf := &syncBuf{}
	return NewGormLogger(slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug}))), buf
}

func TestGormLoggerTrace(t *testing.T) {
	const secret = "JOINCODE9"
	sqlFn := func() (string, int64) { return "SELECT * FROM teams WHERE join_code = '" + secret + "'", 0 }
	cases := []struct {
		name    string
		err     error
		elapsed time.Duration
		want    string // boşsa hiç log yok
	}{
		{"record not found ignored", gorm.ErrRecordNotFound, 0, ""},
		{"wrapped record not found ignored", errors.Join(errors.New("x"), gorm.ErrRecordNotFound), 0, ""},
		{"ok fast", nil, 0, ""},
		{"real error logged", errors.New("connection refused"), 0, `"level":"ERROR","msg":"db query failed"`},
		{"canceled is debug", context.Canceled, 0, `"level":"DEBUG","msg":"db query failed"`},
		{"deadline exceeded is debug", context.DeadlineExceeded, 0, `"level":"DEBUG","msg":"db query failed"`},
		{"wrapped deadline exceeded is debug", fmt.Errorf("verify: %w", context.DeadlineExceeded), 0, `"level":"DEBUG","msg":"db query failed"`},
		{"slow query warned", nil, time.Second, `"level":"WARN","msg":"db query slow"`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			g, buf := captureGormLogger()
			g.Trace(context.Background(), time.Now().Add(-tc.elapsed), sqlFn, tc.err)
			out := buf.String()
			if tc.want == "" {
				assert.Empty(t, out)
				return
			}
			assert.Contains(t, out, tc.want)
			assert.NotContains(t, out, secret, "SQL metni/değerleri loglanmamalı")
			assert.NotContains(t, out, "SELECT")
		})
	}
}

// Postgres hata mesajı kullanıcı girdisini taşıyabilir (`invalid input syntax for type uuid: "…"`,
// Detail içinde anahtar değerleri). PgError yalnızca kod, kısıt ve tablo adıyla loglanır.
func TestGormLoggerPgErrorRedactsMessage(t *testing.T) {
	const secret = "JOINCODE9"
	pgErr := &pgconn.PgError{
		Severity: "ERROR", Code: "22P02",
		Message:        `invalid input syntax for type uuid: "` + secret + `"`,
		Detail:         "Key (join_code)=(" + secret + ") already exists.",
		Where:          "unnamed portal parameter $1 = '" + secret + "'",
		ConstraintName: "uq_teams_join_code", TableName: "teams", ColumnName: "join_code",
	}
	for name, err := range map[string]error{"bare": pgErr, "wrapped": fmt.Errorf("find team: %w", pgErr)} {
		t.Run(name, func(t *testing.T) {
			g, buf := captureGormLogger()
			g.Trace(context.Background(), time.Now(), func() (string, int64) { return "", 0 }, err)
			out := buf.String()
			assert.Contains(t, out, `"level":"ERROR","msg":"db query failed"`)
			assert.Contains(t, out, `"pg_code":"22P02"`)
			assert.Contains(t, out, `"pg_constraint":"uq_teams_join_code"`)
			assert.Contains(t, out, `"pg_table":"teams"`)
			assert.NotContains(t, out, secret, "PgError mesajı/ayrıntısı loglanmamalı")
			assert.NotContains(t, out, "invalid input syntax")
			assert.NotContains(t, out, "find team", "PgError varken sarmalayan metin de yazılmaz")
		})
	}
}

func TestGormLoggerSilentAndLogMode(t *testing.T) {
	g, buf := captureGormLogger()
	silent := g.LogMode(logger.Silent)
	silent.Trace(context.Background(), time.Now(), func() (string, int64) { return "", 0 }, errors.New("boom"))
	assert.Empty(t, buf.String())
	g.Trace(context.Background(), time.Now(), func() (string, int64) { return "", 0 }, errors.New("boom"))
	assert.Contains(t, buf.String(), "boom", "LogMode kopyası özgün günlükçüyü değiştirmemeli")
}

// Gerçek veritabanında: ıska (First → record not found) loglanmaz, gerçek SQL hatası loglanır.
func TestGormLoggerWithDatabase(t *testing.T) {
	g, buf := captureGormLogger()
	db := testDB.Session(&gorm.Session{Logger: g})

	var c models.Competition
	err := db.WithContext(t.Context()).Where("id = ?", uuid.New()).First(&c).Error
	require.ErrorIs(t, err, gorm.ErrRecordNotFound)
	assert.Empty(t, buf.String(), "record not found gürültü yapmamalı")

	err = db.WithContext(t.Context()).Exec("SELECT * FROM no_such_table_xyz WHERE v = ?", "SECRETVAL").Error
	require.Error(t, err)
	out := buf.String()
	assert.Contains(t, out, "db query failed")
	assert.NotContains(t, out, "SECRETVAL")
}

// ---- havuz: sahte sürücüyle (ağ yok) boşta bağlantı sınırını ölç.

type fakeDriver struct{}
type fakeConn struct{}

func (fakeDriver) Open(string) (driver.Conn, error)  { return fakeConn{}, nil }
func (fakeConn) Prepare(string) (driver.Stmt, error) { return nil, errors.New("not supported") }
func (fakeConn) Close() error                        { return nil }
func (fakeConn) Begin() (driver.Tx, error)           { return nil, errors.New("not supported") }

var registerFake sync.Once

func TestConfigurePoolKeepsIdleEqualToOpen(t *testing.T) {
	registerFake.Do(func() { sql.Register("sorla_fake_pool", fakeDriver{}) })
	db, err := sql.Open("sorla_fake_pool", "")
	require.NoError(t, err)
	defer func() { _ = db.Close() }()
	ConfigurePool(db)
	require.Equal(t, PoolMaxOpenConns, PoolMaxIdleConns)

	// Yük dalgası: havuzun tamamı açılıp serbest bırakılır; hepsi boşta kalmalı (kapatılıp yeniden
	// açılmamalı). Eski ayarda (idle 5) burada 5 kalıyor, 20'si kapanıyordu.
	conns := make([]*sql.Conn, 0, PoolMaxOpenConns)
	for range PoolMaxOpenConns {
		c, err := db.Conn(t.Context())
		require.NoError(t, err)
		conns = append(conns, c)
	}
	for _, c := range conns {
		require.NoError(t, c.Close())
	}
	st := db.Stats()
	assert.Equal(t, PoolMaxOpenConns, st.MaxOpenConnections)
	assert.Equal(t, PoolMaxOpenConns, st.Idle)
	assert.Zero(t, st.MaxIdleClosed, "boşta sınırı yüzünden kapatılan bağlantı olmamalı")
}
