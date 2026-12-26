package services

import (
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func (e *exploreEnv) report(by, quiz uuid.UUID) error {
	_, err := e.x.Report(e.ctx, by, quiz, Removal{Reason: "spam", Note: "not"})
	return err
}

func (e *exploreEnv) reviewed(user uuid.UUID) []string {
	e.t.Helper()
	var out []string
	require.NoError(e.t, testStore.DB().Raw(`SELECT data::text FROM account_notifications WHERE user_id = ? AND kind = 'report_reviewed' ORDER BY id`, user).Scan(&out).Error)
	return out
}

func (e *exploreEnv) events(action string) int {
	e.t.Helper()
	return e.countRows(`SELECT count(*) FROM platform_events WHERE account_id = ? AND action = ?`, e.owner, action)
}

// Bildirene giden haber kapatma, kaldırma ve silmede bayt bayt aynıdır; açık bildirimi olmayana gitmez.
func TestReportOutcomesLookAlike(t *testing.T) {
	e := newExploreEnv(t)
	a, b := e.account("A"), e.account("B")
	id := e.shared()
	assert.ErrorIs(t, e.report(e.owner, id), ErrOwnQuiz)
	assert.ErrorIs(t, e.report(a, e.newQuiz()), ErrNotFound)
	_, err := e.x.Report(e.ctx, a, id, Removal{Reason: "x"})
	assert.ErrorIs(t, err, ErrValidation)

	created, err := e.x.Report(e.ctx, a, id, Removal{Reason: "spam", Note: "ilk"})
	require.NoError(t, err)
	assert.True(t, created)
	created, err = e.x.Report(e.ctx, a, id, Removal{Reason: "copyright", Note: "ikinci"})
	require.NoError(t, err)
	assert.False(t, created)
	assert.Equal(t, 1, e.countRows(`SELECT count(*) FROM quiz_reports WHERE quiz_id = ? AND reason = 'spam' AND note = 'ilk'`, id))

	// Sahibi özel yapsa da bildirim kalır ve moderatör işlem yapabilir.
	_, err = e.x.SetSharing(e.ctx, id, SharingInput{Visibility: "private"})
	require.NoError(t, err)
	page, err := e.x.Reports(e.ctx, "", 200, "")
	require.NoError(t, err)
	require.NotEmpty(t, page.Items)
	assert.Equal(t, []any{id, false, false, 1}, []any{page.Items[0].ID, page.Items[0].Visible, page.Items[0].Locked, page.Items[0].ReportCount})
	require.NoError(t, e.x.DismissReports(e.ctx, e.mod, id))
	require.NoError(t, e.x.DismissReports(e.ctx, e.mod, id), "açık bildirim yoksa sessizce biter")
	assert.Equal(t, 1, e.events("reports_dismissed"))
	assert.Nil(t, e.quizRow(id).RemovedAt)

	e.share(id)
	require.NoError(t, e.report(a, id)) // kapandıktan sonra yeniden bildirilebilir
	require.NoError(t, e.report(b, id))
	require.NoError(t, e.x.Remove(e.ctx, b, id, Removal{Reason: "spam"})) // b kendi bildirimini kapatır: ona haber gitmez
	assert.Zero(t, e.countRows(`SELECT count(*) FROM quiz_reports WHERE quiz_id = ? AND closed_at IS NULL`, id))
	assert.Equal(t, 2, e.countRows(`SELECT count(*) FROM quiz_reports WHERE quiz_id = ? AND outcome = 'removed'`, id))

	require.NoError(t, e.x.Unlock(e.ctx, e.mod, id))
	e.share(id)
	require.NoError(t, e.report(a, id))
	require.NoError(t, e.x.Delete(e.ctx, e.mod, id, "Q", Removal{Reason: "spam"}))
	got := e.reviewed(a)
	require.Len(t, got, 3)
	assert.Equal(t, `{"quiz_title": {"en": "Q", "tr": "Q"}}`, got[0])
	assert.Equal(t, []string{got[0], got[0]}, got[1:])
	assert.Empty(t, e.reviewed(b))

	// Sahibi silerse bildirene haber gitmez.
	own := e.shared()
	require.NoError(t, e.report(a, own))
	require.NoError(t, e.studio.DeleteQuiz(e.ctx, own, "Q"))
	assert.Len(t, e.reviewed(a), 3)
}

func TestReportListPaging(t *testing.T) {
	e := newExploreEnv(t)
	quizzes := []uuid.UUID{e.shared(), e.shared(), e.shared()}
	for i, id := range quizzes {
		for range i + 1 {
			e.clock.Advance(time.Minute)
			require.NoError(t, e.report(e.account("Bildiren"), id))
		}
	}
	var got []uuid.UUID
	cursor := ""
	for range 3 { // en yeni üç quiz bu testindir
		page, err := e.x.Reports(e.ctx, "open", 1, cursor)
		require.NoError(t, err)
		require.Len(t, page.Items, 1)
		got = append(got, page.Items[0].ID)
		cursor = page.NextCursor
	}
	assert.Equal(t, []uuid.UUID{quizzes[2], quizzes[1], quizzes[0]}, got)
	for _, bad := range [][2]string{{"x", ""}, {"open", "x"}} {
		_, err := e.x.Reports(e.ctx, bad[0], 0, bad[1])
		assert.ErrorIs(t, err, ErrValidation)
	}

	// En yeni 50 bildirim döner, sayı hepsinindir; açık ve kapanmış listeler ayrıdır.
	require.NoError(t, testStore.DB().Exec(`WITH u AS (INSERT INTO users (email, name, password_hash) SELECT gen_random_uuid()||'@test.local', 'Çok', 'x' FROM generate_series(1,55) RETURNING id)
INSERT INTO quiz_reports (quiz_id, quiz_title, reporter_id, reason, created_at) SELECT ?, '{"tr":"Eski"}', id, 'other', ? FROM u`, quizzes[2], e.clock.Now().Add(-time.Hour)).Error)
	page, err := e.x.Reports(e.ctx, "open", 1, "")
	require.NoError(t, err)
	assert.Equal(t, []any{quizzes[2], 58, 50, "Q"}, []any{page.Items[0].ID, page.Items[0].ReportCount, len(page.Items[0].Reports), page.Items[0].Title["tr"]})
	require.NoError(t, e.x.DismissReports(e.ctx, e.mod, quizzes[2]))
	page, err = e.x.Reports(e.ctx, "closed", 1, "")
	require.NoError(t, err)
	assert.Equal(t, quizzes[2], page.Items[0].ID)
	assert.Equal(t, "dismissed", *page.Items[0].Reports[0].Outcome)
}

func TestSuspendSharing(t *testing.T) {
	e := newExploreEnv(t)
	id := e.shared()
	suspend := func(days int) (time.Time, error) {
		return e.x.SuspendSharing(e.ctx, e.mod, id, SuspensionInput{Days: days, Reason: "aynı quiz üç kez"})
	}
	for _, d := range []int{0, 1, 8, 365} {
		_, err := suspend(d)
		assert.ErrorIs(t, err, ErrValidation)
	}
	_, err := e.x.SuspendSharing(e.ctx, e.mod, e.newQuiz(), SuspensionInput{Days: 7})
	assert.ErrorIs(t, err, ErrNotFound)

	e.override(models.CapShare, ptrTo(1), nil)      // kalıcı kayda dokunulmaz
	e.override(models.CapShare, ptrTo(1), ptrTo(1)) // süresi dolacak: bildirimi kaybolmamalı
	e.clock.Advance(25 * time.Hour)
	start := e.clock.Now().UTC()
	until, err := suspend(30)
	require.NoError(t, err)
	assert.Equal(t, start.Add(30*24*time.Hour), until)
	assert.False(t, e.visible(id))
	kind := func(k string) int {
		return e.countRows(`SELECT count(*) FROM account_notifications WHERE user_id = ? AND kind = ?`, e.owner, k)
	}
	assert.Equal(t, 1, kind("override_expired"))
	assert.Equal(t, 3, kind("override_set"))
	assert.Equal(t, 1, e.countRows(`SELECT count(*) FROM account_notifications WHERE user_id = ? AND kind = 'override_set' AND data->'to'->>'reason' = 'aynı quiz üç kez'`, e.owner), "sebebi sahibi görür")
	assert.Zero(t, e.countRows(`SELECT count(*) FROM account_notifications WHERE user_id = ? AND data::text LIKE ?`, e.owner, "%"+e.mod.String()+"%"), "yapan görünmez")
	assert.Equal(t, 1, e.countRows(`SELECT count(*) FROM platform_events WHERE account_id = ? AND actor_id = ? AND action = 'share_suspended'
AND detail->>'quiz_id' = ? AND detail->>'capability' = 'share' AND detail->'from' = 'null' AND detail->'to'->>'reason' = 'aynı quiz üç kez' AND detail->'to'->>'value' = '0'`, e.owner, e.mod, id.String()))

	// Gizlenen quiz görünmediği için ancak bildirimi ya da kilidi varsa yeniden kısıtlanır; uzun olan kısalmaz.
	_, err = suspend(7)
	assert.ErrorIs(t, err, ErrNotFound)
	require.NoError(t, testStore.DB().Create(&models.QuizReport{QuizID: id, QuizTitle: tx("Q", "Q"), ReporterID: e.mod, Reason: "spam"}).Error)
	_, err = suspend(7)
	assert.ErrorIs(t, err, ErrSuspensionLonger)
	e.clock.Advance(24 * time.Hour)
	_, err = suspend(30)
	require.NoError(t, err)
	e.clock.Advance(30*24*time.Hour + time.Second)
	assert.True(t, e.visible(id), "kısıtlama kendiliğinden biter")
	assert.Equal(t, 1, e.countRows(`SELECT count(*) FROM account_overrides WHERE user_id = ? AND expires_at IS NULL AND value = 1`, e.owner))

	for _, set := range []string{"duty = 'moderator'", "duty = 'member', is_platform_owner = true"} {
		require.NoError(t, testStore.DB().Exec(`UPDATE users SET is_platform_owner = false WHERE is_platform_owner AND id <> ?`, e.owner).Error)
		require.NoError(t, testStore.DB().Exec(`UPDATE users SET `+set+` WHERE id = ?`, e.owner).Error)
		_, err = suspend(7)
		assert.ErrorIs(t, err, ErrAccountIsStaff)
	}
	require.NoError(t, testStore.DB().Exec(`UPDATE users SET is_platform_owner = false WHERE id = ?`, e.owner).Error)
	require.NoError(t, e.x.Remove(e.ctx, e.mod, id, Removal{Reason: "spam"}), "görevlinin quizi kaldırılabilir")
}

// Bildirme, kapatma, kaldırma ve kısıtlama yarışır: kaldırılan quizde açık bildirim kalmaz, kimse iki haber almaz, kilitlenme olmaz.
func TestModerationRaces(t *testing.T) {
	e := newExploreEnv(t)
	for range lockRaceRounds {
		id := e.shared()
		a, b := e.account("A"), e.account("B")
		require.NoError(t, e.report(a, id))
		errs := concurrently(
			func() error { return e.report(b, id) },
			func() error { return e.report(b, id) },
			func() error { return e.x.DismissReports(e.ctx, e.mod, id) },
			func() error { return e.x.Remove(e.ctx, e.mod, id, Removal{Reason: "spam"}) },
			func() error { return e.x.Remove(e.ctx, testOwner, id, Removal{Reason: "spam"}) },
			func() error {
				_, err := e.x.SuspendSharing(e.ctx, e.mod, id, SuspensionInput{Days: 7})
				return err
			},
			func() error { _, _, err := e.x.Copy(e.ctx, a, id, CopyInput{RequestID: uuid.New()}); return err })
		for i, err := range errs {
			if i < 2 || i == 6 { // kaldırma önce davrandıysa
				require.True(t, allowedCode(err, ErrNotFound.Code), "%d %v", i, err)
				continue
			}
			require.NoError(t, err, i)
		}
		assert.Zero(t, e.countRows(`SELECT count(*) FROM quiz_reports WHERE quiz_id = ? AND closed_at IS NULL`, id))
		assert.Len(t, e.reviewed(a), 1)
		assert.Len(t, e.reviewed(b), e.countRows(`SELECT count(*) FROM quiz_reports WHERE quiz_id = ? AND reporter_id = ?`, id, b))
		assert.Equal(t, 1, e.countRows(`SELECT count(*) FROM platform_events WHERE action = 'quiz_removed' AND detail->>'quiz_id' = ?`, id.String()))
		require.NoError(t, e.accounts.RemoveOverride(e.ctx, testOwner, e.owner, models.CapShare, true))
	}
}

// Moderatör kendi quizinin bildirimlerini kapatamaz ama quizini kaldırabilir; site sahibi kendi quizinde de kapatır.
func TestDismissOwnReports(t *testing.T) {
	e := newExploreEnv(t)
	db, a := testStore.DB(), e.account("Bildiren")
	open := func(id uuid.UUID) int {
		return e.countRows(`SELECT count(*) FROM quiz_reports WHERE quiz_id = ? AND closed_at IS NULL`, id)
	}
	id := e.shared()
	require.NoError(t, e.report(a, id))
	require.NoError(t, db.Exec(`UPDATE users SET duty = 'moderator' WHERE id = ?`, e.owner).Error)
	assert.ErrorIs(t, e.x.DismissReports(e.ctx, e.owner, id), ErrOwnQuizReports)
	assert.Equal(t, 1, open(id))
	assert.Zero(t, e.events("reports_dismissed"))
	require.NoError(t, e.x.Remove(e.ctx, e.owner, id, Removal{Reason: "spam"}))
	assert.Zero(t, open(id))

	id = e.shared()
	require.NoError(t, e.report(a, id))
	require.NoError(t, db.Exec(`UPDATE users SET is_platform_owner = false WHERE is_platform_owner`).Error)
	require.NoError(t, db.Exec(`UPDATE users SET duty = 'member', is_platform_owner = true WHERE id = ?`, e.owner).Error)
	defer func() {
		require.NoError(t, db.Exec(`UPDATE users SET is_platform_owner = false WHERE id = ?`, e.owner).Error)
	}()
	require.NoError(t, e.x.DismissReports(e.ctx, e.owner, id))
	assert.Zero(t, open(id))
}

// İşlem kaydı quizin o anki adını tutar: ad değişse, quiz silinse de eski kayıt değişmez.
func TestQuizEventsKeepTitle(t *testing.T) {
	e := newExploreEnv(t)
	id := e.shared()
	require.NoError(t, e.report(e.account("Bildiren"), id))
	rename := func(title string) {
		require.NoError(t, testStore.DB().Exec(`UPDATE quizzes SET title = jsonb_build_object('tr', ?::text) WHERE id = ?`, title, id).Error)
	}
	for _, step := range []struct {
		action string
		do     func() error
	}{
		{"reports_dismissed", func() error { return e.x.DismissReports(e.ctx, e.mod, id) }},
		{"share_suspended", func() error { _, err := e.x.SuspendSharing(e.ctx, e.mod, id, SuspensionInput{Days: 7}); return err }},
		{"quiz_removed", func() error { return e.x.Remove(e.ctx, e.mod, id, Removal{Reason: "spam"}) }},
		{"quiz_unlocked", func() error { return e.x.Unlock(e.ctx, e.mod, id) }},
		{"quiz_deleted", func() error {
			require.NoError(t, testStore.DB().Exec(`UPDATE quizzes SET visibility = 'public' WHERE id = ?`, id).Error)
			return e.x.Delete(e.ctx, e.mod, id, "Ad quiz_deleted", Removal{Reason: "spam"})
		}},
	} {
		rename("Ad " + step.action)
		require.NoError(t, step.do(), step.action)
	}
	assert.Equal(t, 5, e.countRows(`SELECT count(*) FROM platform_events WHERE account_id = ? AND detail->>'quiz_id' = ?
AND detail->'quiz_title' = jsonb_build_object('tr', 'Ad ' || action)`, e.owner, id.String()))
}

// Sahibi quiz'i özele alıp adını değiştirdiyse kayda yeni ad değil, son bildirimdeki ad geçer.
func TestQuizEventsHidePrivateTitle(t *testing.T) {
	e := newExploreEnv(t)
	id := e.shared()
	require.NoError(t, e.report(e.account("Bildiren"), id))
	require.NoError(t, testStore.DB().Exec(`UPDATE quizzes SET visibility = 'private', title = '{"tr":"Gizli"}' WHERE id = ?`, id).Error)
	_, err := e.x.SuspendSharing(e.ctx, e.mod, id, SuspensionInput{Days: 7})
	require.NoError(t, err)
	require.NoError(t, e.x.DismissReports(e.ctx, e.mod, id))
	require.NoError(t, e.x.Remove(e.ctx, e.mod, id, Removal{Reason: "spam"}))
	assert.Equal(t, 3, e.countRows(`SELECT count(*) FROM platform_events WHERE account_id = ? AND detail->>'quiz_id' = ?
AND detail->'quiz_title' = '{"tr":"Q","en":"Q"}'::jsonb`, e.owner, id.String()))
}
