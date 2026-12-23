package main

import (
	"bytes"
	"cmp"
	"io/fs"
	"log/slog"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

const testJWTSecret = "seed-test-jwt-secret-0123456789abcdef"

// testDSN OpenIsolatedTestDB ile aynı veritabanını, verilen şemaya yönlenmiş olarak döner.
func testDSN(t *testing.T, schema string) string {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		dsn = repository.DefaultTestDatabaseURL
	}
	u, err := url.Parse(dsn)
	require.NoError(t, err)
	q := u.Query()
	q.Set("search_path", schema)
	u.RawQuery = q.Encode()
	return u.String()
}

// isolatedDB temiz ve migrate edilmiş bir test şeması döner (RequireTestDatabase korumalı).
func isolatedDB(t *testing.T, schema string) (*gorm.DB, string) {
	t.Helper()
	db, err := repository.OpenIsolatedTestDB(schema)
	require.NoError(t, err)
	return db, testDSN(t, schema)
}

func countRows(t *testing.T, db *gorm.DB, model any) int64 {
	t.Helper()
	var n int64
	require.NoError(t, db.Model(model).Count(&n).Error)
	return n
}

func discardLogger() *slog.Logger { return slog.New(slog.NewTextHandler(&bytes.Buffer{}, nil)) }

// env bir getenv işlevi üretir.
func env(kv map[string]string) func(string) string {
	return func(k string) string { return kv[k] }
}

func TestValidateDemoOptions(t *testing.T) {
	cases := []struct {
		name string
		opts demoOptions
		ok   bool
	}{
		{"varsayılan", demoOptions{Teams: 3, Questions: 3}, true},
		{"en az grup", demoOptions{Teams: 2, Questions: 1}, true},
		{"en çok grup", demoOptions{Teams: 20, Questions: 10}, true},
		{"tek grup", demoOptions{Teams: 1, Questions: 3}, false},
		{"21 grup", demoOptions{Teams: 21, Questions: 3}, false},
		{"0 soru", demoOptions{Teams: 3, Questions: 0}, false},
		{"11 soru", demoOptions{Teams: 3, Questions: 11}, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			err := c.opts.validate()
			require.Equal(t, c.ok, err == nil, "%v", err)
		})
	}
}

func TestCanonicalIdentitiesUnique(t *testing.T) {
	colors := map[string]bool{}
	pairs := map[teamIdentity]bool{}
	for i := 0; i < 20; i++ {
		id := canonicalIdentity(i)
		require.False(t, colors[id.Color], "renk tekrarı %s", id.Color)
		require.False(t, pairs[teamIdentity{Shape: id.Shape, Fill: id.Fill}], "şekil+dolgu tekrarı %v", id)
		colors[id.Color] = true
		pairs[teamIdentity{Shape: id.Shape, Fill: id.Fill}] = true
	}
	require.Equal(t, teamIdentity{Color: "team-1", Shape: "circle", Fill: "solid"}, canonicalIdentity(0))
	require.Equal(t, teamIdentity{Color: "team-11", Shape: "circle", Fill: "ring"}, canonicalIdentity(10))
}

func TestJoinCodeFormat(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 500; i++ {
		c, err := generateJoinCode()
		require.NoError(t, err)
		require.Len(t, c, joinCodeLen)
		for _, r := range c {
			require.True(t, strings.ContainsRune(crockfordAlphabet, r), "alfabe dışı karakter %q", r)
		}
		require.False(t, seen[c])
		seen[c] = true
	}
	require.Equal(t, "ABCD-EFGH", displayJoinCode("ABCDEFGH"))
}

