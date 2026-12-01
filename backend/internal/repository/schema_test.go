package repository

import (
	"context"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

var testDB *gorm.DB

func TestMain(m *testing.M) {
	db, err := OpenIsolatedTestDB("test_repository")
	if err != nil {
		fmt.Fprintln(os.Stderr, "test db:", err)
		os.Exit(1)
	}
	testDB = db
	os.Exit(m.Run())
}

func TestRequireTestDatabase(t *testing.T) {
	cases := []struct {
		dsn string
		ok  bool
	}{
		{"postgres://u:p@localhost:5432/sorla_test?sslmode=disable", true},
		{"postgres://u:p@localhost:5432/sorla?sslmode=disable", false},
		{"postgres://u:p@localhost:5432/sorla_test_copy", false},
		{"postgres://u:p@localhost:5432/", false},
	}
	for _, c := range cases {
		err := RequireTestDatabase(c.dsn)
		require.Equal(t, c.ok, err == nil, c.dsn)
	}
}

func TestMigrateIdempotent(t *testing.T) {
	require.NoError(t, models.Migrate(testDB))
	require.NoError(t, models.Migrate(testDB))
}

type fixture struct {
	comp    models.Competition
	stage   models.Stage
	team    models.Team
	q       models.Question
	opts    []models.Option
	session models.GameSession
	sq      models.SessionQuestion
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	f := &fixture{}
	f.comp = models.Competition{Title: models.LocalizedText{"tr": "Yarışma"}, Status: models.CompetitionLive, PlayersEnabled: true}
	require.NoError(t, testDB.Create(&f.comp).Error)
	f.stage = models.Stage{CompetitionID: f.comp.ID, Position: 0, Title: models.LocalizedText{"tr": "Etap"}}
	require.NoError(t, testDB.Create(&f.stage).Error)
	f.team = models.Team{CompetitionID: f.comp.ID, Name: models.LocalizedText{"tr": "A"}, Color: "team-1", Shape: "circle",
		JoinCode: uuid.NewString()[:8]}
	require.NoError(t, testDB.Create(&f.team).Error)
	f.q = models.Question{StageID: f.stage.ID, Position: 0, Text: models.LocalizedText{"tr": "Soru?"}}
	require.NoError(t, testDB.Create(&f.q).Error)
	for i := 0; i < 2; i++ {
		o := models.Option{QuestionID: f.q.ID, Position: int16(i), Text: models.LocalizedText{"tr": fmt.Sprintf("Ş%d", i)}, IsCorrect: i == 0}
		require.NoError(t, testDB.Create(&o).Error)
		f.opts = append(f.opts, o)
	}
	now := time.Now().UTC()
	f.session = models.GameSession{CompetitionID: f.comp.ID, StageID: f.stage.ID, ContentLocale: "tr", PlayersEnabled: true, Status: models.StatusRevealed}
	require.NoError(t, testDB.Create(&f.session).Error)
	f.sq = models.SessionQuestion{SessionID: f.session.ID, QuestionID: f.q.ID, Ordinal: 1, Status: models.SQRevealed,
		AnswerMode: models.ModePlayers, Points: 10, CorrectOptionID: f.opts[0].ID, ScoringRule: "fixed", ShownAt: now}
	require.NoError(t, testDB.Create(&f.sq).Error)
	return f
}

func (f *fixture) event(t *testing.T, key string, delta int) models.ScoreEvent {
	t.Helper()
	sq := f.sq.ID
	e := models.ScoreEvent{SessionID: f.session.ID, StageID: f.stage.ID, TeamID: f.team.ID, SQID: &sq, Kind: models.ScoreKindAnswer,
		Delta: delta, IdempotencyKey: key, ActorType: models.ActorSystem}
	require.NoError(t, testDB.Create(&e).Error)
	return e
}

func TestCompetitionDefaultsAndPlayersEnabledFalse(t *testing.T) {
	c := models.Competition{Title: models.LocalizedText{"tr": "X"}, PlayersEnabled: false}
	require.NoError(t, testDB.Create(&c).Error)
	var got models.Competition
	require.NoError(t, testDB.Where("id = ?", c.ID).Take(&got).Error)
	require.False(t, got.PlayersEnabled, "false yazılabilmeli")
	require.Equal(t, models.CompetitionDraft, got.Status)
	require.Equal(t, models.StringArray{"tr"}, got.ContentLocales)
	require.Equal(t, "tr", got.DefaultLocale)

	// DB varsayılanı true.
	var id uuid.UUID
	require.NoError(t, testDB.Raw(`INSERT INTO competitions (title) VALUES ('{"tr":"Y"}') RETURNING id`).Row().Scan(&id))
	var got2 models.Competition
	require.NoError(t, testDB.Where("id = ?", id).Take(&got2).Error)
	require.True(t, got2.PlayersEnabled)
}

func TestCheckConstraints(t *testing.T) {
	bad := []string{
		`INSERT INTO competitions (title, status) VALUES ('{"tr":"x"}', 'bogus')`,
		`INSERT INTO competitions (title, content_locales, default_locale) VALUES ('{"tr":"x"}', '{tr}', 'en')`,
		`INSERT INTO competitions (title, content_locales) VALUES ('{"tr":"x"}', '{tr,de}')`,
		`INSERT INTO competitions (title, answer_mode) VALUES ('{"tr":"x"}', 'all')`,
	}
	for _, q := range bad {
		require.Error(t, testDB.Exec(q).Error, q)
	}
	f := newFixture(t)
	require.Error(t, testDB.Exec(`UPDATE questions SET time_limit_sec = 4 WHERE id = ?`, f.q.ID).Error)
	require.Error(t, testDB.Exec(`UPDATE questions SET points = 0 WHERE id = ?`, f.q.ID).Error)
	// Tam bir doğru şık: ikinci doğru şık kısmi benzersiz indeksle reddedilir.
	require.Error(t, testDB.Exec(`UPDATE options SET is_correct = true WHERE id = ?`, f.opts[1].ID).Error)
	// Bir yarışmada en fazla bir açık oturum.
	s2 := models.GameSession{CompetitionID: f.comp.ID, StageID: f.stage.ID, ContentLocale: "tr", PlayersEnabled: true}
	err := testDB.Create(&s2).Error
	require.True(t, IsUniqueViolation(err, models.ConstraintSessionOnePerComp), "%v", err)
	// delta 0 yasak.
	sq := f.sq.ID
	e := models.ScoreEvent{SessionID: f.session.ID, StageID: f.stage.ID, TeamID: f.team.ID, SQID: &sq, Kind: models.ScoreKindAnswer,
		Delta: 0, IdempotencyKey: "zero", ActorType: models.ActorSystem}
	require.Error(t, testDB.Create(&e).Error)
	// manual olayda reason zorunlu.
	e = models.ScoreEvent{SessionID: f.session.ID, StageID: f.stage.ID, TeamID: f.team.ID, Kind: models.ScoreKindManual,
		Delta: 5, IdempotencyKey: "manual-no-reason", ActorType: models.ActorHost}
	require.Error(t, testDB.Create(&e).Error)
}

func TestAnswerPartialUniqueAndInsertIgnore(t *testing.T) {
	f := newFixture(t)
	r := New(testDB).Repo(context.Background())
	now := time.Now().UTC()
	a1 := &models.Answer{SessionID: f.session.ID, SQID: f.sq.ID, TeamID: f.team.ID, OptionID: f.opts[0].ID, Source: models.SourcePlayer,
		AcceptedAt: now, RequestID: uuid.New()}
	ok, err := r.InsertAnswer(a1)
	require.NoError(t, err)
	require.True(t, ok)
	a2 := &models.Answer{SessionID: f.session.ID, SQID: f.sq.ID, TeamID: f.team.ID, OptionID: f.opts[1].ID, Source: models.SourcePlayer,
		AcceptedAt: now, RequestID: uuid.New()}
	ok, err = r.InsertAnswer(a2)
	require.NoError(t, err)
	require.False(t, ok, "ikinci geçerli cevap eklenmemeli")
	// voided sonrası yeni geçerli cevap eklenebilir.
	voided, err := r.VoidAnswer(a1.ID, now, nil, "test")
	require.NoError(t, err)
	require.True(t, voided)
	voided, err = r.VoidAnswer(a1.ID, now, nil, "test")
	require.NoError(t, err)
	require.False(t, voided, "voided_at yalnızca bir kez yazılır")
	ok, err = r.InsertAnswer(a2)
	require.NoError(t, err)
	require.True(t, ok)
}

func TestScoreEventsImmutable(t *testing.T) {
	f := newFixture(t)
	e := f.event(t, "imm:"+uuid.NewString(), 10)
	require.NotZero(t, e.ID)

	err := testDB.Exec(`UPDATE score_events SET delta = 99 WHERE id = ?`, e.ID).Error
	require.ErrorContains(t, err, "append-only")
	err = testDB.Exec(`DELETE FROM score_events WHERE id = ?`, e.ID).Error
	require.ErrorContains(t, err, "append-only")
	err = testDB.Exec(`TRUNCATE score_events CASCADE`).Error
	require.ErrorContains(t, err, "append-only")

	// Bayrak açıkken bile UPDATE reddedilir.
	err = testDB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec(`SET LOCAL sorla.allow_purge = 'on'`).Error; err != nil {
			return err
		}
		return tx.Exec(`UPDATE score_events SET delta = 99 WHERE id = ?`, e.ID).Error
	})
	require.ErrorContains(t, err, "append-only")

	var delta int
	require.NoError(t, testDB.Raw(`SELECT delta FROM score_events WHERE id = ?`, e.ID).Scan(&delta).Error)
	require.Equal(t, 10, delta)

	// Yarışma silme (bayrakla) CASCADE ile olayları da siler; bayraksız silme reddedilir.
	err = testDB.Exec(`DELETE FROM competitions WHERE id = ?`, f.comp.ID).Error
	require.Error(t, err)
	store := New(testDB)
	require.NoError(t, store.InTx(context.Background(), func(r *Repo) error { return r.PurgeCompetition(f.comp.ID) }))
	var n int64
	require.NoError(t, testDB.Model(&models.ScoreEvent{}).Where("id = ?", e.ID).Count(&n).Error)
	require.Zero(t, n)
	// Bayrak SET LOCAL olduğu için transaction dışına sızmaz.
	f2 := newFixture(t)
	e2 := f2.event(t, "imm2:"+uuid.NewString(), 5)
	require.Error(t, testDB.Exec(`DELETE FROM score_events WHERE id = ?`, e2.ID).Error)
}

