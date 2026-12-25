// Komut seed tek yönetici hesabını (SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD, isteğe bağlı
// SEED_ADMIN_NAME) ve geliştirme demo quiz'ini oluşturur (PC §3.2, §3.3).
//
// Kullanım:
//
//	cd backend && go run ./cmd/seed [--teams 3] [--questions 3]
//	cd backend && go run ./cmd/seed -reset-admin-password
//	cd backend && go run ./cmd/seed account create|list|reset-password|disable|enable|set-owner ...
//
// Her çalıştırma (şifre sıfırlama hariç) eksik ses paketlerini açar ve Cyberpunk seslerini yeniler (sounds.go).
// dosyalar UPLOAD_DIR köküne yazılır. `seed sound-packs` yalnız bunu yapar, yönetici bilgisi istemez
// (ops/deploy.sh her dağıtımda çalıştırır).
//
// İlk hesap SEED_ADMIN_* ile açılır: hiç hesap yoksa oluşturulur, varsa dokunulmaz.
// -reset-admin-password SEED_ADMIN_EMAIL hesabının şifresini SEED_ADMIN_PASSWORD yapar, token
// sürümünü artırır (tüm oturumlar düşer) ve giriş kilidini temizler; demo veri üretmez. Diğer
// hesaplar `account` alt komutlarıyla yönetilir (account.go, S42).
//
// Üretim kuralı: APP_ENV=production iken demo veri üretilmez. Şifre hiçbir zaman loglanmaz; demo
// grup kodları stdout'a özet olarak yazılır.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/MSheker20/Sorla/backend/internal/config"
	"github.com/MSheker20/Sorla/backend/internal/logging"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
)

const (
	exitOK    = 0
	exitError = 1
	exitUsage = 2
)

func main() {
	if err := config.LoadDotEnvFile(".env"); err != nil {
		fmt.Fprintln(os.Stderr, "seed:", err)
		os.Exit(1)
	}
	os.Exit(run(os.Args[1:], os.Getenv, os.Stdout, os.Stderr))
}

