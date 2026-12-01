package services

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

// Kimlik katmanı servis testleri (PC §3.15–§3.17, §9.3, §9.4): host PIN girişi ve oturumları,
// katılım ve cihazlar, kod döndürme, display anahtarları. Saat sahte; bcrypt maliyeti üretim
// sabitidir (pinBcryptCost), bu yüzden PIN yazımı sayısı düşük tutulur.

type accessEnv struct {
	*env
	clock *FakeClock
	a     *Access
	ctx   context.Context
}

func newAccessEnv(t *testing.T) *accessEnv {
	t.Helper()
	e := newEnv(t, envOpts{})
	clk := NewFakeClock(t0)
	return &accessEnv{env: e, clock: clk, a: NewAccess(testStore, clk), ctx: context.Background()}
}

func (ae *accessEnv) setCompetition(fields map[string]any) {
	ae.t.Helper()
	require.NoError(ae.t, ae.db.Model(&models.Competition{}).Where("id = ?", ae.comp.ID).Updates(fields).Error)
}

func TestAccessErrorTypes(t *testing.T) {
	assert.Equal(t, "not_found", ErrNotFound.Error())
	pl := &PINLockedError{RetryAfter: time.Minute}
	assert.Equal(t, "pin_locked", pl.Error())
	assert.ErrorIs(t, pl, ErrPINLocked)
	assert.Equal(t, "pin_locked", Code(pl))
	aa := &AlreadyAnsweredError{OptionID: uuid.New()}
	assert.Equal(t, "already_answered", aa.Error())
	assert.Equal(t, "already_answered", Code(aa))
	assert.Equal(t, "", Code(errors.New("x")))
	assert.Nil(t, optional(""))
	assert.Equal(t, "a", *optional("a"))
	assert.Equal(t, "abç", truncateRunes("  abçdef ", 3))
	// Gerçek saat UTC üretir; NewAccess nil saatle gerçek saate düşer.
	assert.Equal(t, time.UTC, RealClock{}.Now().Location())
	assert.NotNil(t, NewAccess(testStore, nil).clock)
}

