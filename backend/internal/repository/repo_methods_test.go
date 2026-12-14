package repository

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Repository sorgularının doğrudan testleri: bulunamayan kayıt ErrNotFound'a çevrilir, kilitli
// okumalar transaction içinde çalışır, iptal/temas güncellemeleri yalnızca hedef satırı etkiler.

func repo(t *testing.T) *Repo {
	t.Helper()
	return New(testDB).Repo(context.Background())
}

func TestStoreBasics(t *testing.T) {
	s := New(testDB)
	assert.Same(t, testDB, s.DB())
	assert.True(t, errors.Is(notFound(errors.New("x")), ErrNotFound) == false)
	assert.False(t, IsUniqueViolation(errors.New("x"), ""))
	_, err := Open("postgres://u:p@127.0.0.1:1/x_test?sslmode=disable&connect_timeout=1")
	assert.Error(t, err)
	_, err = OpenIsolatedTestDB("Bad-Schema")
	assert.Error(t, err)
	// InTx hata dönerse geri alır.
	sentinel := errors.New("rollback")
	f := newFixture(t)
	err = s.InTx(context.Background(), func(r *Repo) error {
		require.NoError(t, r.UpdateQuiz(f.quiz.ID, map[string]any{"default_locale": "en", "content_locales": models.StringArray{"tr", "en"}}))
		return sentinel
	})
	assert.ErrorIs(t, err, sentinel)
	c, err := repo(t).FindQuiz(f.quiz.ID)
	require.NoError(t, err)
	assert.Equal(t, "tr", c.DefaultLocale)
}