func TestStageTotalsFormula(t *testing.T) {
	f := newFixture(t)
	r := New(testDB).Repo(context.Background())
	e := f.event(t, "tot:"+uuid.NewString(), 10)
	f.event(t, "tot2:"+uuid.NewString(), 7)
	reason := "fix"
	rev := models.ScoreEvent{SessionID: f.session.ID, StageID: f.stage.ID, TeamID: f.team.ID, Kind: models.ScoreKindReversal,
		Delta: -10, ReversesEventID: &e.ID, IdempotencyKey: "reversal:" + e.ID.String(), Reason: &reason, ActorType: models.ActorHost}
	require.NoError(t, testDB.Create(&rev).Error)
	// İkinci geri alma reverses_event_id benzersizliğiyle reddedilir.
	rev2 := rev
	rev2.ID = uuid.Nil
	rev2.IdempotencyKey = "other"
	require.True(t, IsUniqueViolation(testDB.Create(&rev2).Error, models.ConstraintScoreReverses))

	totals, err := r.StageTotals(f.stage.ID, f.session.ID)
	require.NoError(t, err)
	require.Equal(t, 7, totals[f.team.ID])
	// Başka (ör. aborted) oturumun olayları sayılmaz; carry_in etap bazlı sayılır.
	other, err := r.StageTotals(f.stage.ID, uuid.New())
	require.NoError(t, err)
	require.Zero(t, other[f.team.ID])
	carry := models.ScoreEvent{SessionID: f.session.ID, StageID: f.stage.ID, TeamID: f.team.ID, Kind: models.ScoreKindCarryIn,
		Delta: 3, IdempotencyKey: "carry:" + uuid.NewString(), ActorType: models.ActorSystem}
	require.NoError(t, testDB.Create(&carry).Error)
	other, err = r.StageTotals(f.stage.ID, uuid.New())
	require.NoError(t, err)
	require.Equal(t, 3, other[f.team.ID])
}
