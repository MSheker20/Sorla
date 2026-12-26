// Package config ortam değişkenlerini okuyup doğrular.
package config

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

const (
	// EnvDevelopment geliştirme ortamıdır (varsayılan).
	EnvDevelopment = "development"
	// EnvProduction üretim ortamıdır.
	EnvProduction = "production"
	// EnvTest test ortamıdır.
	EnvTest = "test"

	minJWTSecretLen = 32
	maxGraceMS      = 1000
)

// Config uygulamanın doğrulanmış yapılandırmasıdır.
type Config struct {
	Port          string
	AppEnv        string
	DatabaseURL   string
	JWTSecret     string
	AnswerGraceMS int
	LogFormat     string // "json" | "text"
	LogLevel      string // "debug" | "info" | "warn" | "error"
	// TrustedProxies gerçek istemci IP'si için güvenilen proxy ağlarıdır (virgülle ayrılmış, isteğe bağlı).
	TrustedProxies []string
	// PublicOrigin katılım/eşleştirme/display adreslerinin köküdür (PUBLIC_ORIGIN, ör.
	// https://sorla.msheker.dev); boşsa istekten türetilir.
	PublicOrigin string
	// MediaDecodeConcurrency aynı anda çözülen görsel sayısıdır (bellek koruması; PC §9.6). Varsayılan 1.
	MediaDecodeConcurrency int
	// MediaQuotaMB hesap başına toplam medya sınırıdır (MiB), site sahibi yönetimden ayarlayana dek. Varsayılan 500.
	MediaQuotaMB int
	// Warnings başlangıçta loglanması gereken kurtarılabilir uyarılardır.
	Warnings []string
}

// IsProduction üretim ortamında olunup olunmadığını döner.
func (c Config) IsProduction() bool { return c.AppEnv == EnvProduction }

// Load yapılandırmayı getenv üzerinden okur. Eksik veya hatalı her değer için
// açık bir hata üretir; hatalar birleştirilerek tek seferde döner.
func Load(getenv func(string) string) (Config, error) {
	var errs []error
	get := func(key, def string) string {
		if v := strings.TrimSpace(getenv(key)); v != "" {
			return v
		}
		return def
	}

	cfg := Config{
		Port:        get("PORT", "8080"),
		AppEnv:      get("APP_ENV", EnvDevelopment),
		DatabaseURL: get("DATABASE_URL", ""),
		JWTSecret:   getenv("JWT_SECRET"),
	}

	switch cfg.AppEnv {
	case EnvDevelopment, EnvProduction, EnvTest:
	default:
		errs = append(errs, fmt.Errorf("APP_ENV %q geçersiz (development|production|test)", cfg.AppEnv))
	}

	if p, err := strconv.Atoi(cfg.Port); err != nil || p < 1 || p > 65535 {
		errs = append(errs, fmt.Errorf("PORT %q geçersiz (1-65535)", cfg.Port))
	}

	if cfg.DatabaseURL == "" {
		errs = append(errs, errors.New("DATABASE_URL zorunlu"))
	}

	grace := get("ANSWER_GRACE_MS", "250")
	n, err := strconv.Atoi(grace)
	if err != nil || n < 0 || n > maxGraceMS {
		errs = append(errs, fmt.Errorf("ANSWER_GRACE_MS %q geçersiz (0-%d)", grace, maxGraceMS))
	} else {
		cfg.AnswerGraceMS = n
	}

	defFormat := "text"
	if cfg.AppEnv == EnvProduction {
		defFormat = "json"
	}
	cfg.LogFormat = strings.ToLower(get("LOG_FORMAT", defFormat))
	if cfg.LogFormat != "json" && cfg.LogFormat != "text" {
		errs = append(errs, fmt.Errorf("LOG_FORMAT %q geçersiz (json|text)", cfg.LogFormat))
	}

	cfg.LogLevel = strings.ToLower(get("LOG_LEVEL", "info"))
	switch cfg.LogLevel {
	case "debug", "info", "warn", "error":
	default:
		errs = append(errs, fmt.Errorf("LOG_LEVEL %q geçersiz (debug|info|warn|error)", cfg.LogLevel))
	}

	switch {
	case cfg.AppEnv == EnvProduction && cfg.JWTSecret == "":
		errs = append(errs, errors.New("JWT_SECRET production ortamında zorunlu"))
	case cfg.JWTSecret != "" && len(cfg.JWTSecret) < minJWTSecretLen:
		// Her ortamda: kısa sır tanımlıysa kabul edilmez (boş olan yalnızca geliştirmede geçici sır alır).
		errs = append(errs, fmt.Errorf("JWT_SECRET en az %d bayt olmalı", minJWTSecretLen))
	case cfg.AppEnv == EnvProduction && strings.HasPrefix(cfg.JWTSecret, "CHANGE_ME"):
		errs = append(errs, errors.New("JWT_SECRET örnek değerde bırakılmış; openssl rand -base64 48 ile üretin"))
	case cfg.JWTSecret == "":
		cfg.Warnings = append(cfg.Warnings, "JWT_SECRET tanımlı değil; yalnızca geliştirme için kabul edilir")
	}

	for _, p := range strings.Split(getenv("TRUSTED_PROXIES"), ",") {
		if p = strings.TrimSpace(p); p != "" {
			cfg.TrustedProxies = append(cfg.TrustedProxies, p)
		}
	}
	if cfg.AppEnv == EnvProduction && len(cfg.TrustedProxies) == 0 {
		// Reddedilmez (tek konteynerli kurulumlar da var) ama nginx arkasında boş bırakılırsa tüm
		// istemciler vekilin IP'siyle görünür: IP başına sınırlar ve kilitler herkesi birlikte vurur.
		cfg.Warnings = append(cfg.Warnings, "UYARI: TRUSTED_PROXIES production ortamında boş; istemci IP'si vekilin adresi olur, "+
			"IP başına hız sınırları ve PIN/katılım kilitleri tüm istemcileri birlikte etkiler (DEPLOY §5)")
	}

	intIn := func(key, def string, lo, hi int) int {
		v := get(key, def)
		n, err := strconv.Atoi(v)
		if err != nil || n < lo || n > hi {
			errs = append(errs, fmt.Errorf("%s %q geçersiz (%d-%d)", key, v, lo, hi))
			return 0
		}
		return n
	}
	cfg.MediaDecodeConcurrency = intIn("MEDIA_DECODE_CONCURRENCY", "1", 1, 8)
	cfg.MediaQuotaMB = intIn("MEDIA_QUOTA_MB", "500", 10, 1_000_000)
	cfg.PublicOrigin = strings.TrimRight(get("PUBLIC_ORIGIN", ""), "/")
	if o := cfg.PublicOrigin; o != "" && !strings.HasPrefix(o, "https://") && !strings.HasPrefix(o, "http://") {
		errs = append(errs, fmt.Errorf("PUBLIC_ORIGIN %q geçersiz (http:// ya da https:// ile başlamalı)", o))
	}

	if len(errs) > 0 {
		return Config{}, fmt.Errorf("yapılandırma hatası: %w", errors.Join(errs...))
	}
	return cfg, nil
}