// run komutun tüm akışıdır; çıkış kodunu döner. getenv ve çıktı akışları dışarıdan verilir
// (testler için).
func run(args []string, getenv func(string) string, stdout, stderr io.Writer) int {
	if len(args) > 0 && args[0] == "account" {
		return runAccount(args[1:], getenv, stdout, stderr)
	}
	if len(args) > 0 && args[0] == "sound-packs" {
		return runSoundPacks(args[1:], getenv, stdout, stderr)
	}
	fs := flag.NewFlagSet("seed", flag.ContinueOnError)
	fs.SetOutput(stderr)
	teams := fs.Int("teams", defaultTeams, fmt.Sprintf("demo grup sayısı (%d-%d)", minTeams, maxTeams))
	questions := fs.Int("questions", defaultQuestions, fmt.Sprintf("demo soru sayısı (%d-%d)", minQuestions, maxQuestions))
	resetPassword := fs.Bool("reset-admin-password", false, "yönetici şifresini SEED_ADMIN_PASSWORD yap ve oturumları düşür")
	if err := fs.Parse(args); err != nil {
		return exitUsage
	}
	explicit := map[string]bool{}
	fs.Visit(func(f *flag.Flag) { explicit[f.Name] = true })

	demoOpts := demoOptions{Teams: *teams, Questions: *questions}
	if err := demoOpts.validate(); err != nil {
		fmt.Fprintln(stderr, "seed:", err)
		return exitUsage
	}

	cfg, err := config.Load(getenv)
	if err != nil {
		fmt.Fprintln(stderr, "seed:", err)
		return exitError
	}
	logger, err := logging.New(stderr, cfg.LogFormat, cfg.LogLevel)
	if err != nil {
		fmt.Fprintln(stderr, "seed: logging:", err)
		return exitError
	}

	admin, err := readAdminEnv(getenv)
	if err != nil {
		fmt.Fprintln(stderr, "seed:", err)
		return exitError
	}

	if *resetPassword {
		if explicit["teams"] || explicit["questions"] {
			fmt.Fprintln(stderr, "seed: -reset-admin-password demo parametreleriyle birlikte kullanılamaz")
			return exitUsage
		}
		if !admin.present {
			fmt.Fprintln(stderr, "seed: -reset-admin-password için SEED_ADMIN_EMAIL ve SEED_ADMIN_PASSWORD verin")
			return exitError
		}
	}

	runDemo := !*resetPassword
	if cfg.IsProduction() && runDemo {
		if explicit["teams"] || explicit["questions"] {
			fmt.Fprintln(stderr, "seed: APP_ENV=production: demo parametreleri (--teams, --questions) kabul edilmez; demo veri üretilmez")
			return exitError
		}
		if !admin.present {
			fmt.Fprintln(stderr, "seed: APP_ENV=production: demo veri üretilmez; ilk yönetici için SEED_ADMIN_EMAIL ve SEED_ADMIN_PASSWORD verin")
			return exitError
		}
		runDemo = false
	}

	db, err := repository.Open(cfg.DatabaseURL)
	if err != nil {
		fmt.Fprintln(stderr, "seed:", err)
		return exitError
	}
	if err := models.MigrateFor(db, cfg.IsProduction()); err != nil {
		fmt.Fprintln(stderr, "seed: migrate:", err)
		return exitError
	}

	if *resetPassword {
		if err := resetAdminPassword(db, admin); err != nil {
			logger.Error("yönetici şifresi sıfırlanamadı", "err", err)
			return exitError
		}
		logger.Info("yönetici şifresi sıfırlandı; tüm yönetici oturumları geçersiz")
		return exitOK
	}

	// Ses paketleri üretimde de açılır (sistem temaları; demo veri değildir).
	packs, refreshed, err := ensureSoundPacks(context.Background(), db, uploadDir(getenv, cfg.IsProduction()))
	if err != nil {
		logger.Error("ses paketleri oluşturulamadı", "err", err)
		return exitError
	}
	if len(packs) > 0 {
		logger.Info("ses paketi sistem temaları oluşturuldu", "themes", packs)
	}
	if len(refreshed) > 0 {
		logger.Info("ses paketlerinin değişen sesleri yenilendi", "themes", refreshed)
	}

	if admin.present {
		created, err := ensureAdmin(db, admin)
		if err != nil {
			logger.Error("ilk yönetici oluşturulamadı", "err", err)
			return exitError
		}
		if created {
			logger.Info("ilk yönetici oluşturuldu")
		} else {
			logger.Info("yönetici zaten mevcut; dokunulmadı (şifre için -reset-admin-password)")
		}
	}

	if !runDemo {
		logger.Info("production ortamı: demo veri üretilmedi")
		return exitOK
	}

	summary, err := seedDemo(db, demoOpts, logger)
	if err != nil {
		logger.Error("demo veri oluşturulamadı", "err", err)
		return exitError
	}
	printSummary(stdout, summary)
	return exitOK
}

// adminEnv ilk yönetici için ortam değişkenleridir.
type adminEnv struct {
	present  bool
	email    string
	name     string
	password string
}

// readAdminEnv SEED_ADMIN_* değişkenlerini okur ve doğrular. Hiçbiri yoksa present=false döner.
// Şifre değeri hata mesajına asla yazılmaz.
func readAdminEnv(getenv func(string) string) (adminEnv, error) {
	email := services.NormalizeEmail(getenv("SEED_ADMIN_EMAIL"))
	password := getenv("SEED_ADMIN_PASSWORD")
	name := strings.TrimSpace(getenv("SEED_ADMIN_NAME"))
	if email == "" && password == "" {
		return adminEnv{}, nil
	}
	if email == "" || password == "" {
		return adminEnv{}, errors.New("SEED_ADMIN_EMAIL ve SEED_ADMIN_PASSWORD birlikte verilmelidir")
	}
	if name == "" {
		name = defaultAdminName
	}
	if err := (services.NewAccount{Email: email, Name: name, Password: password}).Validate(); err != nil {
		return adminEnv{}, fmt.Errorf("SEED_ADMIN_*: %w", accountError(err))
	}
	return adminEnv{present: true, email: email, name: name, password: password}, nil
}