func TestReadAdminEnv(t *testing.T) {
	a, err := readAdminEnv(env(map[string]string{}))
	require.NoError(t, err)
	require.False(t, a.present)

	_, err = readAdminEnv(env(map[string]string{"SEED_ADMIN_EMAIL": "a@b.co"}))
	require.Error(t, err, "şifresiz e-posta reddedilmeli")

	_, err = readAdminEnv(env(map[string]string{"SEED_ADMIN_EMAIL": "a@b.co", "SEED_ADMIN_PASSWORD": "kisa"}))
	require.Error(t, err, "kısa şifre reddedilmeli")
	require.NotContains(t, err.Error(), "kisa", "hata mesajı şifreyi içermemeli")

	_, err = readAdminEnv(env(map[string]string{"SEED_ADMIN_EMAIL": "bozuk-eposta", "SEED_ADMIN_PASSWORD": "gecici-sifre-2026"}))
	require.Error(t, err)

	a, err = readAdminEnv(env(map[string]string{"SEED_ADMIN_EMAIL": " Admin@Example.COM ", "SEED_ADMIN_PASSWORD": "gecici-sifre-2026"}))
	require.NoError(t, err)
	require.True(t, a.present)
	require.Equal(t, "admin@example.com", a.email)
	require.Equal(t, defaultAdminName, a.name)
}

func TestRunProductionRefusesDemo(t *testing.T) {
	var out, errb bytes.Buffer
	code := run(nil, env(map[string]string{
		"APP_ENV":      "production",
		"JWT_SECRET":   testJWTSecret,
		"DATABASE_URL": "postgres://sorla:x@127.0.0.1:1/sorla_test?sslmode=disable",
	}), &out, &errb)
	require.NotEqual(t, 0, code)
	require.Contains(t, errb.String(), "demo veri üretilmez")
	require.Empty(t, out.String())
}

func TestRunProductionRefusesDemoFlags(t *testing.T) {
	var out, errb bytes.Buffer
	code := run([]string{"--teams", "4"}, env(map[string]string{
		"APP_ENV":             "production",
		"JWT_SECRET":          testJWTSecret,
		"DATABASE_URL":        "postgres://sorla:x@127.0.0.1:1/sorla_test?sslmode=disable",
		"SEED_ADMIN_EMAIL":    "admin@example.com",
		"SEED_ADMIN_PASSWORD": "gecici-sifre-2026",
	}), &out, &errb)
	require.NotEqual(t, 0, code)
	require.Contains(t, errb.String(), "kabul edilmez")
}

func TestRunResetPasswordRejectsDemoFlags(t *testing.T) {
	var out, errb bytes.Buffer
	code := run([]string{"-reset-admin-password", "--teams", "4"}, env(map[string]string{
		"DATABASE_URL": "postgres://sorla:x@127.0.0.1:1/sorla_test?sslmode=disable",
	}), &out, &errb)
	require.Equal(t, exitUsage, code)
}

func TestRunResetPasswordNeedsAdminEnv(t *testing.T) {
	var out, errb bytes.Buffer
	code := run([]string{"-reset-admin-password"}, env(map[string]string{
		"DATABASE_URL": "postgres://sorla:x@127.0.0.1:1/sorla_test?sslmode=disable",
	}), &out, &errb)
	require.Equal(t, exitError, code)
	require.Contains(t, errb.String(), "SEED_ADMIN_PASSWORD")
}

func TestEnsureAdminIdempotent(t *testing.T) {
	db, _ := isolatedDB(t, "test_seed_admin")
	in := adminEnv{present: true, email: "admin@example.com", name: "Yönetici", password: "gecici-sifre-2026"}

	created, err := ensureAdmin(db, in)
	require.NoError(t, err)
	require.True(t, created)

	created, err = ensureAdmin(db, in)
	require.NoError(t, err)
	require.False(t, created)
	other := in
	other.email = "other@example.com"
	created, err = ensureAdmin(db, other)
	require.NoError(t, err)
	require.False(t, created, "ilk hesap varken ensureAdmin ikinci hesap açmaz (account create açar)")
	require.Equal(t, int64(1), countRows(t, db, &models.User{}))

	var u models.User
	require.NoError(t, db.First(&u).Error)
	require.NotEqual(t, in.password, u.PasswordHash)
	require.NoError(t, bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(in.password)))
	require.Equal(t, 1, u.TokenVersion)
}

