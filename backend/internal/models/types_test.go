package models

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func TestLocalizedTextResolve(t *testing.T) {
	cases := []struct {
		name      string
		text      LocalizedText
		req, def  string
		want, loc string
	}{
		{"istenen dil", LocalizedText{"tr": "Merhaba", "en": "Hello"}, "en", "tr", "Hello", "en"},
		{"varsayılana düş", LocalizedText{"tr": "Merhaba"}, "en", "tr", "Merhaba", "tr"},
		{"boş istenen = yok", LocalizedText{"tr": "Merhaba", "en": "  "}, "en", "tr", "Merhaba", "tr"},
		{"sabit sıra tr sonra en", LocalizedText{"en": "Hello"}, "tr", "tr", "Hello", "en"},
		{"varsayılan boşsa tr", LocalizedText{"tr": "Merhaba", "en": "Hello"}, "de", "de", "Merhaba", "tr"},
		{"hiç yok", LocalizedText{}, "tr", "tr", "", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, loc := c.text.Resolve(c.req, c.def)
			require.Equal(t, c.want, got)
			require.Equal(t, c.loc, loc)
		})
	}
}

func TestLocalizedTextValueScan(t *testing.T) {
	v, err := LocalizedText{"tr": "Soru", "en": ""}.Value()
	require.NoError(t, err)
	require.JSONEq(t, `{"tr":"Soru"}`, v.(string))

	v, err = LocalizedText{"en": " "}.Value()
	require.NoError(t, err)
	require.Nil(t, v, "boş metin NULL yazılır")

	var lt LocalizedText
	require.NoError(t, lt.Scan([]byte(`{"tr":"a","en":"b"}`)))
	require.Equal(t, LocalizedText{"tr": "a", "en": "b"}, lt)
	require.NoError(t, lt.Scan(nil))
	require.Nil(t, lt)
	require.Error(t, lt.Scan(12))
}

func TestStringArray(t *testing.T) {
	v, err := StringArray{"tr", "en"}.Value()
	require.NoError(t, err)
	require.Equal(t, "{tr,en}", v)
	_, err = StringArray{"a,b"}.Value()
	require.Error(t, err)
	var a StringArray
	require.NoError(t, a.Scan("{tr,en}"))
	require.Equal(t, StringArray{"tr", "en"}, a)
	require.True(t, a.Contains("en"))
	require.NoError(t, a.Scan("{}"))
	require.Empty(t, a)
	require.Error(t, a.Scan("tr"))
}

func TestJSONValue(t *testing.T) {
	v, err := JSON(nil).Value()
	require.NoError(t, err)
	require.Nil(t, v)
	_, err = JSON(`{bad`).Value()
	require.Error(t, err)
	var j JSON
	require.NoError(t, j.Scan([]byte(`{"a":1}`)))
	require.JSONEq(t, `{"a":1}`, string(j))
}

func TestEffectiveLocale(t *testing.T) {
	cases := []struct {
		name                string
		requested, fallback string
		allowed             []string
		want                string
	}{
		{"izinli istek", "en", "tr", []string{"tr", "en"}, "en"},
		{"içerik dili dışında yok sayılır", "en", "tr", []string{"tr"}, "tr"},
		{"boş istek oturum dili", "", "en", []string{"tr", "en"}, "en"},
		{"desteklenmeyen yok sayılır", "de", "tr", []string{"tr", "en"}, "tr"},
		{"izin listesi boş: yalnız oturum dili", "en", "tr", nil, "tr"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			require.Equal(t, c.want, EffectiveLocale(c.requested, c.fallback, c.allowed))
		})
	}
}
