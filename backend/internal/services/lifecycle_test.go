package services

import (
	"strings"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/assert"
)

// effectiveMode PC §4.6: soru ?? etap ?? yarışma; oyuncu girişi kapalıysa host.
func TestEffectiveModeResolution(t *testing.T) {
	pick := func(in string) *string {
		if in == "" {
			return nil
		}
		return &in
	}
	for _, c := range []string{models.ModePlayers, models.ModeHost, models.ModeBoth} {
		for _, s := range []string{"", models.ModePlayers, models.ModeHost, models.ModeBoth} {
			for _, q := range []string{"", models.ModePlayers, models.ModeHost, models.ModeBoth} {
				for _, enabled := range []bool{true, false} {
					want := c
					if s != "" {
						want = s
					}
					if q != "" {
						want = q
					}
					if !enabled {
						want = models.ModeHost
					}
					got := effectiveMode(&models.Question{AnswerMode: pick(q)}, &models.Stage{AnswerMode: pick(s)},
						&models.Competition{AnswerMode: c}, enabled)
					assert.Equal(t, want, got, "comp=%s stage=%q question=%q enabled=%v", c, s, q, enabled)
				}
			}
		}
	}
}

func TestRehearsalTitle(t *testing.T) {
	tr := rehearsalTitle(models.LocalizedText{"tr": "Bilgi", "en": "Quiz"}, []string{"tr", "en"})
	assert.Equal(t, models.LocalizedText{"tr": "Bilgi (prova)", "en": "Quiz (rehearsal)"}, tr)

	// Yalnızca içerik dilleri ve dolu metinler ele alınır.
	assert.Equal(t, models.LocalizedText{"tr": "Bilgi (prova)"}, rehearsalTitle(models.LocalizedText{"tr": "Bilgi", "en": "Quiz"}, []string{"tr"}))
	assert.Equal(t, models.LocalizedText{"tr": "A (prova)"}, rehearsalTitle(models.LocalizedText{"tr": "A", "en": "  "}, []string{"tr", "en"}))

	// 80 rune sınırı: baştaki metin kırpılır, ek korunur (çok baytlı karakterler).
	long := strings.Repeat("ş", 80)
	got := rehearsalTitle(models.LocalizedText{"tr": long, "en": strings.Repeat("e", 80)}, []string{"tr", "en"})
	assert.Equal(t, 80, len([]rune(got["tr"])))
	assert.True(t, strings.HasSuffix(got["tr"], " (prova)"))
	assert.Equal(t, 80, len([]rune(got["en"])))
	assert.True(t, strings.HasSuffix(got["en"], " (rehearsal)"))
	// Kırpılan metnin sonundaki boşluk ekle birleşip çift boşluk üretmez.
	got = rehearsalTitle(models.LocalizedText{"tr": strings.Repeat("a", 71) + " " + "bcdefgh"}, []string{"tr"})
	assert.NotContains(t, got["tr"], "  ")
	assert.LessOrEqual(t, len([]rune(got["tr"])), 80)
}
