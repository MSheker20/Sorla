package main

import (
	"bytes"
	"log/slog"
	"net/url"
	"os"
	"strings"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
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
		{"varsayılan", demoOptions{Teams: 3, Questions: 3, PIN: "817364"}, true},
		{"en az grup", demoOptions{Teams: 2, Questions: 1, PIN: "817364"}, true},
		{"en çok grup", demoOptions{Teams: 20, Questions: 10, PIN: "817364"}, true},
		{"tek grup", demoOptions{Teams: 1, Questions: 3, PIN: "817364"}, false},
		{"21 grup", demoOptions{Teams: 21, Questions: 3, PIN: "817364"}, false},
		{"0 soru", demoOptions{Teams: 3, Questions: 0, PIN: "817364"}, false},
		{"11 soru", demoOptions{Teams: 3, Questions: 11, PIN: "817364"}, false},
		{"5 haneli PIN", demoOptions{Teams: 3, Questions: 3, PIN: "81736"}, false},
		{"harf içeren PIN", demoOptions{Teams: 3, Questions: 3, PIN: "81a364"}, false},
		{"zayıf PIN (ardışık)", demoOptions{Teams: 3, Questions: 3, PIN: "123456"}, false},
		{"zayıf PIN (aynı)", demoOptions{Teams: 3, Questions: 3, PIN: "111111"}, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			err := c.opts.validate()
			require.Equal(t, c.ok, err == nil, "%v", err)
		})
	}
}

