package services

import (
	"bytes"
	"strings"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/pkg/mediaproc"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// limitEnv kendi hesabı olan stüdyo ortamıdır: paketi testler arasında paylaşılmaz.
type limitEnv struct {
	*studioEnv
	accounts *Accounts
	owner    uuid.UUID
}

func newLimitEnv(t *testing.T, plan string) *limitEnv {
	t.Helper()
	e := &limitEnv{studioEnv: newStudioEnv(t, 0, 0)}
	e.accounts = NewAccounts(testStore, e.clock)
	u := models.User{Email: uuid.NewString() + "@test.local", Name: "Okul", PasswordHash: "x"}
	require.NoError(t, testStore.Repo(e.ctx).CreateUser(&u))
	e.owner = u.ID
	e.plan(plan)
	return e
}

func (e *limitEnv) plan(p string) {
	e.t.Helper()
	require.NoError(e.t, e.accounts.Update(e.ctx, PanelActor(testOwner), e.owner, AccountPatch{Plan: &p}))
}

func (e *limitEnv) override(capability string, value *int, days *int) {
	e.t.Helper()
	require.NoError(e.t, e.accounts.SetOverride(e.ctx, testOwner, e.owner, OverrideInput{Capability: capability, Value: value, Days: days}))
}

func (e *limitEnv) newQuiz() uuid.UUID {
	e.t.Helper()
	q, err := e.studio.CreateQuiz(e.ctx, e.owner, QuizInput{Title: tx("Q", "Q"), ContentLocales: []string{"tr", "en"}, DefaultLocale: "tr"})
	require.NoError(e.t, err)
	_, err = e.studio.CreateQuestion(e.ctx, q.Row.ID, mcq("S", 0, 3))
	require.NoError(e.t, err)
	return q.Row.ID
}

func (e *limitEnv) newCompetition(teams int) uuid.UUID {
	e.t.Helper()
	title, locales, def := tx("Y", "C"), []string{"tr", "en"}, "tr"
	c, err := e.studio.CreateCompetition(e.ctx, e.owner, CompetitionInput{Title: &title, ContentLocales: &locales, DefaultLocale: &def})
	require.NoError(e.t, err)
	_, err = e.studio.ReplaceCompetitionStages(e.ctx, c.ID, []CompetitionStageInput{{QuizID: e.newQuiz()}})
	require.NoError(e.t, err)
	e.addTeams(c.ID, teams)
	return c.ID
}

func (e *limitEnv) addTeams(competition uuid.UUID, n int) (last uuid.UUID) {
	e.t.Helper()
	for range n {
		tm, err := e.studio.CreateCompetitionTeam(e.ctx, competition, TeamInput{Name: tx("G"+randHex(4), "T"+randHex(4))})
		require.NoError(e.t, err)
		last = tm.ID
	}
	return last
}

func (e *limitEnv) start(source uuid.UUID, competition bool) (*OpenGameResult, error) {
	return e.studio.OpenGame(e.ctx, source, OpenGameInput{Competition: competition, RequestID: uuid.New()}, Client{})
}

// Var olan (standard) hesap hiçbir hakkını kaybetmez: çok sayıda açık oyun, 100 gruplu açık giriş, 40 hazır grup.
func TestStandardAccountKeepsRights(t *testing.T) {
	e := newLimitEnv(t, models.PlanStandard)
	var last *OpenGameResult
	for range 5 {
		res, err := e.start(e.newQuiz(), false)
		require.NoError(t, err)
		last = res
	}
	for range maxOpenTeams {
		_, err := e.access.JoinOpen(e.ctx, *last.Game.PIN, "G"+randHex(6), "")
		require.NoError(t, err)
	}
	_, err := e.start(e.newCompetition(maxTeamsPerCompetition), true)
	require.NoError(t, err)
}

func TestOpenGameLimit(t *testing.T) {
	e := newLimitEnv(t, models.PlanLimited)
	quizzes := []uuid.UUID{e.newQuiz(), e.newQuiz(), e.newQuiz(), e.newQuiz(), e.newQuiz()}
	competition := e.newCompetition(2)

	// Eşzamanlı açılışlarda yalnız biri kazanır.
	type result struct {
		id  uuid.UUID
		err error
	}
	results := make(chan result, len(quizzes)+1)
	run := func(id uuid.UUID, comp bool) {
		res, err := e.start(id, comp)
		if err != nil {
			results <- result{err: err}
			return
		}
		results <- result{id: res.Game.ID}
	}
	for _, q := range quizzes {
		go run(q, false)
	}
	go run(competition, true)
	var opened []uuid.UUID
	for range len(quizzes) + 1 {
		r := <-results
		if r.err != nil {
			assert.ErrorIs(t, r.err, ErrOpenGameLimit)
			continue
		}
		opened = append(opened, r.id)
	}
	require.Len(t, opened, 1)

	// Demo sayılmaz ve sınıra takılmaz.
	_, err := e.studio.StartDemo(e.ctx, e.owner, DemoInput{}, Client{})
	require.NoError(t, err)

	// Oyun bitince yer açılır; süren demo yer kaplamaz.
	require.NoError(t, e.studio.EndGame(e.ctx, opened[0], AdminActor(e.owner), false))
	in := OpenGameInput{RequestID: uuid.New()}
	first, err := e.studio.OpenGame(e.ctx, quizzes[0], in, Client{})
	require.NoError(t, err)
	again, err := e.studio.OpenGame(e.ctx, quizzes[0], in, Client{})
	require.NoError(t, err, "aynı isteğin tekrarı sınıra takılmaz")
	assert.Equal(t, first.Game.ID, again.Game.ID)
	_, err = e.start(quizzes[1], false)
	require.ErrorIs(t, err, ErrOpenGameLimit)

	// Süreli istisna yer açar, dolunca kendiliğinden kalkar; açılmış oyunlar sürer.
	e.override(models.CapOpenGames, nil, ptr(1))
	_, err = e.start(quizzes[1], false)
	require.NoError(t, err)
	e.clock.Advance(24 * time.Hour)
	_, err = e.start(quizzes[2], false)
	require.ErrorIs(t, err, ErrOpenGameLimit)
	g, err := testStore.Repo(e.ctx).FindGame(first.Game.ID)
	require.NoError(t, err)
	assert.Equal(t, models.GameOpen, g.Status)
}

func TestTeamLimitFrozenAtOpen(t *testing.T) {
	e := newLimitEnv(t, models.PlanStandard)
	e.override(models.CapTeamsPerGame, ptr(3), nil)
	join := func(res *OpenGameResult) error {
		_, err := e.access.JoinOpen(e.ctx, *res.Game.PIN, "G"+randHex(6), "")
		return err
	}
	small, err := e.start(e.newQuiz(), false)
	require.NoError(t, err)

	// Sınır büyüyünce süren oyun eski sınırında kalır, yeni oyun yenisini alır.
	e.override(models.CapTeamsPerGame, ptr(5), nil)
	for range 3 {
		require.NoError(t, join(small))
	}
	require.ErrorIs(t, join(small), ErrGameFull)
	big, err := e.start(e.newQuiz(), false)
	require.NoError(t, err)
	e.override(models.CapTeamsPerGame, ptr(2), nil)
	for range 5 {
		require.NoError(t, join(big), "daralan sınır süren oyunu etkilemez")
	}
	require.ErrorIs(t, join(big), ErrGameFull)

	// Hazır gruplar: seçim sınırı aşamaz, sonradan eklenen grup da.
	e.override(models.CapTeamsPerGame, ptr(3), nil)
	c := e.newCompetition(3)
	res, err := e.start(c, true)
	require.NoError(t, err)
	extra := e.addTeams(c, 1)
	_, err = e.studio.AddGameTeam(e.ctx, res.Game.ID, extra)
	require.ErrorIs(t, err, ErrTeamLimit)
	require.NoError(t, e.studio.EndGame(e.ctx, res.Game.ID, AdminActor(e.owner), false))
	_, err = e.start(c, true)
	require.ErrorIs(t, err, ErrPlanTeamLimit)
	demo, err := e.studio.StartDemo(e.ctx, e.owner, DemoInput{CompetitionID: &c}, Client{})
	require.NoError(t, err)
	assert.Len(t, demo.Bots, 4, "demo grup sınırına takılmaz")
	open, err := e.studio.StartDemo(e.ctx, e.owner, DemoInput{}, Client{})
	require.NoError(t, err)
	for range 4 {
		require.NoError(t, join(open))
	}
}

// Kota site varsayılanından ve istisnadan gelir, paketten gelmez; aşan hesapta dosya silinmez, yalnız yeni yükleme (yedekten de) reddedilir.
func TestMediaQuotaFollowsCapabilities(t *testing.T) {
	e := newLimitEnv(t, models.PlanStandard)
	st, err := mediaproc.NewStorage(t.TempDir())
	require.NoError(t, err)
	m := NewMedia(MediaOptions{Store: testStore, Storage: st, Clock: e.clock, QuotaBytes: 500 << 20})
	up := func() (*MediaItem, error) {
		return m.Upload(e.ctx, UploadInput{OwnerID: e.owner, Data: pngBytes(t, 64, 64)})
	}
	item, err := up()
	require.NoError(t, err)
	quiz := e.newQuiz()
	require.NoError(t, testStore.DB().Model(&models.Quiz{}).Where("id = ?", quiz).Update("cover_asset_id", item.Asset.ID).Error)
	var backup bytes.Buffer
	b, err := e.studio.PrepareBackup(e.ctx, quiz)
	require.NoError(t, err)
	require.NoError(t, b.Write(e.ctx, st, &backup))
	restore := func() error {
		_, err := e.studio.RestoreBackup(e.ctx, m, e.owner, bytes.NewReader(backup.Bytes()), int64(backup.Len()))
		return err
	}
	require.NoError(t, restore())

	// Hesap 200 MiB kullanıyor: 500 MiB'a sığar, varsayılan 100 MiB'a inince sığmaz.
	require.NoError(t, testStore.DB().Model(&models.MediaAsset{}).Where("owner_id = ?", e.owner).
		Updates(map[string]any{"size_bytes": 200 << 20, "sha256": strings.Repeat("0", 64)}).Error) // özet değişir: yedek var olan dosyayı yeniden kullanamaz
	count := func() (n int64) {
		require.NoError(t, testStore.DB().Model(&models.MediaAsset{}).Where("owner_id = ?", e.owner).Count(&n).Error)
		return n
	}
	for _, plan := range models.Plans {
		e.plan(plan)
		_, err = up()
		require.NoError(t, err, "paket alanı değiştirmez: %s", plan)
	}
	require.NoError(t, testStore.DB().Model(&models.MediaAsset{}).Where("owner_id = ?", e.owner).Update("sha256", strings.Repeat("0", 64)).Error)
	setDefault := func(mb int) {
		t.Helper()
		require.NoError(t, e.accounts.SetDefaultMediaQuotaMB(e.ctx, testOwner, &mb))
	}
	t.Cleanup(func() { require.NoError(t, testStore.DB().Exec(`DELETE FROM site_settings`).Error) })
	setDefault(100)
	before := count()
	_, err = up()
	require.ErrorIs(t, err, ErrStorageQuota)
	require.ErrorIs(t, restore(), ErrStorageQuota)
	assert.Equal(t, before, count(), "var olan dosyalar kalır")
	e.override(models.CapMediaQuotaMB, ptr(300), ptr(7))
	_, err = up()
	require.NoError(t, err)
	e.clock.Advance(7 * 24 * time.Hour)
	_, err = up()
	require.ErrorIs(t, err, ErrStorageQuota, "istisna dolunca site varsayılanına döner")
	setDefault(400)
	_, err = up()
	require.NoError(t, err, "yeni varsayılan aynı servis örneğinde hemen geçerli")
	setDefault(0)
	_, err = up()
	require.ErrorIs(t, err, ErrStorageQuota, "0 sınırsız değildir")
	seed := NewMedia(MediaOptions{Store: testStore, Storage: st, Clock: e.clock})
	_, err = seed.Upload(e.ctx, UploadInput{OwnerID: e.owner, Data: pngBytes(t, 64, 64)})
	require.NoError(t, err, "seed'de kota yoktur")
}

// Eşzamanlı okumalar dolan istisnayı bir kez bildirir; okunmadan yerine yazılan dolmuş istisna da bildirilir.
func TestExpiredOverrideNotifiedOnce(t *testing.T) {
	e := newLimitEnv(t, models.PlanStandard)
	expired := func() (n int) {
		t.Helper()
		page, err := e.accounts.Notifications(e.ctx, e.owner, "", 0)
		require.NoError(t, err)
		for _, it := range page.Items {
			if it.Kind == models.NotifyOverrideExpired {
				n++
			}
		}
		return n
	}
	e.override(models.CapShare, ptr(0), ptr(1))
	assert.Zero(t, expired())
	e.clock.Advance(24 * time.Hour)
	errs := make(chan error, 8)
	for range 8 {
		go func() { _, err := e.accounts.Notifications(e.ctx, e.owner, "", 0); errs <- err }()
	}
	for range 8 {
		require.NoError(t, <-errs)
	}
	assert.Equal(t, 1, expired())

	e.override(models.CapShare, ptr(0), ptr(1))
	e.clock.Advance(24 * time.Hour)
	e.override(models.CapShare, ptr(0), ptr(1))
	assert.Equal(t, 2, expired())
	e.clock.Advance(24 * time.Hour)
	require.NoError(t, e.accounts.RemoveOverride(e.ctx, testOwner, e.owner, models.CapShare, true))
	assert.Equal(t, 3, expired())
}