func TestRepoAccessQueries(t *testing.T) {
	f := newFixture(t)
	r := repo(t)
	now := time.Now().UTC().Truncate(time.Microsecond)
	missing := uuid.New()

	// Quiz ve oyun.
	require.NoError(t, r.UpdateQuiz(f.quiz.ID, map[string]any{"default_join_mode": models.JoinTeams}))
	c, err := r.FindQuiz(f.quiz.ID)
	require.NoError(t, err)
	assert.Equal(t, models.JoinTeams, c.DefaultJoinMode)
	_, err = r.FindQuiz(missing)
	assert.ErrorIs(t, err, ErrNotFound)
	og, err := r.FindOpenGameOfQuiz(f.quiz.ID)
	require.NoError(t, err)
	assert.Equal(t, f.game.ID, og.ID)

	// Host oturumları: liste last_seen sırasıyla; süresi dolan ve iptal edilen hariç.
	mk := func(seen time.Time, exp time.Time) models.HostSession {
		h := models.HostSession{GameID: f.game.ID, TokenHash: uuid.NewString()[:32] + uuid.NewString()[:32], Origin: models.OriginAdmin, ExpiresAt: exp, LastSeenAt: seen}
		require.NoError(t, r.CreateHostSession(&h))
		return h
	}
	h1 := mk(now.Add(-time.Minute), now.Add(time.Hour))
	h2 := mk(now.Add(-2*time.Minute), now.Add(time.Hour))
	mk(now, now.Add(-time.Second)) // süresi dolmuş
	got, err := r.FindHostSessionByHash(h1.TokenHash)
	require.NoError(t, err)
	assert.Equal(t, h1.ID, got.ID)
	_, err = r.FindHostSessionByHash("yok")
	assert.ErrorIs(t, err, ErrNotFound)
	active, err := r.ListActiveHostSessions(f.game.ID, now)
	require.NoError(t, err)
	require.Len(t, active, 2)
	assert.Equal(t, h2.ID, active[0].ID, "en eski last_seen önce")
	require.NoError(t, r.TouchHostSession(h2.ID, now, now.Add(2*time.Hour)))
	got, err = r.FindHostSessionByHash(h2.TokenHash)
	require.NoError(t, err)
	assert.True(t, got.ExpiresAt.Equal(now.Add(2*time.Hour)))
	require.NoError(t, r.RevokeHostSession(h1.ID, now))
	active, err = r.ListActiveHostSessions(f.game.ID, now)
	require.NoError(t, err)
	assert.Len(t, active, 1)
	revoked, err := r.RevokeOpenGamesHostSessions(testOwner, now)
	require.NoError(t, err)
	assert.NotEmpty(t, revoked)
	n0, err := r.RevokeGameHostSessionByID(h2.ID, missing, now)
	require.NoError(t, err)
	assert.Zero(t, n0, "başka oyunun host oturumu")
	active, err = r.ListActiveHostSessions(f.game.ID, now)
	require.NoError(t, err)
	assert.Empty(t, active)

	// Grup ve cihazlar.
	tm, err := r.FindTeam(f.team.ID)
	require.NoError(t, err)
	assert.Equal(t, f.team.Name, tm.Name)
	_, err = r.FindTeam(missing)
	assert.ErrorIs(t, err, ErrNotFound)
	cTeam := models.Competition{OwnerID: testOwner, Title: f.quiz.Title}
	require.NoError(t, testDB.Create(&cTeam).Error)
	qt := models.CompetitionTeam{CompetitionID: cTeam.ID, Name: models.LocalizedText{"tr": "Q"}, Color: "team-2", Shape: "square",
		JoinCode: strings.ToUpper(uuid.NewString()[:8])}
	require.NoError(t, r.CreateCompetitionTeam(&qt))
	gq, err := r.FindCompetitionTeamByJoinCode(qt.JoinCode)
	require.NoError(t, err)
	assert.Equal(t, qt.ID, gq.ID)
	_, err = r.FindCompetitionTeamByJoinCode("YOKYOKYO")
	assert.ErrorIs(t, err, ErrNotFound)
	_, err = r.FindGameTeamBySource(f.game.ID, qt.ID)
	assert.ErrorIs(t, err, ErrNotFound)
	require.NoError(t, New(testDB).InTx(context.Background(), func(tx *Repo) error {
		lt, err := tx.LockTeam(f.team.ID)
		if err != nil {
			return err
		}
		assert.Equal(t, f.team.ID, lt.ID)
		_, err = tx.LockTeam(missing)
		assert.ErrorIs(t, err, ErrNotFound)
		return nil
	}))
	teams, err := r.ListTeamsByIDs([]uuid.UUID{f.team.ID, missing})
	require.NoError(t, err)
	assert.Len(t, teams, 1)
	teams, err = r.ListTeamsByIDs(nil)
	require.NoError(t, err)
	assert.Nil(t, teams)
	require.NoError(t, r.UpdateTeam(f.team.ID, map[string]any{"fill": "ring"}))

	dev := func() models.PlayerDevice {
		d := models.PlayerDevice{TeamID: f.team.ID, GameID: f.game.ID, TokenHash: uuid.NewString()[:32] + uuid.NewString()[:32], LastSeenAt: now}
		require.NoError(t, r.CreateDevice(&d))
		return d
	}
	d1, d2, d3 := dev(), dev(), dev()
	gd, err := r.FindDeviceByHash(d1.TokenHash)
	require.NoError(t, err)
	assert.Equal(t, d1.ID, gd.ID)
	_, err = r.FindDeviceByHash("yok")
	assert.ErrorIs(t, err, ErrNotFound)
	require.NoError(t, r.TouchDevice(d1.ID, now.Add(time.Minute)))
	n, err := r.RevokeDevice(d1.ID, f.team.ID, now)
	require.NoError(t, err)
	assert.EqualValues(t, 1, n)
	n, err = r.RevokeDevice(d1.ID, f.team.ID, now)
	require.NoError(t, err)
	assert.EqualValues(t, 0, n, "ikinci iptal satır etkilemez")
	n, err = r.RevokeDevice(d2.ID, missing, now)
	require.NoError(t, err)
	assert.EqualValues(t, 0, n, "başka grubun cihazı")
	list, err := r.ListActiveDevices(f.team.ID)
	require.NoError(t, err)
	assert.Len(t, list, 2)
	counts, err := r.CountActiveDevicesByTeam([]uuid.UUID{f.team.ID, missing})
	require.NoError(t, err)
	assert.Equal(t, map[uuid.UUID]int{f.team.ID: 2}, counts)
	counts, err = r.CountActiveDevicesByTeam(nil)
	require.NoError(t, err)
	assert.Empty(t, counts)
	require.NoError(t, r.RevokeTeamDevices(f.team.ID, now))
	list, err = r.ListActiveDevices(f.team.ID)
	require.NoError(t, err)
	assert.Empty(t, list)
	_ = d3

	// Display oturumları ve biletler.
	ds := models.DisplaySession{GameID: f.game.ID, TokenHash: uuid.NewString()[:32] + uuid.NewString()[:32], LastSeenAt: &now}
	require.NoError(t, r.CreateDisplaySession(&ds))
	gk, err := r.FindDisplaySessionByHash(ds.TokenHash)
	require.NoError(t, err)
	assert.Equal(t, ds.ID, gk.ID)
	_, err = r.FindDisplaySessionByHash("yok")
	assert.ErrorIs(t, err, ErrNotFound)
	require.NoError(t, r.TouchDisplaySession(ds.ID, now))
	keys, err := r.ListActiveDisplaySessions(f.game.ID)
	require.NoError(t, err)
	require.Len(t, keys, 1)
	n, err = r.RevokeDisplaySession(ds.ID, missing, now)
	require.NoError(t, err)
	assert.EqualValues(t, 0, n)
	n, err = r.RevokeDisplaySession(ds.ID, f.game.ID, now)
	require.NoError(t, err)
	assert.EqualValues(t, 1, n)

	// Tema ve medya.
	m := models.MediaAsset{Kind: "image", Mime: "image/png", StorageKey: uuid.NewString(), SizeBytes: 1,
		SHA256: uuid.NewString()[:32] + uuid.NewString()[:32], OriginalName: "a.png"}
	require.NoError(t, testDB.Create(&m).Error)
	th := models.Theme{Name: "tema-" + uuid.NewString(), Colors: models.JSON(`{}`)}
	require.NoError(t, testDB.Create(&th).Error)
	require.NoError(t, testDB.Create(&models.ThemeAsset{ThemeID: th.ID, Kind: "logo", MediaAssetID: m.ID}).Error)
	gt, err := r.FindTheme(th.ID)
	require.NoError(t, err)
	assert.Equal(t, th.Name, gt.Name)
	_, err = r.FindTheme(missing)
	assert.ErrorIs(t, err, ErrNotFound)
	assets, err := r.ListThemeAssets(th.ID)
	require.NoError(t, err)
	require.Len(t, assets, 1)
	assert.Equal(t, m.ID, assets[0].MediaAssetID)
	media, err := r.ListMediaAssets([]uuid.UUID{m.ID, missing})
	require.NoError(t, err)
	assert.Len(t, media, 1)
	media, err = r.ListMediaAssets(nil)
	require.NoError(t, err)
	assert.Nil(t, media)

	// En son oturum.
	ls, err := r.FindLatestSession(f.game.ID)
	require.NoError(t, err)
	assert.Equal(t, f.session.ID, ls.ID)
	_, err = r.FindLatestSession(missing)
	assert.ErrorIs(t, err, ErrNotFound)
}

