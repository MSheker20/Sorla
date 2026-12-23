package config

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func env(m map[string]string) func(string) string {
	return func(k string) string { return m[k] }
}

func TestLoad(t *testing.T) {
	secret := strings.Repeat("s", 32)
	tests := []struct {
		name    string
		env     map[string]string
		wantErr string
		check   func(t *testing.T, c Config)
	}{
		{
			name: "varsayılanlar (geliştirme)",
			env:  map[string]string{"DATABASE_URL": "postgres://x"},
			check: func(t *testing.T, c Config) {
				assert.Equal(t, "8080", c.Port)
				assert.Equal(t, EnvDevelopment, c.AppEnv)
				assert.Equal(t, 250, c.AnswerGraceMS)
				assert.Equal(t, 500, c.MediaQuotaMB)
				assert.Equal(t, 1, c.MediaDecodeConcurrency, "güvenli varsayılan: tek eşzamanlı görsel çözme")
				assert.Equal(t, "text", c.LogFormat)
				assert.Equal(t, "info", c.LogLevel)
				assert.Len(t, c.Warnings, 1)
			},
		},
		{
			name:    "MEDIA_DECODE_CONCURRENCY sınır dışı",
			env:     map[string]string{"DATABASE_URL": "postgres://x", "MEDIA_DECODE_CONCURRENCY": "0"},
			wantErr: "MEDIA_DECODE_CONCURRENCY",
		},
		{
			name: "MEDIA_DECODE_CONCURRENCY ayarlanabilir",
			env:  map[string]string{"DATABASE_URL": "postgres://x", "MEDIA_DECODE_CONCURRENCY": "3"},
			check: func(t *testing.T, c Config) {
				assert.Equal(t, 3, c.MediaDecodeConcurrency)
			},
		},
		{
			name: "production varsayılan json log",
			env:  map[string]string{"DATABASE_URL": "postgres://x", "APP_ENV": "production", "JWT_SECRET": secret},
			check: func(t *testing.T, c Config) {
				assert.True(t, c.IsProduction())
				assert.Equal(t, "json", c.LogFormat)
				// TRUSTED_PROXIES boş: reddedilmez, belirgin uyarı verilir (DEPLOY §5).
				require.Len(t, c.Warnings, 1)
				assert.Contains(t, c.Warnings[0], "TRUSTED_PROXIES")
			},
		},
		{
			name: "production TRUSTED_PROXIES dolu: uyarı yok",
			env:  map[string]string{"DATABASE_URL": "postgres://x", "APP_ENV": "production", "JWT_SECRET": secret, "TRUSTED_PROXIES": "172.16.0.0/12"},
			check: func(t *testing.T, c Config) {
				assert.Empty(t, c.Warnings)
			},
		},
		{
			name:  "PUBLIC_ORIGIN sondaki / atılır",
			env:   map[string]string{"DATABASE_URL": "postgres://x", "PUBLIC_ORIGIN": "https://sorla.example/"},
			check: func(t *testing.T, c Config) { assert.Equal(t, "https://sorla.example", c.PublicOrigin) },
		},
		{name: "PUBLIC_ORIGIN şemasız", env: map[string]string{"DATABASE_URL": "x", "PUBLIC_ORIGIN": "sorla.example"}, wantErr: "PUBLIC_ORIGIN"},
		{
			name: "özel değerler",
			env: map[string]string{
				"DATABASE_URL": "postgres://x", "PORT": "9090", "ANSWER_GRACE_MS": "0",
				"LOG_FORMAT": "JSON", "LOG_LEVEL": "debug", "TRUSTED_PROXIES": "10.0.0.0/8, 172.16.0.0/12",
			},
			check: func(t *testing.T, c Config) {
				assert.Equal(t, "9090", c.Port)
				assert.Equal(t, 0, c.AnswerGraceMS)
				assert.Equal(t, "json", c.LogFormat)
				assert.Equal(t, "debug", c.LogLevel)
				assert.Equal(t, []string{"10.0.0.0/8", "172.16.0.0/12"}, c.TrustedProxies)
			},
		},
		{name: "DATABASE_URL eksik", env: map[string]string{}, wantErr: "DATABASE_URL"},
		{name: "production JWT_SECRET eksik", env: map[string]string{"DATABASE_URL": "x", "APP_ENV": "production"}, wantErr: "JWT_SECRET production"},
		{name: "development JWT_SECRET kısa", env: map[string]string{"DATABASE_URL": "x", "JWT_SECRET": "kisa"}, wantErr: "en az 32"},
		{name: "production JWT_SECRET kısa", env: map[string]string{"DATABASE_URL": "x", "APP_ENV": "production", "JWT_SECRET": "kisa"}, wantErr: "en az 32"},
		{name: "production JWT_SECRET örnek değer", env: map[string]string{"DATABASE_URL": "x", "APP_ENV": "production", "JWT_SECRET": "CHANGE_ME_AT_LEAST_32_RANDOM_BYTES"}, wantErr: "örnek değer"},
		{name: "APP_ENV geçersiz", env: map[string]string{"DATABASE_URL": "x", "APP_ENV": "prod"}, wantErr: "APP_ENV"},
		{name: "PORT sayı değil", env: map[string]string{"DATABASE_URL": "x", "PORT": "abc"}, wantErr: "PORT"},
		{name: "PORT aralık dışı", env: map[string]string{"DATABASE_URL": "x", "PORT": "70000"}, wantErr: "PORT"},
		{name: "ANSWER_GRACE_MS çok büyük", env: map[string]string{"DATABASE_URL": "x", "ANSWER_GRACE_MS": "1001"}, wantErr: "ANSWER_GRACE_MS"},
		{name: "ANSWER_GRACE_MS negatif", env: map[string]string{"DATABASE_URL": "x", "ANSWER_GRACE_MS": "-1"}, wantErr: "ANSWER_GRACE_MS"},
		{name: "LOG_FORMAT geçersiz", env: map[string]string{"DATABASE_URL": "x", "LOG_FORMAT": "xml"}, wantErr: "LOG_FORMAT"},
		{name: "LOG_LEVEL geçersiz", env: map[string]string{"DATABASE_URL": "x", "LOG_LEVEL": "trace"}, wantErr: "LOG_LEVEL"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			c, err := Load(env(tt.env))
			if tt.wantErr != "" {
				require.Error(t, err)
				assert.Contains(t, err.Error(), tt.wantErr)
				return
			}
			require.NoError(t, err)
			tt.check(t, c)
		})
	}
}

func TestLoadJoinsAllErrors(t *testing.T) {
	_, err := Load(env(map[string]string{"PORT": "x", "LOG_LEVEL": "y"}))
	require.Error(t, err)
	for _, want := range []string{"PORT", "DATABASE_URL", "LOG_LEVEL"} {
		assert.Contains(t, err.Error(), want)
	}
}
