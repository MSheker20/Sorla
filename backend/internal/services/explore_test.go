package services

import (
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/pkg/mediaproc"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type exploreEnv struct {
	*limitEnv
	x   *Explore
	mod uuid.UUID // işlemi yapan başka hesap
}

func newExploreEnv(t *testing.T) *exploreEnv {
	t.Helper()
	e := &exploreEnv{limitEnv: newLimitEnv(t, models.PlanStandard)}
	st, err := mediaproc.NewStorage(t.TempDir())
	require.NoError(t, err)
	e.x = NewExplore(e.studio, e.accounts, NewMedia(MediaOptions{Store: testStore, Storage: st, Clock: e.clock, QuotaBytes: 500 << 20}))
	e.mod = e.account("Denetçi")
	return e
}

func (e *exploreEnv) account(name string) uuid.UUID {
	e.t.Helper()
	u := models.User{Email: uuid.NewString() + "@test.local", Name: name, PasswordHash: "x"}
	require.NoError(e.t, testStore.Repo(e.ctx).CreateUser(&u))
	return u.ID
}

var historyForAll = SharingInput{Visibility: "public", Category: ptrTo("history"), Audience: ptrTo("everyone")}

func ptrTo[T any](v T) *T { return &v }

func (e *exploreEnv) share(id uuid.UUID) {
	e.t.Helper()
	_, err := e.x.SetSharing(e.ctx, id, historyForAll)
	require.NoError(e.t, err)
}

// shared yeni bir quiz'i paylaşıp kimliğini döner.
func (e *exploreEnv) shared() uuid.UUID {
	e.t.Helper()
	id := e.newQuiz()
	e.share(id)
	return id
}

func (e *exploreEnv) quizRow(id uuid.UUID) models.Quiz {
	e.t.Helper()
	q, err := testStore.Repo(e.ctx).FindQuiz(id)
	require.NoError(e.t, err)
	return *q
}

func (e *exploreEnv) visible(id uuid.UUID) bool {
	e.t.Helper()
	_, err := e.x.Visible(e.ctx, id)
	if err != nil {
		require.ErrorIs(e.t, err, ErrNotFound)
	}
	return err == nil
}

func (e *exploreEnv) countRows(query string, args ...any) int {
	e.t.Helper()
	var n int
	require.NoError(e.t, testStore.DB().Raw(query, args...).Scan(&n).Error)
	return n
}

// concurrently işleri aynı anda başlatır ve hatalarını döner.
func concurrently(fns ...func() error) []error {
	errs := make([]error, len(fns))
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i, fn := range fns {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			errs[i] = fn()
		}()
	}
	close(start)
	wg.Wait()
	return errs
}

// Görünürlüğün SQL'i ile Go'daki yetki hesabı her paket ve istisna bileşiminde aynı sonucu verir.
func TestOwnerSharesMatchesCapabilities(t *testing.T) {
	e := newExploreEnv(t)
	r := testStore.Repo(e.ctx)
	now := e.clock.Now().UTC()
	values := []*int{nil, ptrTo(0), ptrTo(1)}
	for _, plan := range models.Plans {
		e.plan(plan)
		for _, permanent := range values {
			for _, temporary := range values {
				for _, until := range []time.Time{now.Add(-time.Second), now, now.Add(time.Second)} {
					require.NoError(t, testStore.DB().Exec(`DELETE FROM account_overrides WHERE user_id = ?`, e.owner).Error)
					put := func(v *int, exp *time.Time) {
						if v != nil {
							_, err := r.PutAccountOverride(&models.AccountOverride{UserID: e.owner, Capability: models.CapShare, Value: v, ExpiresAt: exp, CreatedBy: testOwner, CreatedAt: now})
							require.NoError(t, err)
						}
					}
					put(permanent, nil)
					put(temporary, &until)
					overrides, err := r.ListAccountOverrides(e.owner)
					require.NoError(t, err)
					got, err := r.OwnerShares(e.owner, now)
					require.NoError(t, err)
					assert.Equal(t, effectiveCapabilities(plan, overrides, now, 1).Share, got, "%s %v %v %v", plan, permanent, temporary, until.Sub(now))
				}
			}
		}
	}
}