func TestHostPINSetAndLoginPaths(t *testing.T) {
	ae := newAccessEnv(t)
	ctx := ae.ctx
	// Biçim ve zayıf PIN SetHostPIN'de reddedilir; bilinmeyen yarışma not_found.
	assert.ErrorIs(t, ae.a.SetHostPIN(ctx, ae.comp.ID, "12"), ErrValidation)
	assert.ErrorIs(t, ae.a.SetHostPIN(ctx, ae.comp.ID, "111111"), ErrWeakPIN)
	assert.ErrorIs(t, ae.a.SetHostPIN(ctx, uuid.New(), "483915"), ErrNotFound)

	// PIN belirlenmemiş yarışma, kısa PIN, bilinmeyen yarışma.
	_, err := ae.a.HostLogin(ctx, HostLoginRequest{CompetitionID: ae.comp.ID, PIN: "483915"})
	assert.ErrorIs(t, err, ErrHostPINNotSet)
	_, err = ae.a.HostLogin(ctx, HostLoginRequest{CompetitionID: ae.comp.ID, PIN: "123"})
	assert.ErrorIs(t, err, ErrInvalidPIN)
	_, err = ae.a.HostLogin(ctx, HostLoginRequest{CompetitionID: uuid.New(), PIN: "483915"})
	assert.ErrorIs(t, err, ErrInvalidPIN, "yarışmanın varlığı sızdırılmaz")

	require.NoError(t, ae.a.SetHostPIN(ctx, ae.comp.ID, "483915"))
	// Yanlış deneme sayacı başarılı girişle sıfırlanır.
	_, err = ae.a.HostLogin(ctx, HostLoginRequest{CompetitionID: ae.comp.ID, PIN: "111222"})
	assert.ErrorIs(t, err, ErrInvalidPIN)
	long := strings.Repeat("ş", 80)
	res, err := ae.a.HostLogin(ctx, HostLoginRequest{CompetitionID: ae.comp.ID, PIN: "483915", Label: long, IP: "10.0.0.1", UserAgent: long})
	require.NoError(t, err)
	assert.True(t, strings.HasPrefix(res.Token, PrefixHost))
	assert.Equal(t, t0.Add(hostSessionTTL), res.ExpiresAt)
	var hs models.HostSession
	require.NoError(t, ae.db.First(&hs, "id = ?", res.SessionID).Error)
	assert.Equal(t, maxLabelRunes, len([]rune(*hs.Label)))
	assert.Equal(t, hashToken(res.Token), hs.TokenHash, "ham belirteç değil özeti saklanır")
	assert.NotContains(t, hs.TokenHash, res.Token)
	var c models.Competition
	require.NoError(t, ae.db.First(&c, "id = ?", ae.comp.ID).Error)
	assert.Equal(t, 0, c.HostPINFailedCount)
	assert.NotContains(t, *c.HostPINHash, "483915", "PIN bcrypt özetiyle saklanır")

	// En fazla 3 etkin oturum: 4. giriş en eski last_seen'li oturumu iptal eder.
	var tokens []string
	tokens = append(tokens, res.Token)
	for i := 0; i < 3; i++ {
		ae.clock.Advance(time.Second)
		r, err := ae.a.HostLogin(ctx, HostLoginRequest{CompetitionID: ae.comp.ID, PIN: "483915"})
		require.NoError(t, err)
		tokens = append(tokens, r.Token)
	}
	_, err = ae.a.AuthenticateHost(ctx, tokens[0])
	assert.ErrorIs(t, err, ErrUnauthorized, "en eski oturum iptal edilmeli")
	for _, tok := range tokens[1:] {
		_, err := ae.a.AuthenticateHost(ctx, tok)
		assert.NoError(t, err)
	}

	// Yeni PIN tüm host oturumlarını kapatır.
	require.NoError(t, ae.a.SetHostPIN(ctx, ae.comp.ID, "592817"))
	for _, tok := range tokens {
		_, err := ae.a.AuthenticateHost(ctx, tok)
		assert.ErrorIs(t, err, ErrUnauthorized)
	}
}

func TestAuthenticateHostSlidingAndRevoke(t *testing.T) {
	ae := newAccessEnv(t)
	ctx := ae.ctx
	require.NoError(t, ae.a.SetHostPIN(ctx, ae.comp.ID, "483915"))
	res, err := ae.a.HostLogin(ctx, HostLoginRequest{CompetitionID: ae.comp.ID, PIN: "483915"})
	require.NoError(t, err)

	for _, bad := range []string{"", "spk_x", "shk_bilinmeyen"} {
		_, err := ae.a.AuthenticateHost(ctx, bad)
		assert.ErrorIs(t, err, ErrUnauthorized, bad)
	}
	// Kaydırma: kalan süre 1 saatin altına inince 12 saat uzar; mutlak sınır oluşturma + 48 saat.
	read := func() models.HostSession {
		var h models.HostSession
		require.NoError(t, ae.db.First(&h, "id = ?", res.SessionID).Error)
		return h
	}
	// last_seen 1 dk'dan yeniyse dokunulmaz.
	_, err = ae.a.AuthenticateHost(ctx, res.Token)
	require.NoError(t, err)
	assert.True(t, read().LastSeenAt.Equal(t0))
	ae.clock.Advance(2 * time.Minute)
	_, err = ae.a.AuthenticateHost(ctx, res.Token)
	require.NoError(t, err)
	h := read()
	assert.True(t, h.LastSeenAt.Equal(t0.Add(2*time.Minute)))
	assert.True(t, h.ExpiresAt.Equal(t0.Add(hostSessionTTL)), "1 saatten fazla kaldıysa kaymaz")

	// created_at'i geçmişe çek: kayma mutlak sınırda kesilir.
	require.NoError(t, ae.db.Model(&models.HostSession{}).Where("id = ?", res.SessionID).Update("created_at", t0.Add(-30*time.Hour)).Error)
	ae.clock.Advance(11*time.Hour + 30*time.Minute) // kalan ~28 dk
	_, err = ae.a.AuthenticateHost(ctx, res.Token)
	require.NoError(t, err)
	h = read()
	assert.True(t, h.ExpiresAt.Equal(t0.Add(18*time.Hour)), "mutlak sınır: oluşturma + 48 saat, got %v", h.ExpiresAt)

	// Normal kayma (sınır uzakta).
	require.NoError(t, ae.db.Model(&models.HostSession{}).Where("id = ?", res.SessionID).Update("created_at", ae.clock.Now()).Error)
	require.NoError(t, ae.db.Model(&models.HostSession{}).Where("id = ?", res.SessionID).Update("expires_at", ae.clock.Now().Add(30*time.Minute)).Error)
	ae.clock.Advance(2 * time.Minute)
	_, err = ae.a.AuthenticateHost(ctx, res.Token)
	require.NoError(t, err)
	assert.True(t, read().ExpiresAt.Equal(ae.clock.Now().Add(hostSessionTTL)))

	// Çıkış oturumu kapatır.
	require.NoError(t, ae.a.RevokeHostSession(ctx, res.SessionID))
	_, err = ae.a.AuthenticateHost(ctx, res.Token)
	assert.ErrorIs(t, err, ErrUnauthorized)
}