func TestRepoGameQueries(t *testing.T) {
	f := newFixture(t)
	r := repo(t)
	now := time.Now().UTC().Truncate(time.Microsecond)
	missing := uuid.New()
	ctx := context.Background()

	// Oturum okuma/kilitleme.
	require.NoError(t, New(testDB).InTx(ctx, func(tx *Repo) error {
		s, err := tx.LockSession(f.session.ID)
		require.NoError(t, err)
		assert.Equal(t, f.session.ID, s.ID)
		_, err = tx.LockSession(missing)
		assert.ErrorIs(t, err, ErrNotFound)
		s, err = tx.ShareSession(f.session.ID)
		require.NoError(t, err)
		assert.Equal(t, f.session.ID, s.ID)
		_, err = tx.ShareSession(missing)
		assert.ErrorIs(t, err, ErrNotFound)
		c, err := tx.LockQuiz(f.quiz.ID)
		require.NoError(t, err)
		assert.Equal(t, f.quiz.ID, c.ID)
		g, err := tx.LockGame(f.game.ID)
		require.NoError(t, err)
		assert.Equal(t, f.game.ID, g.ID)
		_, err = tx.LockGame(missing)
		assert.ErrorIs(t, err, ErrNotFound)
		_, err = tx.LockQuiz(missing)
		assert.ErrorIs(t, err, ErrNotFound)
		st, err := tx.LockStage(f.stage.ID)
		require.NoError(t, err)
		assert.Equal(t, f.stage.ID, st.ID)
		_, err = tx.LockStage(missing)
		assert.ErrorIs(t, err, ErrNotFound)
		return nil
	}))
	_, err := r.FindSession(missing)
	assert.ErrorIs(t, err, ErrNotFound)
	open, err := r.FindOpenSession(f.game.ID)
	require.NoError(t, err)
	assert.Equal(t, f.session.ID, open.ID)
	_, err = r.FindFinishedSession(f.stage.ID)
	assert.ErrorIs(t, err, ErrNotFound)

	s, err := r.FindSession(f.session.ID)
	require.NoError(t, err)
	s.Status = models.StatusAnswering
	deadline := now.Add(time.Minute)
	s.DeadlineAt = &deadline
	s.CurrentSQID = &f.sq.ID
	s.Version = 7
	require.NoError(t, r.SaveSessionState(s))
	ids, err := r.ListSessionIDsByStatus(models.StatusAnswering, 10000)
	require.NoError(t, err)
	assert.Contains(t, ids, f.session.ID)
	s.DeadlineAt = nil
	require.NoError(t, r.SaveSessionState(s), "NULL değerler de yazılır")
	got, err := r.FindSession(f.session.ID)
	require.NoError(t, err)
	assert.Nil(t, got.DeadlineAt)
	assert.EqualValues(t, 7, got.Version)
	ghost := *s
	ghost.ID = missing
	assert.ErrorIs(t, r.SaveSessionState(&ghost), ErrNotFound)
	rev, err := r.BumpSessionRev(f.session.ID, now)
	require.NoError(t, err)
	assert.Equal(t, got.Rev+1, rev)

	// Geçişler.
	rid := uuid.New()
	actor := models.ActorHost
	tr1 := models.SessionTransition{SessionID: f.session.ID, VersionAfter: 8, Action: "add_time", FromStatus: "answering", ToStatus: "answering",
		ActorType: &actor, RequestID: &rid, Params: models.JSON(`{"seconds":10,"sq_id":"` + f.sq.ID.String() + `"}`), CreatedAt: now}
	require.NoError(t, r.InsertTransition(&tr1))
	tr2 := models.SessionTransition{SessionID: f.session.ID, VersionAfter: 9, Action: "reopen", FromStatus: "locked", ToStatus: "answering",
		ActorType: &actor, Params: models.JSON(`{"seconds":15,"sq_id":"` + f.sq.ID.String() + `"}`), CreatedAt: now}
	require.NoError(t, r.InsertTransition(&tr2))
	gt, err := r.FindTransitionByRequest(f.session.ID, rid)
	require.NoError(t, err)
	assert.Equal(t, "add_time", gt.Action)
	_, err = r.FindTransitionByRequest(f.session.ID, missing)
	assert.ErrorIs(t, err, ErrNotFound)
	gt, err = r.FindTransitionByActionRequest("add_time", rid)
	require.NoError(t, err)
	assert.Equal(t, tr1.ID, gt.ID)
	_, err = r.FindTransitionByActionRequest("reveal", rid)
	assert.ErrorIs(t, err, ErrNotFound)
	last, err := r.LastTransition(f.session.ID)
	require.NoError(t, err)
	assert.Equal(t, "reopen", last.Action)
	_, err = r.LastTransition(missing)
	assert.ErrorIs(t, err, ErrNotFound)
	sec, err := r.SumExtensionSeconds(f.session.ID, f.sq.ID)
	require.NoError(t, err)
	assert.Equal(t, 25, sec)
	sec, err = r.SumExtensionSeconds(f.session.ID, missing)
	require.NoError(t, err)
	assert.Zero(t, sec)

	// Oturum soruları.
	sq, err := r.FindSQ(f.sq.ID)
	require.NoError(t, err)
	_, err = r.FindSQ(missing)
	assert.ErrorIs(t, err, ErrNotFound)
	sq.ScoringGeneration = 2
	require.NoError(t, r.SaveSQ(sq))
	ghostSQ := *sq
	ghostSQ.ID = missing
	assert.ErrorIs(t, r.SaveSQ(&ghostSQ), ErrNotFound)
	sqs, err := r.ListSQs(f.session.ID)
	require.NoError(t, err)
	require.Len(t, sqs, 1)
	assert.EqualValues(t, 2, sqs[0].ScoringGeneration)

	// Cevaplar.
	a := &models.Answer{SessionID: f.session.ID, SQID: f.sq.ID, TeamID: f.team.ID, OptionID: &f.opts[0].ID, Source: models.SourcePlayer,
		AcceptedAt: now, RequestID: uuid.New()}
	ok, err := r.InsertAnswer(a)
	require.NoError(t, err)
	require.True(t, ok)
	ga, err := r.FindAnswerByRequest(f.session.ID, a.RequestID)
	require.NoError(t, err)
	assert.Equal(t, a.ID, ga.ID)
	_, err = r.FindAnswerByRequest(f.session.ID, missing)
	assert.ErrorIs(t, err, ErrNotFound)
	ga, err = r.FindValidAnswer(f.sq.ID, f.team.ID)
	require.NoError(t, err)
	assert.Equal(t, a.ID, ga.ID)
	cnt, err := r.CountValidAnswers(f.sq.ID)
	require.NoError(t, err)
	assert.EqualValues(t, 1, cnt)
	valid, err := r.ListValidAnswers(f.sq.ID)
	require.NoError(t, err)
	assert.Len(t, valid, 1)

	// Puan olayları ve toplamlar.
	e1 := f.event(t, "ans:"+uuid.NewString(), 10)
	inserted, err := r.InsertScoreEventIfAbsent(&models.ScoreEvent{SessionID: f.session.ID, StageID: f.stage.ID, TeamID: f.team.ID,
		Kind: models.ScoreKindCarryIn, Delta: 4, IdempotencyKey: "carry:" + f.stage.ID.String(), ActorType: models.ActorSystem})
	require.NoError(t, err)
	assert.True(t, inserted)
	inserted, err = r.InsertScoreEventIfAbsent(&models.ScoreEvent{SessionID: f.session.ID, StageID: f.stage.ID, TeamID: f.team.ID,
		Kind: models.ScoreKindCarryIn, Delta: 4, IdempotencyKey: "carry:" + f.stage.ID.String(), ActorType: models.ActorSystem})
	require.NoError(t, err)
	assert.False(t, inserted, "aynı anahtar ikinci kez yazılmaz")
	ge, err := r.FindScoreEvent(e1.ID)
	require.NoError(t, err)
	assert.Equal(t, 10, ge.Delta)
	_, err = r.FindScoreEvent(missing)
	assert.ErrorIs(t, err, ErrNotFound)
	ge, err = r.FindScoreEventByKey(e1.IdempotencyKey)
	require.NoError(t, err)
	assert.Equal(t, e1.ID, ge.ID)
	_, err = r.FindScoreEventByKey("yok")
	assert.ErrorIs(t, err, ErrNotFound)
	unrev, err := r.ListUnreversedAnswerEvents(f.sq.ID)
	require.NoError(t, err)
	require.Len(t, unrev, 1)
	_, err = r.FindReversalOf(e1.ID)
	assert.ErrorIs(t, err, ErrNotFound)
	reason := "düzeltme"
	sqID := f.sq.ID
	rv := &models.ScoreEvent{SessionID: f.session.ID, StageID: f.stage.ID, TeamID: f.team.ID, SQID: &sqID, Kind: models.ScoreKindReversal,
		Delta: -10, ReversesEventID: &e1.ID, IdempotencyKey: "reversal:" + e1.ID.String(), Reason: &reason, ActorType: models.ActorHost}
	require.NoError(t, r.InsertScoreEvent(rv))
	grv, err := r.FindReversalOf(e1.ID)
	require.NoError(t, err)
	assert.Equal(t, rv.ID, grv.ID)
	unrev, err = r.ListUnreversedAnswerEvents(f.sq.ID)
	require.NoError(t, err)
	assert.Empty(t, unrev)
	evs, err := r.ListScoreEvents(f.session.ID, 100)
	require.NoError(t, err)
	require.Len(t, evs, 3)
	assert.Less(t, evs[0].Seq, evs[2].Seq, "seq sırası")
	deltas, err := r.QuestionDeltas(f.sq.ID)
	require.NoError(t, err)
	assert.Equal(t, map[uuid.UUID]int{f.team.ID: 0}, deltas)
	correct, err := r.CorrectCounts(f.session.ID)
	require.NoError(t, err)
	assert.Equal(t, map[uuid.UUID]int{f.team.ID: 1}, correct, "revealed soruda doğru geçerli cevap")
	voided, err := r.VoidValidAnswers(f.sq.ID, now, nil, "iptal")
	require.NoError(t, err)
	assert.EqualValues(t, 1, voided)
	_, err = r.FindValidAnswer(f.sq.ID, f.team.ID)
	assert.ErrorIs(t, err, ErrNotFound)
	correct, err = r.CorrectCounts(f.session.ID)
	require.NoError(t, err)
	assert.Empty(t, correct)

	// İçerik: etap, etap grupları, sorular, şıklar.
	stg, err := r.FindStage(f.stage.ID)
	require.NoError(t, err)
	assert.Equal(t, f.game.ID, stg.GameID)
	_, err = r.FindStage(missing)
	assert.ErrorIs(t, err, ErrNotFound)
	stg, err = r.FindStageByPosition(f.game.ID, 0)
	require.NoError(t, err)
	assert.Equal(t, f.stage.ID, stg.ID)
	_, err = r.FindStageByPosition(f.game.ID, 5)
	assert.ErrorIs(t, err, ErrNotFound)
	require.NoError(t, r.UpdateStage(f.stage.ID, map[string]any{"status": models.StageLive}))
	added, err := r.AddStageTeamIfAbsent(f.stage.ID, f.team.ID, models.EntryAdvanced, now)
	require.NoError(t, err)
	assert.True(t, added)
	added, err = r.AddStageTeamIfAbsent(f.stage.ID, f.team.ID, models.EntryAdvanced, now)
	require.NoError(t, err)
	assert.False(t, added, "ikinci ekleme dokunmaz")
	sts, err := r.ListStageTeams(f.stage.ID)
	require.NoError(t, err)
	require.Len(t, sts, 1)
	assert.EqualValues(t, 0, sts[0].Position)
	stt, err := r.FindStageTeam(f.stage.ID, f.team.ID)
	require.NoError(t, err)
	_, err = r.FindStageTeam(f.stage.ID, missing)
	assert.ErrorIs(t, err, ErrNotFound)
	require.NoError(t, r.UpdateStageTeam(stt.ID, map[string]any{"status": models.StageTeamAdvanced}))
	qs, err := r.ListGameQuestions(f.stage.ID)
	require.NoError(t, err)
	require.Len(t, qs, 1)
	nq, err := r.CountGameQuestions(f.stage.ID)
	require.NoError(t, err)
	assert.EqualValues(t, 1, nq)
	gq, err := r.FindGameQuestion(f.q.ID)
	require.NoError(t, err)
	assert.Equal(t, f.q.ID, gq.ID)
	_, err = r.FindGameQuestion(missing)
	assert.ErrorIs(t, err, ErrNotFound)
	opts, err := r.ListGameOptions(f.q.ID)
	require.NoError(t, err)
	require.Len(t, opts, 2)
	assert.True(t, opts[0].IsCorrect)
	gopt, err := r.FindGameOption(f.opts[1].ID)
	require.NoError(t, err)
	assert.False(t, gopt.IsCorrect)
	_, err = r.FindGameOption(missing)
	assert.ErrorIs(t, err, ErrNotFound)
	// Doğru şık değişimi: tam bir doğru şık kalır; başka sorunun şıkkı not found.
	require.NoError(t, New(testDB).InTx(ctx, func(tx *Repo) error { return tx.SetCorrectGameOption(f.q.ID, f.opts[1].ID, now) }))
	opts, err = r.ListGameOptions(f.q.ID)
	require.NoError(t, err)
	assert.False(t, opts[0].IsCorrect)
	assert.True(t, opts[1].IsCorrect)
	err = New(testDB).InTx(ctx, func(tx *Repo) error { return tx.SetCorrectGameOption(f.q.ID, missing, now) })
	assert.ErrorIs(t, err, ErrNotFound)

	// Bitmiş oturum; yarışma silme bulunamayan kimlikte ErrNotFound.
	s, err = r.FindSession(f.session.ID)
	require.NoError(t, err)
	s.Status = models.StatusFinished
	require.NoError(t, r.SaveSessionState(s))
	fin, err := r.FindFinishedSession(f.stage.ID)
	require.NoError(t, err)
	assert.Equal(t, f.session.ID, fin.ID)
	_, err = r.FindOpenSession(f.game.ID)
	assert.ErrorIs(t, err, ErrNotFound)
	err = New(testDB).InTx(ctx, func(tx *Repo) error { return tx.PurgeQuiz(missing) })
	assert.ErrorIs(t, err, ErrNotFound)
	// Yeni oturum oluşturma.
	s2 := models.GameSession{GameID: f.game.ID, StageID: f.stage.ID, ContentLocale: "tr", PlayersEnabled: true, Status: models.StatusLobby}
	require.NoError(t, r.CreateSession(&s2))
	sq2 := models.SessionQuestion{SessionID: s2.ID, GameQuestionID: f.q.ID, Ordinal: 1, Status: models.SQShown, AnswerMode: models.ModeBoth,
		Points: 10, CorrectOptionID: &f.opts[1].ID, ScoringRule: "fixed", ShownAt: now}
	require.NoError(t, r.CreateSQ(&sq2))
	ls, err := r.FindLatestSession(f.game.ID)
	require.NoError(t, err)
	assert.Equal(t, s2.ID, ls.ID)
}
