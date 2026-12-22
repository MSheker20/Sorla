package main

import (
	"cmp"
	"context"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"strings"

	"github.com/MSheker20/Sorla/backend/internal/config"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/MSheker20/Sorla/backend/pkg/mediaproc"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// Sorla ses paketleri sistem teması olarak açılır (owner_id NULL; S42). Hesap temaları stüdyoda
// "Ses paketi uygula" ile bu temaların ses medyasına referans verir. Dosyalar: sounds/<paket>/sound_<yuva>.mp3.
//
//go:embed sounds
var soundFS embed.FS

// soundPackSlots her pakette beklenen yuva sayısıdır (theme_assets.kind sound_*).
const soundPackSlots = 13

type soundPack struct {
	dir    string
	name   string
	style  string // boşsa stamp
	font   string // boşsa system
	colors services.ThemeColors
}

// soundPacks ses paketleri ve stil temaları. İlk dördünün renkleri stüdyo şablonlarıyla aynıdır: Sade = Kâğıt, Egzotik = Mürekkep,
// Gerilim = Gece, Kalem = Defter (themeTemplates.ts).
var soundPacks = []soundPack{
	{dir: "sade", name: "Sorla Sade", colors: services.ThemeColors{Background: "#fbf7ee", Surface: "#f1ebdc",
		Text: "#1f1a14", Primary: "#b8431a", OnPrimary: "#fbf7ee", Accent: "#b8431a"}},
	{dir: "egzotik", name: "Sorla Egzotik", colors: services.ThemeColors{Background: "#14110d", Surface: "#221d17",
		Text: "#f3ecdc", Primary: "#e0894f", OnPrimary: "#14110d", Accent: "#e0894f"}},
	{dir: "gerilim", name: "Sorla Gerilim", colors: services.ThemeColors{Background: "#0f1420", Surface: "#1a2132",
		Text: "#eef2fa", Primary: "#8db3ff", OnPrimary: "#0f1420", Accent: "#ffb86b"}},
	{dir: "kalem", name: "Sorla Kalem", colors: services.ThemeColors{Background: "#f4f8fc", Surface: "#e4edf7",
		Text: "#14202e", Primary: "#1f5fae", OnPrimary: "#f4f8fc", Accent: "#b4400a"}},
	// Stil temaları (DESIGN §4.1a): stilin kendi ses paketi + stilin önerilen görünümü (frontend themeStyles.ts ile aynı).
	{dir: "minimal", name: "Sorla Minimal", style: "minimal", font: "system_ui", colors: services.ThemeColors{Background: "#ffffff",
		Surface: "#f3f4f6", Text: "#16181d", Primary: "#2f4fb5", OnPrimary: "#ffffff", Accent: "#2f4fb5"}},
	{dir: "chalk", name: "Sorla Kara Tahta", style: "chalk", font: "nunito", colors: services.ThemeColors{Background: "#131c18",
		Surface: "#1f2c26", Text: "#f1f3ee", Primary: "#e9c46a", OnPrimary: "#131c18", Accent: "#9ccfb0"}},
	{dir: "cyberpunk", name: "Sorla Cyberpunk", style: "cyberpunk", font: "system", colors: services.ThemeColors{Background: "#100c18",
		Surface: "#1e162e", Text: "#f4efff", Primary: "#22e6ff", OnPrimary: "#100c18", Accent: "#ff5cc8"}},
	{dir: "arcade", name: "Sorla Arcade", style: "arcade", font: "lexend", colors: services.ThemeColors{Background: "#000000",
		Surface: "#14142b", Text: "#ffffff", Primary: "#ffd400", OnPrimary: "#000000", Accent: "#ff5470"}},
	{dir: "studio", name: "Sorla TV Stüdyosu", style: "studio", font: "system", colors: services.ThemeColors{Background: "#170d12",
		Surface: "#2a1820", Text: "#fff6ee", Primary: "#ff9d6b", OnPrimary: "#170d12", Accent: "#ffc9a3"}},
	{dir: "space", name: "Sorla Uzay", style: "space", font: "system", colors: services.ThemeColors{Background: "#070b1a",
		Surface: "#141b36", Text: "#eef2fa", Primary: "#8db3ff", OnPrimary: "#070b1a", Accent: "#ffb86b"}},
}

// runSoundPacks `seed sound-packs`: yalnız eksik ses paketlerini açar; yönetici bilgisi ve demo yoktur,
// üretimde de çalışır (ops/deploy.sh). Paketler varsa hiçbir şey yazmaz.
func runSoundPacks(args []string, getenv func(string) string, stdout, stderr io.Writer) int {
	if len(args) > 0 {
		fmt.Fprintln(stderr, "kullanım: seed sound-packs")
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
	created, err := ensureSoundPacks(context.Background(), db, uploadDir(getenv, cfg.IsProduction()))
	if err != nil {
		fmt.Fprintln(stderr, "seed sound-packs:", err)
		return exitError
	}
	if len(created) == 0 {
		fmt.Fprintln(stdout, "ses paketleri: mevcut, değişiklik yok")
	} else {
		fmt.Fprintf(stdout, "ses paketleri: oluşturuldu %s\n", strings.Join(created, ", "))
	}
	return exitOK
}

// uploadDir API ile aynı kökü seçer (cmd/api newMedia): UPLOAD_DIR, yoksa üretimde /uploads, geliştirmede ./uploads.
func uploadDir(getenv func(string) string, production bool) string {
	if d := getenv("UPLOAD_DIR"); d != "" {
		return d
	}
	if production {
		return "/uploads"
	}
	return "./uploads"
}

// ensureSoundPacks eksik ses paketi sistem temalarını açar; adı zaten olan pakete dokunmaz.
// Yarıda kalan bir çalıştırmanın yüklediği sistem medyası sha256 ile yeniden kullanılır.
func ensureSoundPacks(ctx context.Context, db *gorm.DB, dir string) (created []string, err error) {
	st, err := mediaproc.NewStorage(dir)
	if err != nil {
		return nil, fmt.Errorf("upload storage: %w", err)
	}
	media := services.NewMedia(services.MediaOptions{Store: repository.New(db), Storage: st})
	for _, p := range soundPacks {
		var n int64
		if err := db.WithContext(ctx).Model(&models.Theme{}).Where("owner_id IS NULL AND name = ?", p.name).Count(&n).Error; err != nil {
			return created, fmt.Errorf("find theme %s: %w", p.name, err)
		}
		if n > 0 {
			continue
		}
		assets, err := uploadPack(ctx, db, media, p.dir)
		if err != nil {
			return created, err
		}
		if err := createSystemTheme(ctx, db, p, assets); err != nil {
			return created, err
		}
		created = append(created, p.name)
	}
	return created, nil
}

func uploadPack(ctx context.Context, db *gorm.DB, media *services.Media, dir string) (map[string]uuid.UUID, error) {
	entries, err := fs.ReadDir(soundFS, "sounds/"+dir)
	if err != nil {
		return nil, fmt.Errorf("read pack %s: %w", dir, err)
	}
	assets := map[string]uuid.UUID{}
	for _, e := range entries {
		kind, ok := strings.CutSuffix(e.Name(), ".mp3")
		if !ok || !strings.HasPrefix(kind, "sound_") {
			return nil, fmt.Errorf("pack %s: unexpected file %s", dir, e.Name())
		}
		data, err := soundFS.ReadFile("sounds/" + dir + "/" + e.Name())
		if err != nil {
			return nil, fmt.Errorf("read %s/%s: %w", dir, e.Name(), err)
		}
		sum := sha256.Sum256(data)
		var ids []uuid.UUID
		if err := db.WithContext(ctx).Model(&models.MediaAsset{}).
			Where("owner_id IS NULL AND kind = 'audio' AND sha256 = ?", hex.EncodeToString(sum[:])).
			Limit(1).Pluck("id", &ids).Error; err != nil {
			return nil, fmt.Errorf("find media %s/%s: %w", dir, e.Name(), err)
		}
		if len(ids) == 1 {
			assets[kind] = ids[0]
			continue
		}
		item, err := media.Upload(ctx, services.UploadInput{Data: data, OriginalName: "sorla-" + dir + "-" + e.Name(), Kind: "audio"})
		if err != nil {
			return nil, fmt.Errorf("upload %s/%s: %w", dir, e.Name(), err)
		}
		assets[kind] = item.Asset.ID
	}
	if len(assets) != soundPackSlots {
		return nil, fmt.Errorf("pack %s: %d slots, want %d", dir, len(assets), soundPackSlots)
	}
	return assets, nil
}

func createSystemTheme(ctx context.Context, db *gorm.DB, p soundPack, assets map[string]uuid.UUID) error {
	raw, err := json.Marshal(p.colors)
	if err != nil {
		return fmt.Errorf("marshal colors: %w", err)
	}
	return db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		t := models.Theme{Name: p.name, Colors: models.JSON(raw), FontFamily: cmp.Or(p.font, "system"), Style: cmp.Or(p.style, models.ThemeStyleStamp)}
		if err := tx.Create(&t).Error; err != nil {
			return fmt.Errorf("create theme %s: %w", p.name, err)
		}
		rows := make([]models.ThemeAsset, 0, len(assets))
		for kind, id := range assets {
			rows = append(rows, models.ThemeAsset{ThemeID: t.ID, Kind: kind, MediaAssetID: id})
		}
		if err := tx.Create(&rows).Error; err != nil {
			return fmt.Errorf("create theme assets %s: %w", p.name, err)
		}
		return nil
	})
}
