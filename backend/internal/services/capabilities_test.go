package services

import (
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/assert"
)

func TestEffectiveCapabilities(t *testing.T) {
	const mb = int64(1) << 20
	n := func(v int) *int { return &v }
	at := func(d time.Duration) *time.Time { x := t0.Add(d); return &x }
	standard := Capabilities{Explore: true, Share: true, MediaQuota: 700 * mb, TeamsPerGame: 100}

	// Var olan hesaplar standard'dır: açık oyun sınırsızdır, grup sınırı eskisi gibi 100'dür.
	assert.Equal(t, standard, effectiveCapabilities(models.PlanStandard, nil, t0, 700*mb))
	assert.Equal(t, Capabilities{Explore: true, MediaQuota: 700 * mb, OpenGames: n(1), TeamsPerGame: 20},
		effectiveCapabilities(models.PlanLimited, nil, t0, 700*mb))
	for _, plan := range models.Plans {
		assert.Equal(t, 700*mb, effectiveCapabilities(plan, nil, t0, 700*mb).MediaQuota, "depolama paketten bağımsızdır")
	}
	for _, plan := range []string{models.PlanTrusted, models.PlanInstitution} {
		assert.Equal(t, standard, effectiveCapabilities(plan, nil, t0, 700*mb), plan)
	}

	// Süreli > kalıcı > paket; satırların sırası önemsizdir.
	temp := models.AccountOverride{Capability: models.CapTeamsPerGame, Value: n(10), ExpiresAt: at(time.Hour)}
	perm := models.AccountOverride{Capability: models.CapTeamsPerGame, Value: n(50)}
	for _, both := range [][]models.AccountOverride{{temp, perm}, {perm, temp}} {
		assert.Equal(t, 10, effectiveCapabilities(models.PlanLimited, both, t0, mb).TeamsPerGame)
		assert.Equal(t, 10, effectiveCapabilities(models.PlanLimited, both, t0.Add(time.Hour-1), mb).TeamsPerGame)
		assert.Equal(t, 50, effectiveCapabilities(models.PlanLimited, both, t0.Add(time.Hour), mb).TeamsPerGame, "dolunca kalıcıya döner")
	}
	only := []models.AccountOverride{temp}
	assert.Equal(t, 20, effectiveCapabilities(models.PlanLimited, only, t0.Add(time.Hour), mb).TeamsPerGame, "kalıcı yoksa pakete döner")

	all := effectiveCapabilities(models.PlanLimited, []models.AccountOverride{
		{Capability: models.CapExplore, Value: n(0)}, {Capability: models.CapShare, Value: n(1)},
		{Capability: models.CapMediaQuotaMB, Value: n(0)}, {Capability: models.CapOpenGames},
	}, t0, mb)
	assert.Equal(t, Capabilities{Share: true, TeamsPerGame: 20}, all, "NULL open_games sınırsızdır")
}
