// Komut api Sorla HTTP sunucusunu çalıştırır.
package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/config"
	"github.com/MSheker20/Sorla/backend/internal/controllers"
	"github.com/MSheker20/Sorla/backend/internal/logging"
	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/realtime"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/MSheker20/Sorla/backend/pkg/mediaproc"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// Derleme sırasında -ldflags "-X main.version=... -X main.commit=... -X main.builtAt=..." ile doldurulur.
var (
	version = "dev"
	commit  = "unknown"
	builtAt = "unknown"
)

const (
	shutdownGrace     = 10 * time.Second
	readHeaderTimeout = 10 * time.Second
	readTimeout       = 30 * time.Second
	idleTimeout       = 120 * time.Second
)

func main() {
	// Yerel geliştirme: backend/.env varsa okunur; gerçek ortam değişkenleri her zaman üstündür.
	if err := config.LoadDotEnvFile(".env"); err != nil {
		fmt.Fprintln(os.Stderr, "sorla api:", err)
		os.Exit(1)
	}
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "sorla api:", err)
		os.Exit(1)
	}
}

// initDB şemayı kurar (üretimde sürümlü SQL migration, geliştirmede AutoMigrate), süresi dolan answering oturumlarını kurtarır (PC §4.5) ve (medya etkinse)
// yetim dosya temizliğini bir kez çalıştırır (PC §3.10). Başarısızsa (veritabanı henüz yok) false
// döner; hata loglanır.
func initDB(ctx context.Context, gdb *gorm.DB, production bool, game *services.Game, media *services.Media) bool {
	if err := models.MigrateFor(gdb, production); err != nil {
		slog.Warn("database migration failed; will retry", "err", err)
		return false
	}
	if err := game.RecoverTimers(ctx); err != nil {
		slog.Warn("timer recovery failed; will retry", "err", err)
		return false
	}
	if media != nil {
		// Temizlik hatası açılışı engellemez: medya sunumu ve yükleme yine çalışır.
		rep, err := media.CleanupOrphans(ctx)
		if err != nil {
			slog.Warn("media orphan cleanup failed", "err", err)
		} else {
			slog.Info("media orphan cleanup", "removed_files", rep.RemovedFiles, "removed_temps", rep.RemovedTemps,
				"unknown", rep.Unknown, "failed", rep.Failed, "missing_on_disk", rep.MissingOnDisk)
		}
	}
	slog.Info("database ready")
	return true
}

// retryInitDB veritabanı gelene kadar 5 sn arayla initDB'yi dener.
func retryInitDB(ctx context.Context, gdb *gorm.DB, production bool, game *services.Game, media *services.Media) {
	t := time.NewTicker(5 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if initDB(ctx, gdb, production, game, media) {
				return
			}
		}
	}
}

// every fn'i ctx bitene kadar d aralıkla çalıştırır.
func every(ctx context.Context, d time.Duration, fn func(context.Context)) {
	t := time.NewTicker(d)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			fn(ctx)
		}
	}
}