func TestResetAdminPassword(t *testing.T) {
	db, _ := isolatedDB(t, "test_seed_reset")
	in := adminEnv{present: true, email: "admin@example.com", name: "Yönetici", password: "gecici-sifre-2026"}
	require.Error(t, resetAdminPassword(db, in), "hesap yokken hata vermeli")

	_, err := ensureAdmin(db, in)
	require.NoError(t, err)
	locked := time.Now().Add(time.Hour)
	require.NoError(t, db.Model(&models.User{}).Where("true").Updates(map[string]any{"failed_login_count": 7, "locked_until": locked}).Error)

	// Başka bir hesap sıfırlamadan etkilenmez (S42).
	other := models.User{Email: "diger@example.com", Name: "D", PasswordHash: "h", TokenVersion: 1}
	require.NoError(t, db.Create(&other).Error)
	in.password = "yeni-sifre-2026-uzun"
	require.NoError(t, resetAdminPassword(db, in))
	require.NoError(t, db.First(&other, "id = ?", other.ID).Error)
	require.Equal(t, "h", other.PasswordHash)
	require.Equal(t, 1, other.TokenVersion)
	var u models.User
	require.NoError(t, db.First(&u, "email = ?", in.email).Error)
	require.NoError(t, bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(in.password)))
	require.Equal(t, 2, u.TokenVersion, "token sürümü artmalı")
	require.Zero(t, u.FailedLoginCount)
	require.Nil(t, u.LockedUntil)
}

func TestSeedDemoIdempotent(t *testing.T) {
	db, _ := isolatedDB(t, "test_seed_demo")
	logger := discardLogger()
	_, err := seedDemo(db, demoOptions{Teams: 3, Questions: 3}, logger)
	require.ErrorContains(t, err, "hesap yok", "demo bir hesaba ait olmalı (S42)")
	_, err = ensureAdmin(db, adminEnv{present: true, email: "demo@example.com", name: "Demo", password: "gecici-sifre-2026"})
	require.NoError(t, err)

	first, err := seedDemo(db, demoOptions{Teams: 3, Questions: 3}, logger)
	require.NoError(t, err)
	require.True(t, first.Created)
	require.Len(t, first.Teams, 3)
	requireCounts(t, db, 1, 3, 3, 12)

	second, err := seedDemo(db, demoOptions{Teams: 3, Questions: 3}, logger)
	require.NoError(t, err)
	require.False(t, second.Created)
	require.Equal(t, first.QuizID, second.QuizID)
	require.Equal(t, first.CompetitionID, second.CompetitionID)
	require.Equal(t, codesOf(first), codesOf(second), "grup kodları yeniden üretilmemeli")
	requireCounts(t, db, 1, 3, 3, 12)

	// Grup sayısı artınca eksikler eklenir, mevcut kodlar korunur.
	grown, err := seedDemo(db, demoOptions{Teams: 5, Questions: 3}, logger)
	require.NoError(t, err)
	require.Len(t, grown.Teams, 5)
	require.Equal(t, codesOf(first), codesOf(grown)[:3])
	requireCounts(t, db, 1, 5, 3, 12)
	requireUniqueIdentities(t, db)

	// Azalınca fazlalar silinmez.
	shrunk, err := seedDemo(db, demoOptions{Teams: 2, Questions: 3}, logger)
	require.NoError(t, err)
	require.Len(t, shrunk.Teams, 5)
	requireCounts(t, db, 1, 5, 3, 12)

	// Soru sayısı artınca eksik sorular eklenir; her soruda tam bir doğru şık vardır.
	more, err := seedDemo(db, demoOptions{Teams: 5, Questions: 6}, logger)
	require.NoError(t, err)
	require.Equal(t, 6, more.Questions)
	requireCounts(t, db, 1, 5, 6, 24)
	requireOneCorrectPerQuestion(t, db)
}