// code gruba geçerli (Crockford) bir kod yazar ve döner; newEnv'in kodları küçük harf hex'tir.
func (ae *accessEnv) code(team int) string {
	ae.t.Helper()
	code, err := GenerateJoinCode()
	require.NoError(ae.t, err)
	require.NoError(ae.t, ae.db.Model(&models.Team{}).Where("id = ?", ae.teams[team].ID).Update("join_code", code).Error)
	return code
}

func TestJoinDevicesAndPlayerAuth(t *testing.T) {
	ae := newAccessEnv(t)
	ctx := ae.ctx
	code := ae.code(0)

	for _, bad := range []string{"", "x", "!!!!!!!!", "ZZZZZZZZ"} {
		_, err := ae.a.Join(ctx, bad, "")
		assert.ErrorIs(t, err, ErrInvalidCode, bad)
	}
	// Normalleştirme: küçük harf, tire, boşluk; etiket 40 karaktere kırpılır.
	res, err := ae.a.Join(ctx, " "+strings.ToLower(code[:4])+"-"+strings.ToLower(code[4:])+" ", strings.Repeat("e", 100))
	require.NoError(t, err)
	assert.Equal(t, ae.teams[0].ID, res.Team.ID)
	assert.Equal(t, ae.comp.ID, res.CompetitionID)
	assert.Equal(t, "tr", res.DefaultLocale)
	var d models.PlayerDevice
	require.NoError(t, ae.db.First(&d, "id = ?", res.DeviceID).Error)
	assert.Len(t, *d.Label, 40)

	p, err := ae.a.AuthenticatePlayer(ctx, res.Token)
	require.NoError(t, err)
	assert.Equal(t, ae.teams[0].ID, p.TeamID)
	assert.Equal(t, res.DeviceID, p.DeviceID)
	for _, bad := range []string{"", "shk_x", "spk_bilinmeyen"} {
		_, err := ae.a.AuthenticatePlayer(ctx, bad)
		assert.ErrorIs(t, err, ErrUnauthorized, bad)
	}
	// last_seen dakikada bir güncellenir.
	ae.clock.Advance(2 * time.Minute)
	_, err = ae.a.AuthenticatePlayer(ctx, res.Token)
	require.NoError(t, err)
	require.NoError(t, ae.db.First(&d, "id = ?", res.DeviceID).Error)
	assert.True(t, d.LastSeenAt.Equal(ae.clock.Now()))

	// Cihaz sınırı 5.
	for i := 0; i < 4; i++ {
		_, err := ae.a.Join(ctx, code, "")
		require.NoError(t, err)
	}
	_, err = ae.a.Join(ctx, code, "")
	assert.ErrorIs(t, err, ErrTeamDeviceLimit)

	// Cihaz listesi ve iptal (kapsam kontrolü dahil).
	list, err := ae.a.ListDevices(ctx, ae.comp.ID, ae.teams[0].ID)
	require.NoError(t, err)
	assert.Len(t, list, 5)
	_, err = ae.a.ListDevices(ctx, uuid.New(), ae.teams[0].ID)
	assert.ErrorIs(t, err, ErrNotFound, "başka yarışmanın grubu")
	_, err = ae.a.ListDevices(ctx, ae.comp.ID, uuid.New())
	assert.ErrorIs(t, err, ErrNotFound)
	assert.ErrorIs(t, ae.a.RevokeDevice(ctx, uuid.New(), ae.teams[0].ID, list[0].ID), ErrNotFound)
	assert.ErrorIs(t, ae.a.RevokeDevice(ctx, ae.comp.ID, ae.teams[0].ID, uuid.New()), ErrNotFound)
	assert.ErrorIs(t, ae.a.RevokeDevice(ctx, ae.comp.ID, ae.teams[1].ID, list[0].ID), ErrNotFound, "cihaz başka grubun")
	require.NoError(t, ae.a.RevokeDevice(ctx, ae.comp.ID, ae.teams[0].ID, list[0].ID))
	assert.ErrorIs(t, ae.a.RevokeDevice(ctx, ae.comp.ID, ae.teams[0].ID, list[0].ID), ErrNotFound, "ikinci iptal")
	// Yer açıldı.
	res2, err := ae.a.Join(ctx, code, "")
	require.NoError(t, err)
	// Kendi isteğiyle çıkış.
	p2, err := ae.a.AuthenticatePlayer(ctx, res2.Token)
	require.NoError(t, err)
	require.NoError(t, ae.a.RevokePlayerDevice(ctx, p2))
	_, err = ae.a.AuthenticatePlayer(ctx, res2.Token)
	assert.ErrorIs(t, err, ErrUnauthorized)

	// Kod döndürme: eski kod geçersiz, tüm cihazlar iptal, yeni kod çalışır; başka yarışma 404.
	_, err = ae.a.RotateCode(ctx, uuid.New(), ae.teams[0].ID)
	assert.ErrorIs(t, err, ErrNotFound)
	newCode, err := ae.a.RotateCode(ctx, ae.comp.ID, ae.teams[0].ID)
	require.NoError(t, err)
	assert.NotEqual(t, code, newCode)
	n, ok := NormalizeJoinCode(newCode)
	assert.True(t, ok)
	assert.Equal(t, newCode, n)
	_, err = ae.a.AuthenticatePlayer(ctx, res.Token)
	assert.ErrorIs(t, err, ErrUnauthorized)
	_, err = ae.a.Join(ctx, code, "")
	assert.ErrorIs(t, err, ErrInvalidCode)
	list, err = ae.a.ListDevices(ctx, ae.comp.ID, ae.teams[0].ID)
	require.NoError(t, err)
	assert.Empty(t, list)
	_, err = ae.a.Join(ctx, newCode, "")
	require.NoError(t, err)
}

