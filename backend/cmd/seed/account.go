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
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
)

// accountPasswordEnv yeni ya da sıfırlanan şifrenin geldiği değişkendir; şifre bayrakla verilmez
// (kabuk geçmişine ve süreç listesine düşmesin diye) ve hiçbir çıktıya yazılmaz.
const accountPasswordEnv = "SEED_ACCOUNT_PASSWORD"

const accountUsage = `kullanım: seed account <komut> [bayraklar]
  create          --email E --name AD [--locale tr|en]   (şifre: ` + accountPasswordEnv + `)
  list
  reset-password  --email E                              (şifre: ` + accountPasswordEnv + `)
  disable         --email E
  enable          --email E
  set-owner       --email E                              (site sahibi işareti bu hesaba geçer)`

// runAccount hesap yönetimi alt komutlarıdır (S42, S50, docs/ACCOUNTS.md); kurallar services.Accounts'tadır.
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
	*email = services.NormalizeEmail(*email)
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

	ctx := context.Background()
	accounts := services.NewAccounts(repository.New(db), nil)
	// onAccount e-postadaki hesabı bulup fn'i çalıştırır.
	onAccount := func(fn func(id uuid.UUID) error) error {
		u, err := accounts.FindByEmail(ctx, *email)
		if err != nil {
			return err
		}
		return fn(u.ID)
	}
	switch cmd {
	case "create":
		_, err = accounts.Create(ctx, services.CommandActor, services.NewAccount{Email: *email, Name: *name, Locale: *locale, Password: password})
	case "list":
		err = listAccounts(ctx, accounts, stdout)
	case "reset-password":
		err = onAccount(func(id uuid.UUID) error { return accounts.ResetPassword(ctx, services.CommandActor, id, password) })
	case "disable", "enable":
		err = onAccount(func(id uuid.UUID) error {
			return accounts.SetDisabled(ctx, services.CommandActor, id, cmd == "disable")
		})
	case "set-owner":
		err = onAccount(func(id uuid.UUID) error { return accounts.SetOwner(ctx, id) })
	default:
		fmt.Fprintln(stderr, accountUsage)
		return exitUsage
	}
	if err != nil {
		fmt.Fprintln(stderr, "seed account "+cmd+":", accountError(err))
		return exitError
	}
	if cmd != "list" {
		fmt.Fprintf(stdout, "tamam: %s %s\n", cmd, *email)
	}
	return exitOK
}

// accountErrText servis kodlarının komut satırındaki karşılığıdır.
var accountErrText = map[*services.Error]string{
	services.ErrNotFound:     "bu e-postayla hesap yok",
	services.ErrEmailTaken:   "bu e-postayla hesap zaten var",
	services.ErrInvalidEmail: "e-posta geçerli değil",
	services.ErrInvalidName:  "ad 1-80 karakter olmalı",
	services.ErrWeakPassword: "şifre 10-128 karakter ve en çok 72 bayt olmalı",
}

// accountError servis hatasını okunur metne çevirir; bilinmeyen hata olduğu gibi kalır.
func accountError(err error) error {
	var e *services.Error
	if errors.As(err, &e) && accountErrText[e] != "" {
		return errors.New(accountErrText[e])
	}
	return err
}

func listAccounts(ctx context.Context, accounts *services.Accounts, w io.Writer) error {
	rows, err := accounts.List(ctx)
	if err != nil {
		return err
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
