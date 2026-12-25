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

// testOwner fikstür quiz'lerinin sahibidir (S42).
var testOwner uuid.UUID

func TestMain(m *testing.M) {
	db, err := OpenIsolatedTestDB("test_repository")
	if err != nil {
		fmt.Fprintln(os.Stderr, "test db:", err)
		os.Exit(1)
	}
	testDB = db
	if testOwner, err = CreateTestOwner(db); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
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
	quiz    models.Quiz
	game    models.Game
	stage   models.GameStage
	team    models.GameTeam
	q       models.GameQuestion
	opts    []models.GameOption
	session models.GameSession
	sq      models.SessionQuestion
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	f := &fixture{}
	f.quiz = models.Quiz{OwnerID: testOwner, Title: models.LocalizedText{"tr": "Quiz"}, PlayersEnabled: true}
	require.NoError(t, testDB.Create(&f.quiz).Error)
	f.game = models.Game{QuizID: &f.quiz.ID, JoinMode: models.JoinOpen, Title: f.quiz.Title, ContentLocales: models.StringArray{"tr"},
		DefaultLocale: "tr", AnswerMode: models.ModePlayers, PlayersEnabled: true, StartedAt: time.Now().UTC()}
	require.NoError(t, testDB.Create(&f.game).Error)
	f.stage = models.GameStage{GameID: f.game.ID, Position: 0, Title: models.LocalizedText{"tr": "Etap"}}
	require.NoError(t, testDB.Create(&f.stage).Error)
	f.team = models.GameTeam{GameID: f.game.ID, Name: models.LocalizedText{"tr": "A"}, Color: "team-1", Shape: "circle"}
	require.NoError(t, testDB.Create(&f.team).Error)
	f.q = models.GameQuestion{GameID: f.game.ID, StageID: &f.stage.ID, Position: 0, Text: models.LocalizedText{"tr": "Soru?"}}
	require.NoError(t, testDB.Create(&f.q).Error)
	for i := 0; i < 2; i++ {
		o := models.GameOption{GameQuestionID: f.q.ID, Position: int16(i), Text: models.LocalizedText{"tr": fmt.Sprintf("Ş%d", i)}, IsCorrect: i == 0}
		require.NoError(t, testDB.Create(&o).Error)
		f.opts = append(f.opts, o)
	}
	now := time.Now().UTC()
	f.session = models.GameSession{GameID: f.game.ID, StageID: f.stage.ID, ContentLocale: "tr", PlayersEnabled: true, Status: models.StatusRevealed}
	require.NoError(t, testDB.Create(&f.session).Error)
	f.sq = models.SessionQuestion{SessionID: f.session.ID, GameQuestionID: f.q.ID, Ordinal: 1, Status: models.SQRevealed,
		AnswerMode: models.ModePlayers, Points: 10, CorrectOptionID: &f.opts[0].ID, ScoringRule: "fixed", ShownAt: now}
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

func TestQuizDefaultsAndPlayersEnabledFalse(t *testing.T) {
	c := models.Quiz{OwnerID: testOwner, Title: models.LocalizedText{"tr": "X"}, PlayersEnabled: false}
	require.NoError(t, testDB.Create(&c).Error)
	var got models.Quiz
	require.NoError(t, testDB.Where("id = ?", c.ID).Take(&got).Error)
	require.False(t, got.PlayersEnabled, "false yazılabilmeli")
	require.Equal(t, models.StringArray{"tr"}, got.ContentLocales)
	require.Equal(t, "tr", got.DefaultLocale)

	// DB varsayılanı true.
	var id uuid.UUID
	require.NoError(t, testDB.Raw(`INSERT INTO quizzes (owner_id, title) VALUES (?, '{"tr":"Y"}') RETURNING id`, testOwner).Row().Scan(&id))
	var got2 models.Quiz
	require.NoError(t, testDB.Where("id = ?", id).Take(&got2).Error)
	require.True(t, got2.PlayersEnabled)
}

func TestCheckConstraints(t *testing.T) {
	bad := []string{
		`INSERT INTO quizzes (title, content_locales, default_locale) VALUES ('{"tr":"x"}', '{tr}', 'en')`,
		`INSERT INTO quizzes (title, content_locales) VALUES ('{"tr":"x"}', '{tr,de}')`,
		`INSERT INTO quizzes (title, answer_mode) VALUES ('{"tr":"x"}', 'all')`,
	}
	for _, q := range bad {
		require.Error(t, testDB.Exec(q).Error, q)
	}
	f := newFixture(t)
	q := models.Question{QuizID: f.quiz.ID, Position: 0, Text: models.LocalizedText{"tr": "S"}}
	require.NoError(t, testDB.Create(&q).Error)
	require.Error(t, testDB.Exec(`UPDATE questions SET time_limit_sec = 4 WHERE id = ?`, q.ID).Error)
	require.Error(t, testDB.Exec(`UPDATE questions SET points = 0 WHERE id = ?`, q.ID).Error)
	// Birden çok doğru şık serbesttir (0006).
	require.NoError(t, testDB.Exec(`UPDATE game_options SET is_correct = true WHERE id = ?`, f.opts[1].ID).Error)
	// Bir oyunda en fazla bir açık oturum.
	s2 := models.GameSession{GameID: f.game.ID, StageID: f.stage.ID, ContentLocale: "tr", PlayersEnabled: true}
	err := testDB.Create(&s2).Error
	require.True(t, IsUniqueViolation(err, models.ConstraintSessionOnePerGame), "%v", err)
	// Bir quiz'in en fazla bir açık oyunu; açık oyun PIN'i benzersiz.
	g2 := f.game
	g2.ID = uuid.Nil
	err = testDB.Create(&g2).Error
	require.True(t, IsUniqueViolation(err, models.ConstraintGameOpenPerQuiz), "%v", err)
	openGame := func(pin string) (models.Game, error) {
		q := models.Quiz{OwnerID: testOwner, Title: models.LocalizedText{"tr": "Q"}, PlayersEnabled: true}
		require.NoError(t, testDB.Create(&q).Error)
		g := models.Game{QuizID: &q.ID, JoinMode: models.JoinOpen, PIN: &pin, Title: q.Title, ContentLocales: models.StringArray{"tr"},
			DefaultLocale: "tr", AnswerMode: models.ModePlayers, PlayersEnabled: true, StartedAt: time.Now().UTC()}
		return g, testDB.Create(&g).Error
	}
	pin := "4829" + fmt.Sprintf("%02d", time.Now().UnixNano()%100)
	g1, err := openGame(pin)
	require.NoError(t, err)
	_, err = openGame(pin)
	require.True(t, IsUniqueViolation(err, models.ConstraintGamePIN), "%v", err)
	// teams modunda PIN olamaz; açık oyunda PIN 6 hane olmalı.
	require.Error(t, testDB.Model(&models.Game{}).Where("id = ?", f.game.ID).Updates(map[string]any{"join_mode": models.JoinTeams, "pin": "123456"}).Error)
	_, err = openGame("12345")
	require.Error(t, err)
	// Bitmiş oyunun PIN'i serbest kalır.
	require.NoError(t, testDB.Model(&models.Game{}).Where("id = ?", g1.ID).Updates(map[string]any{"status": models.GameFinished, "finished_at": time.Now()}).Error)
	_, err = openGame(pin)
	require.NoError(t, err)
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
	a1 := &models.Answer{SessionID: f.session.ID, SQID: f.sq.ID, TeamID: f.team.ID, OptionID: &f.opts[0].ID, Source: models.SourcePlayer,
		AcceptedAt: now, RequestID: uuid.New()}
	ok, err := r.InsertAnswer(a1)
	require.NoError(t, err)
	require.True(t, ok)
	a2 := &models.Answer{SessionID: f.session.ID, SQID: f.sq.ID, TeamID: f.team.ID, OptionID: &f.opts[1].ID, Source: models.SourcePlayer,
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

func TestPlatformEventsImmutable(t *testing.T) {
	owner, err := CreateTestOwner(testDB)
	require.NoError(t, err)
	e := models.PlatformEvent{Source: models.PlatformSourceCommand, Action: models.PlatformAccountCreated, AccountID: owner}
	require.NoError(t, New(testDB).Repo(context.Background()).AddPlatformEvent(&e))
	for _, q := range []string{`UPDATE platform_events SET action = 'x'`, `DELETE FROM platform_events`, `TRUNCATE platform_events`} {
		err := testDB.Transaction(func(tx *gorm.DB) error {
			if err := tx.Exec(`SET LOCAL sorla.allow_purge = 'on'`).Error; err != nil {
				return err
			}
			return tx.Exec(q).Error
		})
		require.ErrorContains(t, err, "append-only", q)
	}
	// Panel kaydı kimin yaptığını taşır, diğerleri taşımaz.
	require.Error(t, testDB.Create(&models.PlatformEvent{Source: models.PlatformSourcePanel, Action: "x", AccountID: owner}).Error)
	require.Error(t, testDB.Create(&models.PlatformEvent{Source: models.PlatformSourceCommand, ActorID: &owner, Action: "x", AccountID: owner}).Error)
}

func TestOnePlatformOwner(t *testing.T) {
	a, err := CreateTestOwner(testDB)
	require.NoError(t, err)
	b, err := CreateTestOwner(testDB)
	require.NoError(t, err)
	set := func(id uuid.UUID) error {
		return testDB.Model(&models.User{}).Where("id = ?", id).Update("is_platform_owner", true).Error
	}
	require.NoError(t, set(a))
	require.True(t, IsUniqueViolation(set(b), "users_one_platform_owner"))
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

	// Oyun silme (bayrakla) CASCADE ile olayları da siler; bayraksız silme reddedilir.
	err = testDB.Exec(`DELETE FROM games WHERE id = ?`, f.game.ID).Error
	require.Error(t, err)
	store := New(testDB)
	require.NoError(t, store.InTx(context.Background(), func(r *Repo) error { return r.PurgeQuiz(f.quiz.ID) }))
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

func TestCompetitionGameSource(t *testing.T) {
	f := newFixture(t)
	c := models.Competition{OwnerID: testOwner, Title: f.quiz.Title, ContentLocales: models.StringArray{"tr"}}
	require.NoError(t, testDB.Create(&c).Error)
	// Mevcut quiz oyununun kaynağı ne boş ne de çift olabilir.
	game := testDB.Model(&models.Game{}).Where("id = ?", f.game.ID)
	require.Error(t, game.Session(&gorm.Session{}).Update("quiz_id", nil).Error)
	require.Error(t, game.Session(&gorm.Session{}).Update("competition_id", c.ID).Error)

	g := f.game
	g.ID, g.QuizID, g.CompetitionID = uuid.Nil, nil, &c.ID
	require.Error(t, testDB.Create(&g).Error)
	require.Error(t, game.Session(&gorm.Session{}).Update("join_mode", models.JoinTeams).Error)
	g.JoinMode = models.JoinTeams
	require.NoError(t, testDB.Create(&g).Error)
	g.ID = uuid.Nil
	err := testDB.Create(&g).Error
	require.True(t, IsUniqueViolation(err, "games_one_open_per_competition"), "%v", err)
	g.Status = models.GameFinished
	require.NoError(t, testDB.Create(&g).Error)
}
