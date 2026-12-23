package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/config"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

// accountPasswordEnv yeni ya da sıfırlanan şifrenin geldiği değişkendir; şifre bayrakla verilmez
// (kabuk geçmişine ve süreç listesine düşmesin diye) ve hiçbir çıktıya yazılmaz.
const accountPasswordEnv = "SEED_ACCOUNT_PASSWORD"

const accountUsage = `kullanım: seed account <komut> [bayraklar]
  create          --email E --name AD [--locale tr|en]   (şifre: ` + accountPasswordEnv + `)
  list
  reset-password  --email E                              (şifre: ` + accountPasswordEnv + `)
  disable         --email E
  enable          --email E`

// runAccount hesap yönetimi alt komutlarıdır (S42, docs/ACCOUNTS.md). Hesapları yalnız platform
// sahibi sunucuda açar; uygulamada hesap yönetimi yoktur.
func runAccount(args []string, getenv func(string) string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, accountUsage)
		return exitUsage
	}
	cmd := args[0]
	fs := flag.NewFlagSet("seed account "+cmd, flag.ContinueOnError)
	fs.SetOutput(stderr)
	email := fs.String("email", "", "hesap e-postası")
	name := fs.String("name", "", "hesap adı (kurum, kulüp ya da kişi)")
	locale := fs.String("locale", "", "stüdyo dili: tr ya da en (isteğe bağlı)")
	if err := fs.Parse(args[1:]); err != nil {
		return exitUsage
	}
	*email = strings.ToLower(strings.TrimSpace(*email))
	*name = strings.TrimSpace(*name)
	if cmd != "list" && *email == "" {
		fmt.Fprintln(stderr, "seed account "+cmd+": --email gerekli")
		return exitUsage
	}
	if cmd == "create" && *name == "" {
		fmt.Fprintln(stderr, "seed account create: --name gerekli")
		return exitUsage
	}
	if *locale != "" && *locale != models.LocaleTR && *locale != models.LocaleEN {
		fmt.Fprintln(stderr, "seed account: --locale tr ya da en olmalı")
		return exitUsage
	}
	password := getenv(accountPasswordEnv)
	if (cmd == "create" || cmd == "reset-password") && password == "" {
		fmt.Fprintln(stderr, "seed account "+cmd+": şifreyi "+accountPasswordEnv+" ortam değişkeniyle verin")
		return exitUsage
	}

	cfg, err := config.Load(getenv)
	if err != nil {
		fmt.Fprintln(stderr, "seed:", err)
		return exitError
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

	switch cmd {
	case "create":
		err = createAccount(db, *email, *name, *locale, password)
	case "list":
		err = listAccounts(db, stdout)
	case "reset-password":
		err = resetAccountPassword(db, *email, password)
	case "disable":
		err = setAccountDisabled(db, *email, true)
	case "enable":
		err = setAccountDisabled(db, *email, false)
	default:
		fmt.Fprintln(stderr, accountUsage)
		return exitUsage
	}
	if err != nil {
		fmt.Fprintln(stderr, "seed account "+cmd+":", err)
		return exitError
	}
	if cmd != "list" {
		fmt.Fprintf(stdout, "tamam: %s %s\n", cmd, *email)
	}
	return exitOK
}

var errNoAccount = errors.New("bu e-postayla hesap yok")

func createAccount(db *gorm.DB, email, name, locale, password string) error {
	if err := validateAccount(email, name, password); err != nil {
		return err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), adminBcryptCost)
	if err != nil {
		return fmt.Errorf("şifre özeti: %w", err)
	}
	u := models.User{Email: email, Name: name, PasswordHash: string(hash), TokenVersion: 1}
	if locale != "" {
		u.UILocale = &locale
	}
	if err := db.Create(&u).Error; err != nil {
		if repository.IsUniqueViolation(err, "users_email_key") {
			return errors.New("bu e-postayla hesap zaten var")
		}
		return fmt.Errorf("hesap kaydı: %w", err)
	}
	return nil
}

// resetAccountPassword şifreyi değiştirir, token sürümünü artırır (oturumlar düşer), hesabın host
// oturumlarını iptal eder ve giriş kilidini temizler. Çalışan API'deki canlı host akışları yenilenene dek
// (en çok ~10 dk) olay alır; istekleri hemen reddedilir.
func resetAccountPassword(db *gorm.DB, email, password string) error {
	if err := validateAccount(email, "", password); err != nil {
		return err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), adminBcryptCost)
	if err != nil {
		return fmt.Errorf("şifre özeti: %w", err)
	}
	return db.Transaction(func(tx *gorm.DB) error {
		err := updateAccount(tx, email, map[string]any{
			"password_hash": string(hash), "token_version": gorm.Expr("token_version + 1"),
			"failed_login_count": 0, "locked_until": nil,
		})
		if err != nil {
			return err
		}
		r := repository.New(tx).Repo(context.Background())
		u, err := r.FindUserByEmail(email)
		if err != nil {
			return fmt.Errorf("hesap: %w", err)
		}
		_, err = r.RevokeOwnerHostSessions(u.ID, time.Now().UTC())
		return err
	})
}

// setAccountDisabled hesabı dondurur (giriş kapanır, oturumlar düşer) ya da açar. Veri silinmez;
// açık oyunlar sürer (host/display/play token'ları oyuna bağlıdır).
func setAccountDisabled(db *gorm.DB, email string, disabled bool) error {
	fields := map[string]any{"disabled_at": nil}
	if disabled {
		fields = map[string]any{"disabled_at": time.Now().UTC(), "token_version": gorm.Expr("token_version + 1")}
	}
	return updateAccount(db, email, fields)
}

func updateAccount(db *gorm.DB, email string, fields map[string]any) error {
	fields["updated_at"] = time.Now().UTC()
	res := db.Model(&models.User{}).Where("email = ?", email).Updates(fields)
	if res.Error != nil {
		return fmt.Errorf("hesap güncelleme: %w", res.Error)
	}
	if res.RowsAffected == 0 {
		return errNoAccount
	}
	return nil
}

type accountRow struct {
	Email       string
	Name        string
	CreatedAt   time.Time
	LastLoginAt *time.Time
	DisabledAt  *time.Time
	Quizzes     int
}

func listAccounts(db *gorm.DB, w io.Writer) error {
	var rows []accountRow
	err := db.Raw(`SELECT u.email, u.name, u.created_at, u.last_login_at, u.disabled_at,
  (SELECT count(*) FROM quizzes q WHERE q.owner_id = u.id) AS quizzes
FROM users u ORDER BY u.created_at, u.email`).Scan(&rows).Error
	if err != nil {
		return fmt.Errorf("hesap listesi: %w", err)
	}
	tw := tabwriter.NewWriter(w, 0, 0, 2, ' ', 0)
	fmt.Fprintln(tw, "E-POSTA\tAD\tDURUM\tOLUŞTURMA\tSON GİRİŞ\tQUIZ")
	day := func(t *time.Time) string {
		if t == nil {
			return "-"
		}
		return t.UTC().Format("2006-01-02")
	}
	for _, r := range rows {
		status := "etkin"
		if r.DisabledAt != nil {
			status = "dondurulmuş"
		}
		fmt.Fprintf(tw, "%s\t%s\t%s\t%s\t%s\t%d\n", r.Email, r.Name, status, day(&r.CreatedAt), day(r.LastLoginAt), r.Quizzes)
	}
	return tw.Flush()
}