func TestRunDevDemoTwiceAndProductionAdmin(t *testing.T) {
	_, dsn := isolatedDB(t, "test_seed_run")
	uploads := t.TempDir()
	base := map[string]string{"DATABASE_URL": dsn, "JWT_SECRET": testJWTSecret, "UPLOAD_DIR": uploads,
		"SEED_ADMIN_EMAIL": "dev@example.com", "SEED_ADMIN_PASSWORD": "gecici-sifre-2026"}

	var out1, err1 bytes.Buffer
	require.Equal(t, exitOK, run([]string{"--teams", "4", "--questions", "2"}, env(base), &out1, &err1), err1.String())
	require.Contains(t, out1.String(), "Demo quiz oluşturuldu")

	var out2, err2 bytes.Buffer
	require.Equal(t, exitOK, run([]string{"--teams", "4", "--questions", "2"}, env(base), &out2, &err2), err2.String())
	require.Contains(t, out2.String(), "Demo quiz mevcut")

	db, err := repository.Open(dsn)
	require.NoError(t, err)
	requireCounts(t, db, 1, 4, 2, 8)
	requireUniqueIdentities(t, db)
	requireSoundPacks(t, db, uploads)

	// Üretimde yalnızca ilk yönetici oluşturulur; demo üretilmez. Şema boş başlar: üretim yolu
	// AutoMigrate değil sürümlü SQL migration'larıdır.
	pre, prodDSN := isolatedDB(t, "test_seed_run_prod")
	require.NoError(t, pre.Exec(`DROP SCHEMA test_seed_run_prod CASCADE; CREATE SCHEMA test_seed_run_prod`).Error)
	prod := map[string]string{
		"APP_ENV":             "production",
		"UPLOAD_DIR":          t.TempDir(),
		"DATABASE_URL":        prodDSN,
		"JWT_SECRET":          testJWTSecret,
		"SEED_ADMIN_EMAIL":    "Admin@Example.com",
		"SEED_ADMIN_PASSWORD": "gecici-sifre-2026",
	}
	for i := 0; i < 2; i++ {
		var out, errb bytes.Buffer
		require.Equal(t, exitOK, run(nil, env(prod), &out, &errb), errb.String())
		require.NotContains(t, out.String(), "Demo quiz")
		require.NotContains(t, errb.String(), "gecici-sifre-2026")
	}
	pdb, err := repository.Open(prodDSN)
	require.NoError(t, err)
	require.Equal(t, int64(1), countRows(t, pdb, &models.User{}))
	require.Equal(t, int64(0), countRows(t, pdb, &models.Quiz{}))
}

// requireCounts quiz, hazır grup, soru ve şık sayılarını doğrular.
func requireCounts(t *testing.T, db *gorm.DB, quizzes, teams, questions, options int64) {
	t.Helper()
	require.Equal(t, quizzes, countRows(t, db, &models.Quiz{}), "quizzes")
	require.Equal(t, quizzes, countRows(t, db, &models.Competition{}), "competitions")
	require.Equal(t, quizzes, countRows(t, db, &models.CompetitionStage{}), "competition_stages")
	require.Equal(t, teams, countRows(t, db, &models.CompetitionTeam{}), "competition_teams")
	require.Equal(t, questions, countRows(t, db, &models.Question{}), "questions")
	require.Equal(t, options, countRows(t, db, &models.Option{}), "options")
}

func codesOf(s demoSummary) []string {
	out := make([]string, 0, len(s.Teams))
	for _, t := range s.Teams {
		out = append(out, t.Code)
	}
	return out
}

// requireUniqueIdentities etaptaki grupların renk ve (şekil, dolgu) kimliklerinin benzersizliğini doğrular.
func requireUniqueIdentities(t *testing.T, db *gorm.DB) {
	t.Helper()
	var teams []models.CompetitionTeam
	require.NoError(t, db.Find(&teams).Error)
	colors := map[string]bool{}
	pairs := map[string]bool{}
	for _, tm := range teams {
		require.False(t, colors[tm.Color], "renk tekrarı %s", tm.Color)
		key := tm.Shape + "/" + tm.Fill
		require.False(t, pairs[key], "şekil+dolgu tekrarı %s", key)
		colors[tm.Color] = true
		pairs[key] = true
	}
}

func requireOneCorrectPerQuestion(t *testing.T, db *gorm.DB) {
	t.Helper()
	var bad int64
	require.NoError(t, db.Raw(`SELECT COUNT(*) FROM (
		SELECT q.id FROM questions q JOIN options o ON o.question_id = q.id
		GROUP BY q.id HAVING COUNT(o.id) <> 4 OR COUNT(o.id) FILTER (WHERE o.is_correct) <> 1) x`).Scan(&bad).Error)
	require.Equal(t, int64(0), bad)
}