func TestSharingRules(t *testing.T) {
	e := newExploreEnv(t)
	id := e.newQuiz()
	before := e.quizRow(id)
	set := func(in SharingInput) error { _, err := e.x.SetSharing(e.ctx, id, in); return err }
	private := SharingInput{Visibility: "private"}

	for _, in := range []SharingInput{{}, {Visibility: "x"}, {Visibility: "public"}, {Visibility: "public", Category: ptrTo("history")},
		{Visibility: "public", Category: ptrTo("x"), Audience: ptrTo("adult")}, {Visibility: "public", Category: ptrTo("art"), Audience: ptrTo("x")}} {
		assert.ErrorIs(t, set(in), ErrValidation)
	}
	require.NoError(t, set(private), "hiç paylaşılmamış quiz için de serbesttir")

	empty, err := e.studio.CreateQuiz(e.ctx, e.owner, QuizInput{Title: tx("Boş", ""), ContentLocales: []string{"tr"}, DefaultLocale: "tr"})
	require.NoError(t, err)
	_, err = e.x.SetSharing(e.ctx, empty.Row.ID, historyForAll)
	assert.ErrorIs(t, err, ErrQuizNotReady)

	require.NoError(t, set(historyForAll))
	first := e.quizRow(id)
	assert.True(t, e.visible(id))
	assert.Equal(t, before.UpdatedAt, first.UpdatedAt, "paylaşmak stüdyo sırasını değiştirmez")

	// Kapatıp açmak ilk paylaşım anını değiştirmez; kategori ve kitle kalır.
	e.clock.Advance(time.Hour)
	require.NoError(t, set(private))
	assert.False(t, e.visible(id))
	assert.Equal(t, "history", *e.quizRow(id).Category)
	require.NoError(t, set(SharingInput{Visibility: "public", Category: ptrTo("art"), Audience: ptrTo("adult")}))
	assert.Equal(t, first.SharedAt, e.quizRow(id).SharedAt)

	// Sonradan eksilen quizin kategorisi değişir, ama özel yapılınca yeniden paylaşılamaz.
	require.NoError(t, testStore.DB().Exec(`DELETE FROM questions WHERE quiz_id = ?`, id).Error)
	require.NoError(t, set(historyForAll))
	require.NoError(t, set(private))
	assert.ErrorIs(t, set(historyForAll), ErrQuizNotReady)

	// E-posta biçimindeki eski ad paylaşmayı durdurur; hata hazırlıktan önce söylenir.
	require.NoError(t, testStore.DB().Exec(`UPDATE users SET name = 'okul@ornek.com' WHERE id = ?`, e.owner).Error)
	assert.ErrorIs(t, set(historyForAll), ErrAccountNameEmail)
	e.plan(models.PlanLimited)
	assert.ErrorIs(t, set(historyForAll), ErrCapabilityDisabled)
	require.NoError(t, set(private), "özel yapmak yetki istemez")
}

// Yetki kapanınca paylaşımlar gizlenir, süre dolunca satırlara dokunulmadan geri gelir.
func TestVisibilityFollowsCapability(t *testing.T) {
	e := newExploreEnv(t)
	id := e.shared()
	e.override(models.CapShare, ptrTo(0), ptrTo(7))
	assert.False(t, e.visible(id))
	res, err := e.studio.GetQuiz(e.ctx, id)
	require.NoError(t, err)
	assert.False(t, res.ShareAllowed)
	assert.Equal(t, "public", res.Row.Visibility)
	e.clock.Advance(7*24*time.Hour + time.Second)
	assert.True(t, e.visible(id))
	require.NoError(t, e.accounts.SetDisabled(e.ctx, PanelActor(testOwner), e.owner, true))
	assert.False(t, e.visible(id), "dondurulan hesabın paylaşımı görünmez")
}

