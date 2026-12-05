package services

import (
	"strings"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCleanText(t *testing.T) {
	tests := []struct {
		name, in, want string
		multiline, ok  bool
	}{
		{"kırpar", "  merhaba \n", "merhaba", false, true},
		{"tek satırda sonu yasak", "a\nb", "", false, false},
		{"çok satırda korunur", "a\r\nb\rc\td", "a\nb\nc\td", true, true},
		{"kontrol karakteri", "a\x00b", "", true, false},
		{"geçersiz utf8", "a\xffb", "", true, false},
		{"unicode", "Çağrı ğüşiöç", "Çağrı ğüşiöç", false, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, ok := cleanText(tt.in, tt.multiline)
			assert.Equal(t, tt.ok, ok)
			assert.Equal(t, tt.want, got)
		})
	}
}

func TestNormalizeText(t *testing.T) {
	allowed := []string{"tr", "en"}
	tests := []struct {
		name string
		in   models.LocalizedText
		rule textRule
		want models.LocalizedText
		err  error
	}{
		{"geçerli", models.LocalizedText{"tr": " Merhaba ", "en": ""}, ruleTitle, models.LocalizedText{"tr": "Merhaba"}, nil},
		{"zorunlu boş", models.LocalizedText{}, ruleTitle, nil, ErrMissingDefaultLocale},
		{"zorunlu yalnız boşluk", models.LocalizedText{"tr": "  "}, ruleTitle, nil, ErrMissingDefaultLocale},
		{"opsiyonel boş", models.LocalizedText{"tr": " "}, rulePassage, nil, nil},
		{"opsiyonel nil", nil, rulePassage, nil, nil},
		{"varsayılan yok", models.LocalizedText{"en": "x"}, ruleTitle, nil, ErrMissingDefaultLocale},
		{"opsiyonel dolu ama varsayılan yok", models.LocalizedText{"en": "x"}, rulePassage, nil, ErrMissingDefaultLocale},
		{"bilinmeyen dil", models.LocalizedText{"tr": "x", "fr": "y"}, ruleTitle, nil, ErrUnsupportedLocale},
		{"boş değerli bilinmeyen dil de reddedilir", models.LocalizedText{"tr": "x", "fr": ""}, ruleTitle, nil, ErrUnsupportedLocale},
		{"sınır 80", models.LocalizedText{"tr": strings.Repeat("ğ", 80)}, ruleTitle, models.LocalizedText{"tr": strings.Repeat("ğ", 80)}, nil},
		{"sınır aşımı", models.LocalizedText{"tr": strings.Repeat("ğ", 81)}, ruleTitle, nil, ErrValidation},
		{"pasaj satır sonu korunur", models.LocalizedText{"tr": "a\n\nb"}, rulePassage, models.LocalizedText{"tr": "a\n\nb"}, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := normalizeText(tt.in, tt.rule, allowed, "tr")
			if tt.err != nil {
				assert.ErrorIs(t, err, tt.err)
				return
			}
			require.NoError(t, err)
			assert.Equal(t, tt.want, got)
		})
	}
	// İzinli içerik dili dışındaki (ama desteklenen) dil reddedilir.
	_, err := normalizeText(models.LocalizedText{"tr": "a", "en": "b"}, ruleTitle, []string{"tr"}, "tr")
	assert.ErrorIs(t, err, ErrUnsupportedLocale)
}

func TestValidateLocales(t *testing.T) {
	_, err := validateLocales([]string{"tr", "en"}, "en")
	assert.NoError(t, err)
	_, err = validateLocales([]string{"tr"}, "en")
	assert.ErrorIs(t, err, ErrValidation)
	_, err = validateLocales([]string{"tr", "xx"}, "tr")
	assert.ErrorIs(t, err, ErrUnsupportedLocale)
	_, err = validateLocales([]string{"tr"}, "xx")
	assert.ErrorIs(t, err, ErrUnsupportedLocale)
	_, err = validateLocales([]string{"tr", "en", "tr"}, "tr")
	assert.ErrorIs(t, err, ErrValidation)
	_, err = validateLocales(nil, "tr")
	assert.ErrorIs(t, err, ErrValidation)
}

func TestSuggestIdentity(t *testing.T) {
	c, s, f := suggestIdentity[models.GameTeam](nil)
	assert.Equal(t, []string{"team-1", "circle", "solid"}, []string{c, s, f})
	existing := []models.GameTeam{{Color: "team-1", Shape: "circle", Fill: "solid"}, {Color: "team-2", Shape: "square", Fill: "solid"}}
	c, s, f = suggestIdentity(existing)
	assert.Equal(t, []string{"team-3", "triangle", "solid"}, []string{c, s, f})
	// 11. grup: halka dolgu başlar.
	var many []models.GameTeam
	for i := 0; i < 10; i++ {
		cc, ss, ff := suggestIdentity(many)
		many = append(many, models.GameTeam{Color: cc, Shape: ss, Fill: ff})
	}
	c, s, f = suggestIdentity(many)
	assert.Equal(t, []string{"team-11", "circle", "ring"}, []string{c, s, f})
	// Kullanılan renkler boşluk bırakırsa ilk boş kimlik seçilir.
	gap := []models.GameTeam{{Color: "team-1", Shape: "circle", Fill: "solid"}, {Color: "team-3", Shape: "triangle", Fill: "solid"}}
	c, _, _ = suggestIdentity(gap)
	assert.Equal(t, "team-2", c)
}

func TestValidTeamColor(t *testing.T) {
	for _, ok := range []string{"team-1", "team-9", "team-10", "team-20"} {
		assert.True(t, validTeamColor(ok), ok)
	}
	for _, bad := range []string{"", "team-0", "team-21", "team-01", "team-1x", "Team-1", "team--1", "red"} {
		assert.False(t, validTeamColor(bad), bad)
	}
}

func TestCursorRoundTrip(t *testing.T) {
	at := time.Date(2026, 12, 1, 10, 0, 0, 123456000, time.UTC)
	id := uuid.New()
	gotAt, gotID, err := decodeCursor(encodeCursor(at, id))
	require.NoError(t, err)
	assert.True(t, gotAt.Equal(at))
	assert.Equal(t, id, *gotID)
	a, b, err := decodeCursor("")
	assert.NoError(t, err)
	assert.Nil(t, a)
	assert.Nil(t, b)
	for _, bad := range []string{"!!", "YWJj", encodeCursor(at, id) + "x"} {
		_, _, err := decodeCursor(bad)
		assert.ErrorIs(t, err, ErrValidation, bad)
	}
}

func TestSameSetAndDuplicate(t *testing.T) {
	assert.True(t, sameSet([]int{1, 2, 3}, []int{3, 1, 2}))
	assert.False(t, sameSet([]int{1, 2, 2}, []int{1, 1, 2}))
	assert.False(t, sameSet([]int{1}, []int{1, 2}))
	assert.True(t, hasDuplicate([]int{1, 2, 1}))
	assert.False(t, hasDuplicate([]int{1, 2}))
}