// requireSoundPacks iki çalıştırmadan sonra her paketin tek sistem teması, 13 ses yuvası ve diskte
// dosyası olduğunu, fazladan medya kaydı olmadığını doğrular (tekrar çalıştırma çoğaltmaz).
func requireSoundPacks(t *testing.T, db *gorm.DB, uploads string) {
	t.Helper()
	var themes []models.Theme
	require.NoError(t, db.Where("owner_id IS NULL").Order("name").Find(&themes).Error)
	require.Len(t, themes, len(soundPacks))
	used := map[string]bool{}
	for _, th := range themes {
		var assets []models.ThemeAsset
		require.NoError(t, db.Where("theme_id = ?", th.ID).Find(&assets).Error)
		require.Len(t, assets, soundPackSlots, th.Name)
		i := slices.IndexFunc(soundPacks, func(p soundPack) bool { return p.name == th.Name })
		require.NotEqual(t, -1, i, th.Name)
		require.Equal(t, cmp.Or(soundPacks[i].style, "stamp"), th.Style, th.Name)
		require.Equal(t, cmp.Or(soundPacks[i].font, "system"), th.FontFamily, th.Name)
		for _, a := range assets {
			used[a.MediaAssetID.String()] = true
		}
	}
	// Paketlerde ortak dosya (aynı sha256) tek medya kaydıdır.
	var media []models.MediaAsset
	require.NoError(t, db.Where("owner_id IS NULL").Find(&media).Error)
	require.Len(t, media, len(used))
	for _, m := range media {
		require.Equal(t, "audio", m.Kind)
		require.Equal(t, "audio/mpeg", m.Mime)
		_, err := os.Stat(filepath.Join(uploads, m.StorageKey[:2], m.StorageKey))
		require.NoError(t, err, m.StorageKey)
	}
}

func TestSoundPacksValid(t *testing.T) {
	want := []string{"sound_answer", "sound_board", "sound_correct", "sound_final", "sound_join", "sound_lock",
		"sound_offline", "sound_question", "sound_stage", "sound_start", "sound_tick", "sound_tick_end", "sound_wrong"}
	for _, p := range soundPacks {
		require.NoError(t, p.colors.CheckContrast(), p.name)
		if p.style != "" {
			require.Contains(t, models.ThemeStyles, p.style, p.name)
		}
		entries, err := fs.ReadDir(soundFS, "sounds/"+p.dir)
		require.NoError(t, err)
		var got []string
		for _, e := range entries {
			got = append(got, strings.TrimSuffix(e.Name(), ".mp3"))
		}
		require.Equal(t, want, got, p.dir)
	}
}