func TestRemoveAndUnlock(t *testing.T) {
	e := newExploreEnv(t)
	hidden, id := e.newQuiz(), e.shared()
	spam := Removal{Reason: "spam", Note: " not "}
	assert.ErrorIs(t, e.x.Remove(e.ctx, e.mod, hidden, spam), ErrNotFound, "özel quizin varlığı söylenmez")
	assert.ErrorIs(t, e.x.Remove(e.ctx, e.mod, id, Removal{Reason: "x"}), ErrValidation)
	assert.ErrorIs(t, e.x.Unlock(e.ctx, e.mod, id), ErrNotFound, "kilitli değil")

	// İki moderatör aynı anda: tek kayıt, tek bildirim.
	for _, err := range concurrently(func() error { return e.x.Remove(e.ctx, e.mod, id, spam) }, func() error { return e.x.Remove(e.ctx, testOwner, id, spam) }) {
		require.NoError(t, err)
	}
	events := `SELECT count(*) FROM platform_events WHERE account_id = ? AND action = ?`
	notes := `SELECT count(*) FROM account_notifications WHERE user_id = ? AND kind = ?`
	assert.Equal(t, 1, e.countRows(events, e.owner, "quiz_removed"))
	assert.Equal(t, 1, e.countRows(notes, e.owner, "quiz_removed"))
	q := e.quizRow(id)
	assert.Equal(t, []string{"private", "spam", "not", "history"}, []string{q.Visibility, *q.RemovedReason, *q.RemovedNote, *q.Category})
	_, err := e.x.SetSharing(e.ctx, id, historyForAll)
	assert.ErrorIs(t, err, ErrQuizShareLocked)
	_, err = e.x.SetSharing(e.ctx, id, SharingInput{Visibility: "private"})
	require.NoError(t, err)
	assert.NotNil(t, e.quizRow(id).RemovedAt, "özel yapmak kilidi açmaz")

	require.NoError(t, e.x.Unlock(e.ctx, e.mod, id))
	q = e.quizRow(id)
	assert.Equal(t, "private", q.Visibility)
	assert.Nil(t, q.RemovedAt)
	assert.Nil(t, q.RemovedBy)
	assert.Equal(t, 1, e.countRows(notes, e.owner, "quiz_unlocked"))
	e.share(id)

	// Kendi quizini kaldıran moderatöre bildirim yazılmaz, kayıt yazılır.
	require.NoError(t, e.x.Remove(e.ctx, e.owner, id, spam))
	assert.Equal(t, 2, e.countRows(events, e.owner, "quiz_removed"))
	assert.Equal(t, 1, e.countRows(notes, e.owner, "quiz_removed"))
}

// Paylaşma ile kaldırma yarışınca kilit her zaman kazanır: kaldırılmış quiz görünür kalmaz.
func TestShareVersusRemove(t *testing.T) {
	e := newExploreEnv(t)
	for range lockRaceRounds {
		id := e.shared()
		errs := concurrently(func() error { _, err := e.x.SetSharing(e.ctx, id, historyForAll); return err },
			func() error { return e.x.Remove(e.ctx, e.mod, id, Removal{Reason: "spam"}) })
		require.True(t, allowedCode(errs[0], ErrQuizShareLocked.Code), "%v", errs[0])
		require.NoError(t, errs[1])
		assert.False(t, e.visible(id))
		assert.NotNil(t, e.quizRow(id).RemovedAt)
	}
}

func (e *exploreEnv) addMedia(owner uuid.UUID) models.MediaAsset {
	e.t.Helper()
	key, err := mediaproc.NewKey("png")
	require.NoError(e.t, err)
	body := []byte(uuid.NewString())
	require.NoError(e.t, e.x.media.storage.Write(key, body))
	m := models.MediaAsset{OwnerID: &owner, Kind: "image", Mime: "image/png", StorageKey: key, SizeBytes: len(body), SHA256: randHex(64), OriginalName: "gizli-ad.png"}
	require.NoError(e.t, testStore.DB().Create(&m).Error)
	return m
}