func run() error {
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		return err
	}
	logger, err := logging.New(os.Stderr, cfg.LogFormat, cfg.LogLevel)
	if err != nil {
		return fmt.Errorf("logging: %w", err)
	}
	slog.SetDefault(logger)
	for _, w := range cfg.Warnings {
		slog.Warn(w)
	}
	if cfg.IsProduction() {
		if cfg.PublicOrigin == "" {
			// QR, eşleştirme ve display bileti adresleri bundan kurulur; istek başlığına güvenilmez.
			return errors.New("PUBLIC_ORIGIN production ortamında zorunlu")
		}
		gin.SetMode(gin.ReleaseMode)
	}

	// DB bağlantısı tembeldir (otomatik ping kapalı): veritabanı yoksa API yine açılır,
	// yalnızca /health/ready 503 döner; veritabanı gelince bağlantı kendiliğinden kurulur.
	var pinger controllers.Pinger
	var gate *schemaGate
	// GORM logu slog'a gider; SQL metni yazılmaz ve "record not found" ıskaları loglanmaz.
	gdb, err := gorm.Open(postgres.Open(cfg.DatabaseURL), &gorm.Config{DisableAutomaticPing: true,
		Logger: repository.NewGormLogger(logger)})
	if err != nil {
		slog.Error("database setup failed; readiness will report db_unavailable", "err", err)
	} else {
		var sqlDB *sql.DB
		sqlDB, err = gdb.DB()
		if err != nil {
			slog.Error("database handle failed; readiness will report db_unavailable", "err", err)
		} else {
			repository.ConfigurePool(sqlDB)
			gate = &schemaGate{db: sqlDB}
			pinger = gate
			defer func() {
				if cerr := sqlDB.Close(); cerr != nil {
					slog.Warn("database close failed", "err", cerr)
				}
			}()
		}
	}

	// Servisler veritabanı bağlantısı kurulabildiyse oluşturulur (bağlantı tembeldir; DB geç gelirse
	// ilk sorgularda kendiliğinden kurulur). Kurulamadıysa DB gerektiren uçlar 503 db_unavailable döner.
	var game *services.Game
	var deps *controllers.Deps
	var rt *realtimeDeps
	hub := realtime.NewHub(realtime.Config{})
	defer hub.Close()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if gdb != nil && pinger != nil {
		store := repository.New(gdb)
		notifier := realtime.NewNotifier(hub, sessionFinder(store))
		rt = &realtimeDeps{hub: hub, notifier: notifier}
		game = services.NewGame(services.GameOptions{Store: store, AnswerGrace: time.Duration(cfg.AnswerGraceMS) * time.Millisecond,
			Notifier: notifier})
		defer game.Close()
		secret := cfg.JWTSecret
		if secret == "" {
			// Yalnızca geliştirme (config üretimde zorunlu kılar): süreç başına rastgele sır; yeniden
			// başlatınca tüm admin oturumları düşer.
			secret = ephemeralSecret()
			slog.Warn("JWT_SECRET tanımlı değil; geçici sır kullanılıyor (oturumlar yeniden başlatmada düşer)")
		}
		auth, aerr := services.NewAuth(services.AuthOptions{Store: store, Secret: secret, Revoker: notifier})
		if aerr != nil {
			return fmt.Errorf("auth: %w", aerr)
		}
		access := services.NewAccess(store, nil).WithRevoker(notifier)
		studio := services.NewStudio(services.StudioOptions{Store: store, Access: access, Game: game, Revoker: notifier})
		media := newMedia(store, cfg)
		deps = &controllers.Deps{Game: game, Access: access, Auth: auth, Studio: studio, Media: media,
			Accounts:     services.NewAccounts(store, nil).WithRevoker(notifier).WithMediaQuota(mediaQuota(cfg)),
			Site:         services.Site{Version: version, BuiltAt: builtAt, DiskPath: uploadDir(cfg), StatusDir: os.Getenv("STATUS_DIR")},
			ServeUploads: media != nil && !cfg.IsProduction(), Limiter: middleware.NewLimiter(nil),
			Presence: notifier, PublicOrigin: cfg.PublicOrigin}
		go every(ctx, services.PresenceSweepEvery, access.SweepPresence)
		go every(ctx, services.IdleGameSweepEvery, studio.SweepIdleGames)
		go every(ctx, services.IdleGameSweepEvery, studio.SweepDemos)
		go every(ctx, services.AdminSessionSweepEvery, auth.SweepSessions)
		if initDB(ctx, gdb, cfg.IsProduction(), game, media) {
			gate.ready.Store(true)
		} else {
			go func() {
				retryInitDB(ctx, gdb, cfg.IsProduction(), game, media)
				gate.ready.Store(true)
			}()
		}
	}

	router, _, err := newRouterRT(pinger, controllers.BuildInfo{Version: version, Commit: commit, BuiltAt: builtAt}, cfg.TrustedProxies, deps, rt)
	if err != nil {
		return err
	}

	// WriteTimeout bilerek yok: SSE akışları uzun süre açık kalır.
	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           router,
		ReadHeaderTimeout: readHeaderTimeout,
		ReadTimeout:       readTimeout,
		IdleTimeout:       idleTimeout,
	}
	// Shutdown başlar başlamaz SSE akışları kapanır; aksi hâlde Shutdown uzun akışları bekler.
	srv.RegisterOnShutdown(hub.Close)

	serverErr := make(chan error, 1)
	go func() { serverErr <- srv.ListenAndServe() }()
	slog.Info("api started", "port", cfg.Port, "env", cfg.AppEnv, "version", version)

	select {
	case err := <-serverErr:
		if !errors.Is(err, http.ErrServerClosed) {
			return fmt.Errorf("listen: %w", err)
		}
		return nil
	case <-ctx.Done():
		slog.Info("shutdown signal received")
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownGrace)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		// Süren akışlar (SSE) süre içinde bitmediyse bağlantılar kesilir.
		if cerr := srv.Close(); cerr != nil {
			slog.Warn("server close failed", "err", cerr)
		}
		return fmt.Errorf("shutdown: %w", err)
	}
	slog.Info("api stopped")
	return nil
}

