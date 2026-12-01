package services

import (
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Durum DTO'larının yardımcı okumaları (directory.go): rehber, tema sesleri, medya URL'leri,
// oturum seçimi ve player'ın cevap verebilirlik kararı.

func (e *env) media(kind, key string) uuid.UUID {
	e.t.Helper()
	m := models.MediaAsset{Kind: kind, Mime: "image/png", StorageKey: key, SizeBytes: 1, SHA256: randHex(64), OriginalName: "x"}
	e.create(&m)
	return m.ID
}

func TestDirectoryThemeAndMedia(t *testing.T) {
	e := newEnv(t, envOpts{})
	logo := e.media("image", "ab"+randHex(30))
	snd := e.media("audio", "cd"+randHex(30))
	teamLogo := e.media("image", "ef"+randHex(30))
	short := e.media("image", "z") // 2 karakterden kısa anahtar URL üretmez
	// storage_key benzersizdir; tekrar koşularında (-count) çakışmasın diye satır silinir.
	t.Cleanup(func() { require.NoError(t, e.db.Delete(&models.MediaAsset{}, "id = ?", short).Error) })
	theme := models.Theme{Name: "t-" + randHex(8), Colors: models.JSON(`{"bg":"#000"}`), FontFamily: "system"}
	e.create(&theme)
	e.create(&models.ThemeAsset{ThemeID: theme.ID, Kind: "logo", MediaAssetID: logo})
	e.create(&models.ThemeAsset{ThemeID: theme.ID, Kind: "sound_question", MediaAssetID: snd})
	require.NoError(t, e.db.Model(&models.Competition{}).Where("id = ?", e.comp.ID).Update("theme_id", theme.ID).Error)
	require.NoError(t, e.db.Model(&models.Team{}).Where("id = ?", e.teams[1].ID).Update("logo_asset_id", teamLogo).Error)
	e.create(&models.PlayerDevice{TeamID: e.teams[0].ID, CompetitionID: e.comp.ID, TokenHash: randHex(64), LastSeenAt: t0})

	// Oturum yokken (stageID nil) grup listesi boş.
	d, err := e.g.Directory(e.ctx, e.comp.ID, uuid.Nil)
	require.NoError(t, err)
	assert.Empty(t, d.Teams)
	assert.Equal(t, []string{"tr", "en"}, d.ContentLocales)
	require.NotNil(t, d.Theme)
	assert.Equal(t, logo, d.Theme.Assets["logo"])

	d, err = e.g.Directory(e.ctx, e.comp.ID, e.stages[0].ID)
	require.NoError(t, err)
	require.Len(t, d.Teams, 3)
	assert.Equal(t, 1, d.Teams[0].Number)
	assert.Equal(t, 1, d.Teams[0].ConnectedDevices)
	assert.Equal(t, models.StageTeamActive, d.Teams[0].Status)
	// play/host ses yuvası almaz; display alır.
	assert.ElementsMatch(t, []uuid.UUID{teamLogo, logo}, d.MediaIDs(false))
	assert.ElementsMatch(t, []uuid.UUID{teamLogo, logo, snd}, d.MediaIDs(true))

	urls, err := e.g.MediaURLs(e.ctx, []uuid.UUID{logo, logo, snd, short, uuid.New()})
	require.NoError(t, err)
	assert.Len(t, urls, 2, "tekrar yok sayılır, kısa anahtar ve bilinmeyen kimlik atlanır")
	assert.Regexp(t, `^/uploads/ab/ab[0-9a-f]{30}$`, urls[logo])
	empty, err := e.g.MediaURLs(e.ctx, nil)
	require.NoError(t, err)
	assert.Empty(t, empty)

	_, err = e.g.Directory(e.ctx, uuid.New(), uuid.Nil)
	assert.ErrorIs(t, err, ErrNotFound)
	// Temasız yarışma: rehber temasız döner (FK, silinen temada theme_id'yi NULL yapar).
	require.NoError(t, e.db.Model(&models.Competition{}).Where("id = ?", e.comp.ID).Update("theme_id", nil).Error)
	d, err = e.g.Directory(e.ctx, e.comp.ID, uuid.Nil)
	require.NoError(t, err)
	assert.Nil(t, d.Theme)

	ti, err := e.g.TeamInfo(e.ctx, e.teams[1].ID)
	require.NoError(t, err)
	assert.Equal(t, teamLogo, *ti.LogoAssetID)
	assert.Zero(t, ti.Number)
	_, err = e.g.TeamInfo(e.ctx, uuid.New())
	assert.ErrorIs(t, err, ErrNotFound)
	n, err := e.g.QuestionCount(e.ctx, e.stages[0].ID)
	require.NoError(t, err)
	assert.EqualValues(t, 3, n)
}

func TestViewMediaIDs(t *testing.T) {
	img, aud, oa := uuid.New(), uuid.New(), uuid.New()
	assert.Empty(t, (&PublicView{}).MediaIDs())
	v := &PublicView{Question: &PublicQuestion{ImageAssetID: &img, AudioAssetID: &aud,
		Options: []PublicOption{{AudioAssetID: &oa}, {}}}}
	assert.Equal(t, []uuid.UUID{img, aud, oa}, v.MediaIDs())
	assert.Nil(t, (&HostView{}).MediaIDs())
	assert.Equal(t, []uuid.UUID{img}, (&HostView{Question: &HostQuestion{ImageAssetID: &img}}).MediaIDs())
}

func TestSessionLookupsAndPlayerContext(t *testing.T) {
	e := newEnv(t, envOpts{mode: models.ModePlayers})
	s, err := e.g.OpenSession(e.ctx, e.comp.ID)
	require.NoError(t, err)
	assert.Nil(t, s)
	s, err = e.g.LatestSession(e.ctx, e.comp.ID)
	require.NoError(t, err)
	assert.Nil(t, s)
	_, err = e.g.SessionCompetitionID(e.ctx, uuid.New())
	assert.ErrorIs(t, err, ErrNotFound)

	e.open(0)
	cid, err := e.g.SessionCompetitionID(e.ctx, e.sid)
	require.NoError(t, err)
	assert.Equal(t, e.comp.ID, cid)
	s, err = e.g.OpenSession(e.ctx, e.comp.ID)
	require.NoError(t, err)
	assert.Equal(t, e.sid, s.ID)
	s, err = e.g.LatestSession(e.ctx, e.comp.ID)
	require.NoError(t, err)
	assert.Equal(t, e.sid, s.ID)

	can := func(team int) bool {
		t.Helper()
		pc, err := e.g.PlayerContext(e.ctx, e.sid, e.teams[team].ID)
		require.NoError(t, err)
		return pc.CanAnswer
	}
	assert.False(t, can(0), "lobby")
	e.must(ActionShowQuestion)
	assert.False(t, can(0), "question_shown")
	e.must(ActionStartTimer)
	assert.True(t, can(0))
	_, err = e.answer(0, 1)
	require.NoError(t, err)
	assert.False(t, can(0), "grubun geçerli cevabı var")
	assert.True(t, can(1))
	pc, err := e.g.PlayerContext(e.ctx, e.sid, uuid.New())
	require.NoError(t, err)
	assert.False(t, pc.CanAnswer, "etapta olmayan grup")
	require.NoError(t, e.db.Model(&models.StageTeam{}).Where("team_id = ?", e.teams[2].ID).Update("status", models.StageTeamWithdrawn).Error)
	assert.False(t, can(2), "çekilmiş grup")
	// Host modu soruda player cevap veremez.
	require.NoError(t, e.db.Model(&models.SessionQuestion{}).Where("id = ?", e.currentSQ().ID).Update("answer_mode", models.ModeHost).Error)
	assert.False(t, can(1))
	_, err = e.g.PlayerContext(e.ctx, uuid.New(), e.teams[0].ID)
	assert.ErrorIs(t, err, ErrNotFound)

	// Puan olayları listesi (host görünümü).
	evs, err := e.g.ListScoreEvents(e.ctx, e.sid)
	require.NoError(t, err)
	assert.Empty(t, evs)
}

func TestClockAndNotifierHelpers(t *testing.T) {
	fc := NewFakeClock(t0)
	fired := 0
	fc.AfterFunc(time.Second, func() { fired++ })
	stopped := fc.AfterFunc(time.Second, func() { fired += 10 })
	assert.Equal(t, 2, fc.PendingTimers())
	assert.True(t, stopped.Stop())
	assert.False(t, stopped.Stop(), "ikinci Stop false")
	assert.Equal(t, 1, fc.PendingTimers())
	fc.Advance(time.Second)
	assert.Equal(t, 1, fired)
	assert.Equal(t, 0, fc.PendingTimers())

	rc := RealClock{}
	done := make(chan struct{})
	tm := rc.AfterFunc(time.Millisecond, func() { close(done) })
	<-done
	assert.False(t, tm.Stop())

	nopNotifier{}.SessionChanged(uuid.New(), 1)
	g := NewGame(GameOptions{Store: testStore, Clock: fc})
	defer g.Close()
	assert.True(t, g.Now().Equal(fc.Now()))
	assert.NotEmpty(t, Actions())
}
