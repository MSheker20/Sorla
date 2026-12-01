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
	case cfg.JWTSecret == "":
		cfg.Warnings = append(cfg.Warnings, "JWT_SECRET tanımlı değil; yalnızca geliştirme için kabul edilir")
	}

	for _, p := range strings.Split(getenv("TRUSTED_PROXIES"), ",") {
		if p = strings.TrimSpace(p); p != "" {
			cfg.TrustedProxies = append(cfg.TrustedProxies, p)
		}
	}

	if len(errs) > 0 {
		return Config{}, fmt.Errorf("yapılandırma hatası: %w", errors.Join(errs...))
	}
	return cfg, nil
}