func TestDeleteSharedQuiz(t *testing.T) {
	e := newExploreEnv(t)
	id, other := e.shared(), e.newQuiz()
	only, both, foreign := e.addMedia(e.owner), e.addMedia(e.owner), e.addMedia(testOwner)
	set := func(quiz uuid.UUID, col string, m models.MediaAsset) {
		require.NoError(t, testStore.DB().Exec(`UPDATE `+map[string]string{"image": "questions SET image_asset_id = ? WHERE quiz_id = ?", "cover": "quizzes SET cover_asset_id = ? WHERE id = ?"}[col], m.ID, quiz).Error)
	}
	set(id, "image", only)
	set(id, "cover", both)
	set(other, "cover", both)
	require.NoError(t, testStore.DB().Create(&models.QuizSlide{QuizID: id, SlideContent: models.SlideContent{ImageAssetID: &foreign.ID}}).Error)
	spam := Removal{Reason: "copyright", Note: "kaynak"}
	del := func(id uuid.UUID, title string) error { return e.x.Delete(e.ctx, e.mod, id, title, spam) }

	assert.ErrorIs(t, del(other, "Q"), ErrNotFound, "hiç paylaşılmamış quiz")
	assert.ErrorIs(t, del(id, "yanlış"), ErrConfirmationMismatch)
	res, err := e.start(id, false)
	require.NoError(t, err)
	err = del(id, "Q")
	assert.ErrorIs(t, err, ErrGameOpen)
	var detail *GameOpenError
	assert.NotErrorAs(t, err, &detail, "sahibinin oyun kimliği dönmez")
	require.NoError(t, e.game.AbortOpenSession(e.ctx, res.Game.ID, e.owner, "ABORT"))
	_, err = e.studio.FinishGame(e.ctx, res.Game.ID)
	require.NoError(t, err)
	comp := e.newCompetition(0)
	_, err = e.studio.ReplaceCompetitionStages(e.ctx, comp, []CompetitionStageInput{{QuizID: id}})
	require.NoError(t, err)
	err = del(id, "Q")
	assert.ErrorIs(t, err, ErrQuizInCompetition)
	var used *QuizInCompetitionError
	assert.NotErrorAs(t, err, &used, "yarışma başlığı dönmez")
	_, err = e.studio.ReplaceCompetitionStages(e.ctx, comp, []CompetitionStageInput{{QuizID: other}})
	require.NoError(t, err)

	e.override(models.CapShare, ptrTo(0), nil) // gizlenmiş paylaşım da silinebilir
	require.NoError(t, del(id, "Q"))
	_, err = testStore.Repo(e.ctx).FindQuiz(id)
	assert.ErrorIs(t, err, repository.ErrNotFound)
	left := func(m models.MediaAsset) bool {
		n := e.countRows(`SELECT count(*) FROM media_assets WHERE id = ?`, m.ID)
		assert.Equal(t, n == 1, e.x.media.storage.Exists(m.StorageKey), "kayıt ve dosya birlikte durur")
		return n == 1
	}
	assert.False(t, left(only))
	assert.True(t, left(both), "öbür quizde kullanılıyor")
	assert.True(t, left(foreign), "sahibinin olmayan medyaya dokunulmaz")
	assert.Equal(t, 1, e.countRows(`SELECT count(*) FROM account_notifications WHERE user_id = ? AND kind = 'quiz_deleted' AND data->'quiz_id' IS NULL`, e.owner))
	assert.Equal(t, 1, e.countRows(`SELECT count(*) FROM platform_events WHERE account_id = ? AND action = 'quiz_deleted' AND detail = jsonb_build_object('quiz_id', ?::text, 'reason', 'copyright', 'quiz_title', '{"tr":"Q","en":"Q"}'::jsonb)`, e.owner, id.String()))
}

// Medya, sahibi onu başka quiz'e bağlarken silinirse ne kayıp ne iç hata olur.
func TestDeleteSharedQuizMediaRace(t *testing.T) {
	e := newExploreEnv(t)
	for range lockRaceRounds {
		id, other := e.shared(), e.newQuiz()
		m := e.addMedia(e.owner)
		require.NoError(t, testStore.DB().Exec(`UPDATE quizzes SET cover_asset_id = ? WHERE id = ?`, m.ID, id).Error)
		errs := concurrently(func() error { return e.x.Delete(e.ctx, e.mod, id, "Q", Removal{Reason: "spam"}) }, func() error {
			_, err := e.studio.PatchQuiz(e.ctx, other, QuizPatch{CoverAssetID: Opt[*uuid.UUID]{Set: true, Val: &m.ID}})
			return err
		})
		require.NoError(t, errs[0])
		require.True(t, allowedCode(errs[1], ErrValidation.Code), "%v", errs[1])
		assert.Equal(t, errs[1] == nil, e.x.media.storage.Exists(m.StorageKey))
	}
}