func TestJoinCompetitionStatus(t *testing.T) {
	ae := newAccessEnv(t)
	ctx := ae.ctx
	code := ae.code(1)
	// Taslak yarışma: kod geçersiz sayılır.
	ae.setCompetition(map[string]any{"status": models.CompetitionDraft})
	_, err := ae.a.Join(ctx, code, "")
	assert.ErrorIs(t, err, ErrInvalidCode)
	// Bitmiş yarışma: 24 saat içinde katılım ve kimlik geçerli, sonra kapalı.
	ae.setCompetition(map[string]any{"status": models.CompetitionFinished, "updated_at": t0})
	res, err := ae.a.Join(ctx, code, "")
	require.NoError(t, err)
	ae.clock.Advance(23 * time.Hour)
	_, err = ae.a.AuthenticatePlayer(ctx, res.Token)
	assert.NoError(t, err)
	ae.clock.Advance(2 * time.Hour)
	_, err = ae.a.Join(ctx, code, "")
	assert.ErrorIs(t, err, ErrCompetitionClosed)
	_, err = ae.a.AuthenticatePlayer(ctx, res.Token)
	assert.ErrorIs(t, err, ErrUnauthorized)
	// updated_at açıkça verilir: yoksa GORM gerçek saati yazar ve test duvar saatine bağlı olur.
	ae.setCompetition(map[string]any{"status": models.CompetitionArchived, "updated_at": t0})
	_, err = ae.a.Join(ctx, code, "")
	assert.ErrorIs(t, err, ErrCompetitionClosed)
}