// Üretimde yönetici bilgisi olmadan yalnız ses paketleri açılır (ops/deploy.sh); ikinci çalıştırma yazmaz.
func TestRunSoundPacksProductionWithoutAdmin(t *testing.T) {
	pre, dsn := isolatedDB(t, "test_seed_packs_prod")
	require.NoError(t, pre.Exec(`DROP SCHEMA test_seed_packs_prod CASCADE; CREATE SCHEMA test_seed_packs_prod`).Error)
	uploads := t.TempDir()
	prod := map[string]string{"APP_ENV": "production", "DATABASE_URL": dsn, "JWT_SECRET": testJWTSecret, "UPLOAD_DIR": uploads}

	var out, errb bytes.Buffer
	require.Equal(t, exitOK, run([]string{"sound-packs"}, env(prod), &out, &errb), errb.String())
	require.Contains(t, out.String(), "oluşturuldu Sorla Sade, Sorla Egzotik, Sorla Gerilim, Sorla Kalem")
	out.Reset()
	require.Equal(t, exitOK, run([]string{"sound-packs"}, env(prod), &out, &errb), errb.String())
	require.Contains(t, out.String(), "mevcut")

	db, err := repository.Open(dsn)
	require.NoError(t, err)
	requireSoundPacks(t, db, uploads)
	require.Zero(t, countRows(t, db, &models.User{}), "yönetici açılmamalı")
	require.Equal(t, exitUsage, run([]string{"sound-packs", "x"}, env(prod), &out, &errb))

	// Dosyası değişmiş paket: sistem teması ve aynı stildeki hesap teması yeni sese geçer, özel sesler korunur.
	var system models.Theme
	require.NoError(t, db.Where("owner_id IS NULL AND style = 'cyberpunk'").Take(&system).Error)
	var slot models.ThemeAsset
	require.NoError(t, db.Where("theme_id = ? AND kind = 'sound_correct'", system.ID).Take(&slot).Error)
	current := slot.MediaAssetID
	old := models.MediaAsset{Kind: "audio", Mime: "audio/mpeg", StorageKey: "eski.mp3", OriginalName: "eski.mp3", SizeBytes: 1, SHA256: strings.Repeat("0", 64)}
	require.NoError(t, db.Create(&old).Error)
	require.NoError(t, db.Model(&slot).Update("media_asset_id", old.ID).Error)
	owner := models.User{Email: "paket@example.test", PasswordHash: "x", Name: "Paket"}
	require.NoError(t, db.Create(&owner).Error)
	mine := func(style, name string, mediaID uuid.UUID) models.ThemeAsset {
		th := models.Theme{OwnerID: &owner.ID, Name: name, Colors: system.Colors, FontFamily: "system", Style: style}
		require.NoError(t, db.Create(&th).Error)
		a := models.ThemeAsset{ThemeID: th.ID, Kind: "sound_correct", MediaAssetID: mediaID}
		require.NoError(t, db.Create(&a).Error)
		return a
	}
	same := mine("cyberpunk", "Eski", old.ID)
	other := mine("stamp", "Farklı stil", old.ID)
	var customAudio models.MediaAsset
	require.NoError(t, db.Where("id NOT IN ?", []uuid.UUID{current, old.ID}).Take(&customAudio).Error)
	custom := mine("cyberpunk", "Özel", customAudio.ID)
	before := countRows(t, db, &models.MediaAsset{})
	out.Reset()
	require.Equal(t, exitOK, run([]string{"sound-packs"}, env(prod), &out, &errb), errb.String())
	require.Contains(t, out.String(), "yenilendi Sorla Cyberpunk\n")
	for _, tc := range []struct{ id, want uuid.UUID }{{slot.ID, current}, {same.ID, current}, {other.ID, old.ID}, {custom.ID, customAudio.ID}} {
		var got models.ThemeAsset
		require.NoError(t, db.Take(&got, "id = ?", tc.id).Error)
		require.Equal(t, tc.want, got.MediaAssetID)
	}

	// Rengi değişmiş stil: sistem teması ve hesap kopyası yeni görünüme geçer, stamp teması hesabın renginde kalır.
	stale := models.JSON(`{"background":"#ffffff","surface":"#f3f4f6","text":"#16181d","primary":"#2f4fb5","on_primary":"#ffffff","accent":"#2f4fb5"}`)
	require.NoError(t, db.Model(&models.Theme{}).Where("style = 'minimal'").Updates(map[string]any{"colors": stale, "font_family": "system_ui"}).Error)
	for _, style := range []string{"minimal", "stamp"} {
		require.NoError(t, db.Create(&models.Theme{OwnerID: &owner.ID, Name: "Renk " + style, Colors: stale, FontFamily: "system_ui", Style: style}).Error)
	}
	out.Reset()
	require.Equal(t, exitOK, run([]string{"sound-packs"}, env(prod), &out, &errb), errb.String())
	require.Contains(t, out.String(), "yenilendi Sorla Minimal\n")
	var looks []models.Theme
	require.NoError(t, db.Where("style = 'minimal'").Find(&looks).Error)
	require.Len(t, looks, 2)
	for _, th := range looks {
		require.Contains(t, string(th.Colors), "#c23c0b", th.Name)
		require.Equal(t, "system", th.FontFamily, th.Name)
	}
	var kept models.Theme
	require.NoError(t, db.Where("name = 'Renk stamp'").Take(&kept).Error)
	require.JSONEq(t, string(stale), string(kept.Colors))
	require.Equal(t, "system_ui", kept.FontFamily)

	out.Reset()
	require.Equal(t, exitOK, run([]string{"sound-packs"}, env(prod), &out, &errb), errb.String())
	require.Contains(t, out.String(), "değişiklik yok")
	require.Equal(t, before, countRows(t, db, &models.MediaAsset{}))
}