func TestValidateHostPIN(t *testing.T) {
	require.Error(t, validateHostPIN("98765432"), "azalan ardışık reddedilmeli")
	require.Error(t, validateHostPIN("00000000"), "tek tip reddedilmeli")
	require.NoError(t, validateHostPIN("24680135"))
	require.NoError(t, validateHostPIN("482916"))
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

func TestRunWeakPINIsUsageError(t *testing.T) {
	var out, errb bytes.Buffer
	code := run([]string{"--pin", "123456"}, env(map[string]string{
		"DATABASE_URL": "postgres://sorla:x@127.0.0.1:1/sorla_test?sslmode=disable",
	}), &out, &errb)
	require.Equal(t, exitUsage, code)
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
	require.Equal(t, int64(1), countRows(t, db, &models.User{}))

	var u models.User
	require.NoError(t, db.First(&u).Error)
	require.NotEqual(t, in.password, u.PasswordHash)
	require.NoError(t, bcrypt.CompareHashAndPassword([]byte(u.PasswordHash), []byte(in.password)))
	require.Equal(t, 1, u.TokenVersion)
}

func TestSeedDemoIdempotent(t *testing.T) {
	db, _ := isolatedDB(t, "test_seed_demo")
	logger := discardLogger()

	first, err := seedDemo(db, demoOptions{Teams: 3, Questions: 3, PIN: "817364"}, false, logger)
	require.NoError(t, err)
	require.True(t, first.Created)
	require.True(t, first.PINSet)
	require.Equal(t, "817364", first.PIN)
	require.Equal(t, models.CompetitionReady, first.Status)
	require.Len(t, first.Teams, 3)
	requireCounts(t, db, 1, 1, 3, 3, 3, 12)

	second, err := seedDemo(db, demoOptions{Teams: 3, Questions: 3, PIN: "817364"}, false, logger)
	require.NoError(t, err)
	require.False(t, second.Created)
	require.False(t, second.PINSet, "PIN açıkça verilmedi, değişmemeli")
	require.Equal(t, first.CompetitionID, second.CompetitionID)
	require.Equal(t, codesOf(first), codesOf(second), "grup kodları yeniden üretilmemeli")
	requireCounts(t, db, 1, 1, 3, 3, 3, 12)

	// Grup sayısı artınca eksikler eklenir, mevcut kodlar korunur.
	grown, err := seedDemo(db, demoOptions{Teams: 5, Questions: 3, PIN: "817364"}, false, logger)
	require.NoError(t, err)
	require.Len(t, grown.Teams, 5)
	require.Equal(t, codesOf(first), codesOf(grown)[:3])
	requireCounts(t, db, 1, 1, 5, 5, 3, 12)
	requireUniqueIdentities(t, db)

	// Azalınca fazlalar silinmez.
	shrunk, err := seedDemo(db, demoOptions{Teams: 2, Questions: 3, PIN: "817364"}, false, logger)
	require.NoError(t, err)
	require.Len(t, shrunk.Teams, 5)
	requireCounts(t, db, 1, 1, 5, 5, 3, 12)

	// Soru sayısı artınca eksik sorular eklenir; her soruda tam bir doğru şık vardır.
	more, err := seedDemo(db, demoOptions{Teams: 5, Questions: 6, PIN: "817364"}, false, logger)
	require.NoError(t, err)
	require.Equal(t, 6, more.Questions)
	requireCounts(t, db, 1, 1, 5, 5, 6, 24)
	requireOneCorrectPerQuestion(t, db)
}

func TestSeedDemoPINExplicitUpdate(t *testing.T) {
	db, _ := isolatedDB(t, "test_seed_pin")
	logger := discardLogger()
	_, err := seedDemo(db, demoOptions{Teams: 2, Questions: 1, PIN: "817364"}, false, logger)
	require.NoError(t, err)

	var comp models.Competition
	require.NoError(t, db.First(&comp).Error)
	require.NoError(t, db.Create(&models.HostPINAttempt{CompetitionID: comp.ID, ClientKey: "203.0.113.7", FailedCount: 3}).Error)

	s, err := seedDemo(db, demoOptions{Teams: 2, Questions: 1, PIN: "482916"}, true, logger)
	require.NoError(t, err)
	require.True(t, s.PINSet)

	var attempts int64
	require.NoError(t, db.Model(&models.HostPINAttempt{}).Count(&attempts).Error)
	require.Zero(t, attempts, "PIN sıfırlanınca host_pin_attempts temizlenmeli")

	var c models.Competition
	require.NoError(t, db.First(&c).Error)
	require.NotNil(t, c.HostPINHash)
	require.NoError(t, bcrypt.CompareHashAndPassword([]byte(*c.HostPINHash), []byte("482916")))
}

func TestSeedDemoRefusesGrowingLiveCompetition(t *testing.T) {
	db, _ := isolatedDB(t, "test_seed_live")
	logger := discardLogger()
	_, err := seedDemo(db, demoOptions{Teams: 2, Questions: 1, PIN: "817364"}, false, logger)
	require.NoError(t, err)
	require.NoError(t, db.Model(&models.Competition{}).Where("1 = 1").Update("status", models.CompetitionLive).Error)

	_, err = seedDemo(db, demoOptions{Teams: 4, Questions: 1, PIN: "817364"}, false, logger)
	require.Error(t, err, "canlı yarışmaya grup eklenmemeli")
}

func TestRunDevDemoTwiceAndProductionAdmin(t *testing.T) {
	_, dsn := isolatedDB(t, "test_seed_run")
	base := map[string]string{"DATABASE_URL": dsn, "JWT_SECRET": testJWTSecret}

	var out1, err1 bytes.Buffer
	require.Equal(t, exitOK, run([]string{"--teams", "4", "--questions", "2"}, env(base), &out1, &err1), err1.String())
	require.Contains(t, out1.String(), "Host PIN (bu çalıştırmada ayarlandı): 817364")
	require.NotContains(t, err1.String(), "817364", "PIN loga yazılmamalı")

	var out2, err2 bytes.Buffer
	require.Equal(t, exitOK, run([]string{"--teams", "4", "--questions", "2"}, env(base), &out2, &err2), err2.String())
	require.NotContains(t, out2.String(), "817364")
	require.Contains(t, out2.String(), "Host PIN: mevcut, değiştirilmedi")

	db, err := repository.Open(dsn)
	require.NoError(t, err)
	requireCounts(t, db, 1, 1, 4, 4, 2, 8)
	requireUniqueIdentities(t, db)

	// Üretimde yalnızca ilk yönetici oluşturulur; demo üretilmez.
	_, prodDSN := isolatedDB(t, "test_seed_run_prod")
	prod := map[string]string{
		"APP_ENV":             "production",
		"DATABASE_URL":        prodDSN,
		"JWT_SECRET":          testJWTSecret,
		"SEED_ADMIN_EMAIL":    "Admin@Example.com",
		"SEED_ADMIN_PASSWORD": "gecici-sifre-2026",
	}
	for i := 0; i < 2; i++ {
		var out, errb bytes.Buffer
		require.Equal(t, exitOK, run(nil, env(prod), &out, &errb), errb.String())
		require.NotContains(t, out.String(), "Host PIN")
		require.NotContains(t, errb.String(), "gecici-sifre-2026")
	}
	pdb, err := repository.Open(prodDSN)
	require.NoError(t, err)
	require.Equal(t, int64(1), countRows(t, pdb, &models.User{}))
	require.Equal(t, int64(0), countRows(t, pdb, &models.Competition{}))
}

// requireCounts yarışma, etap, grup, etap grubu, soru ve şık sayılarını doğrular.
func requireCounts(t *testing.T, db *gorm.DB, comps, stages, teams, stageTeams, questions, options int64) {
	t.Helper()
	require.Equal(t, comps, countRows(t, db, &models.Competition{}), "competitions")
	require.Equal(t, stages, countRows(t, db, &models.Stage{}), "stages")
	require.Equal(t, teams, countRows(t, db, &models.Team{}), "teams")
	require.Equal(t, stageTeams, countRows(t, db, &models.StageTeam{}), "stage_teams")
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
	var teams []models.Team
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