func TestDisplayKeys(t *testing.T) {
	ae := newAccessEnv(t)
	ctx := ae.ctx
	_, err := ae.a.CreateDisplayKey(ctx, uuid.New(), "x", models.ActorHost, nil)
	assert.ErrorIs(t, err, ErrNotFound)
	var keys []*DisplayKeyResult
	for i := 0; i < maxDisplayKeys; i++ {
		k, err := ae.a.CreateDisplayKey(ctx, ae.comp.ID, strings.Repeat("p", 100), models.ActorHost, &ae.host)
		require.NoError(t, err)
		assert.True(t, strings.HasPrefix(k.Key, PrefixDisplay))
		keys = append(keys, k)
	}
	_, err = ae.a.CreateDisplayKey(ctx, ae.comp.ID, "", models.ActorHost, nil)
	assert.ErrorIs(t, err, ErrDisplayKeyLimit)
	list, err := ae.a.ListDisplayKeys(ctx, ae.comp.ID)
	require.NoError(t, err)
	require.Len(t, list, maxDisplayKeys)
	assert.Len(t, []rune(*list[0].Label), maxLabelRunes)
	assert.Nil(t, list[0].LastSeenAt)

	for _, bad := range []string{"", "spk_x", "sdk_bilinmeyen"} {
		_, err := ae.a.AuthenticateDisplay(ctx, bad)
		assert.ErrorIs(t, err, ErrUnauthorized, bad)
	}
	p, err := ae.a.AuthenticateDisplay(ctx, keys[0].Key)
	require.NoError(t, err)
	assert.Equal(t, ae.comp.ID, p.CompetitionID)
	assert.Equal(t, keys[0].ID, p.KeyID)
	list, err = ae.a.ListDisplayKeys(ctx, ae.comp.ID)
	require.NoError(t, err)
	var touched *time.Time
	for _, k := range list {
		if k.ID == keys[0].ID {
			touched = k.LastSeenAt
		}
	}
	require.NotNil(t, touched, "ilk kullanım last_seen yazar")
	// Dakikadan kısa sürede tekrar: dokunulmaz; sonra güncellenir.
	_, err = ae.a.AuthenticateDisplay(ctx, keys[0].Key)
	require.NoError(t, err)
	ae.clock.Advance(2 * time.Minute)
	_, err = ae.a.AuthenticateDisplay(ctx, keys[0].Key)
	require.NoError(t, err)

	assert.ErrorIs(t, ae.a.RevokeDisplayKey(ctx, uuid.New(), keys[0].ID), ErrNotFound, "başka yarışma")
	require.NoError(t, ae.a.RevokeDisplayKey(ctx, ae.comp.ID, keys[0].ID))
	assert.ErrorIs(t, ae.a.RevokeDisplayKey(ctx, ae.comp.ID, keys[0].ID), ErrNotFound)
	_, err = ae.a.AuthenticateDisplay(ctx, keys[0].Key)
	assert.ErrorIs(t, err, ErrUnauthorized)
	_, err = ae.a.CreateDisplayKey(ctx, ae.comp.ID, "", models.ActorHost, nil)
	assert.NoError(t, err, "iptal yer açar")
}