// uploadDir yükleme köküdür: UPLOAD_DIR, yoksa üretimde /uploads, geliştirmede ./uploads.
func uploadDir(cfg config.Config) string {
	if dir := os.Getenv("UPLOAD_DIR"); dir != "" {
		return dir
	}
	if cfg.IsProduction() {
		return "/uploads"
	}
	return "./uploads"
}

// newMedia UPLOAD_DIR kökünde medya servisini kurar (varsayılan: üretimde /uploads, geliştirmede
// ./uploads). Kök oluşturulamazsa medya uçları kapalı kalır (404) ve hata loglanır; API yine açılır.
func newMedia(store *repository.Store, cfg config.Config) *services.Media {
	st, err := mediaproc.NewStorage(uploadDir(cfg))
	if err != nil {
		slog.Error("upload storage unavailable; media endpoints disabled", "err", err)
		return nil
	}
	return services.NewMedia(services.MediaOptions{Store: store, Storage: st, DecodeSlots: cfg.MediaDecodeConcurrency,
		QuotaBytes: mediaQuota(cfg), Disk: func() (services.DiskSpace, error) { return services.MeasureDisk(uploadDir(cfg)) }})
}

// mediaQuota site varsayılanı ayarlanmamışken geçerli medya kotasıdır (bayt).
func mediaQuota(cfg config.Config) int64 { return int64(cfg.MediaQuotaMB) << 20 }

// schemaGate /health/ready'yi şema kurulana dek 503 tutar: migration başarısızsa dağıtım
// (compose --wait, web healthcheck) sürümü sağlıklı saymaz.
type schemaGate struct {
	db    controllers.Pinger
	ready atomic.Bool
}

func (g *schemaGate) PingContext(ctx context.Context) error {
	if !g.ready.Load() {
		return errors.New("schema not ready")
	}
	return g.db.PingContext(ctx)
}

// ephemeralSecret 32 baytlık rastgele geliştirme sırrı üretir.
func ephemeralSecret() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(fmt.Sprintf("crypto/rand: %v", err)) // işletim sistemi rastgelelik kaynağı yoksa güvenle devam edilemez
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// sessionFinder repository'yi realtime.SessionFinder arayüzüne bağlar (realtime veritabanını
// bilmez; CODING_RULES §2).
func sessionFinder(store *repository.Store) realtime.SessionFinder {
	return realtime.SessionFinderFunc(func(ctx context.Context, id uuid.UUID) (*models.GameSession, error) {
		return store.Repo(ctx).FindSession(id)
	})
}
