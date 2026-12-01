// Package logging log/slog varsayılan günlükçüsünü ortam ayarlarına göre kurar.
package logging

import (
	"fmt"
	"io"
	"log/slog"
	"strings"
)

// New biçim ("json"|"text") ve seviyeye ("debug"|"info"|"warn"|"error") göre günlükçü üretir.
func New(w io.Writer, format, level string) (*slog.Logger, error) {
	var lvl slog.Level
	switch strings.ToLower(level) {
	case "debug":
		lvl = slog.LevelDebug
	case "info", "":
		lvl = slog.LevelInfo
	case "warn":
		lvl = slog.LevelWarn
	case "error":
		lvl = slog.LevelError
	default:
		return nil, fmt.Errorf("bilinmeyen log seviyesi %q", level)
	}
	opts := &slog.HandlerOptions{Level: lvl}
	switch strings.ToLower(format) {
	case "json", "":
		return slog.New(slog.NewJSONHandler(w, opts)), nil
	case "text":
		return slog.New(slog.NewTextHandler(w, opts)), nil
	default:
		return nil, fmt.Errorf("bilinmeyen log biçimi %q", format)
	}
}
