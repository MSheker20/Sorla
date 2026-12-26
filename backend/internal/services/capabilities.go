package services

import (
	"slices"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
)

// Bu dosya hesabın yapabileceklerini hesaplar: paket, üstüne kalıcı istisna, onun üstüne süresi dolmamış süreli
// istisna. Paket sayıları yalnız buradadır. Depolama paketten bağımsızdır: varsayılanı site ayarıdır (defaultQuota).

const (
	defaultMediaQuota      = 500 << 20 // MEDIA_QUOTA_MB varsayılanı
	maxOverrideDays        = 365
	maxOverrideReasonRunes = 200
)

// Capabilities hesabın etkin yetkileridir. MediaQuota bayttır; OpenGames nil ise sınırsızdır.
type Capabilities struct {
	Explore, Share bool
	MediaQuota     int64
	OpenGames      *int
	TeamsPerGame   int
}

// planCapabilities paketin yetkileridir; mediaQuota her pakette aynı kalır.
func planCapabilities(plan string, mediaQuota int64) Capabilities {
	c := Capabilities{Explore: true, Share: true, MediaQuota: mediaQuota, TeamsPerGame: maxOpenTeams}
	if plan == models.PlanLimited {
		one := 1
		c.Share, c.OpenGames, c.TeamsPerGame = false, &one, 20
	}
	return c
}

// overrideRange yetkinin istisna değer aralığıdır.
var overrideRange = map[string][2]int{
	models.CapExplore:      {0, 1},
	models.CapShare:        {0, 1},
	models.CapMediaQuotaMB: {0, 1_000_000},
	models.CapOpenGames:    {0, 1000},
	models.CapTeamsPerGame: {2, maxOpenTeams},
}

func validOverride(capability string, value *int) bool {
	r, ok := overrideRange[capability]
	if value == nil {
		return capability == models.CapOpenGames
	}
	return ok && *value >= r[0] && *value <= r[1]
}

func overrideActive(o models.AccountOverride, now time.Time) bool {
	return o.ExpiresAt == nil || now.Before(*o.ExpiresAt)
}

func activeOverrides(all []models.AccountOverride, now time.Time) []models.AccountOverride {
	return slices.DeleteFunc(all, func(o models.AccountOverride) bool { return !overrideActive(o, now) })
}

// effectiveCapabilities etkin yetkilerin tek hesabıdır: süreli istisna > kalıcı istisna > paket
// (depolamada mediaQuota).
func effectiveCapabilities(plan string, overrides []models.AccountOverride, now time.Time, mediaQuota int64) Capabilities {
	c := planCapabilities(plan, mediaQuota)
	for _, temporary := range []bool{false, true} { // sonra yazılan kazanır
		for _, o := range overrides {
			if (o.ExpiresAt != nil) != temporary || !overrideActive(o, now) || !validOverride(o.Capability, o.Value) {
				continue
			}
			switch o.Capability {
			case models.CapExplore:
				c.Explore = *o.Value == 1
			case models.CapShare:
				c.Share = *o.Value == 1
			case models.CapMediaQuotaMB:
				c.MediaQuota = int64(*o.Value) << 20
			case models.CapOpenGames:
				c.OpenGames = o.Value
			case models.CapTeamsPerGame:
				c.TeamsPerGame = *o.Value
			}
		}
	}
	return c
}

func loadCapabilities(r *repository.Repo, u *models.User, now time.Time, mediaQuota int64) (Capabilities, error) {
	overrides, err := r.ListAccountOverrides(u.ID)
	if err != nil {
		return Capabilities{}, err
	}
	return effectiveCapabilities(u.Plan, overrides, now, mediaQuota), nil
}

// defaultQuota sitenin depolama varsayılanıdır (bayt); hiç ayarlanmamışsa fallback (MEDIA_QUOTA_MB). Her çağrıda
// okunur: değişiklik yeniden başlatmadan geçerlidir.
func defaultQuota(r *repository.Repo, fallback int64) (int64, error) {
	mb, err := r.DefaultMediaQuotaMB()
	if err != nil || mb == nil {
		return fallback, err
	}
	return int64(*mb) << 20, nil
}
