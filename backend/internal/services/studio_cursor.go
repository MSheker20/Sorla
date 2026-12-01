package services

import (
	"encoding/base64"
	"strings"
	"time"

	"github.com/google/uuid"
)

// İmleç opaktır: base64url("<updated_at RFC3339Nano UTC>|<id>"). Bozuk imleç 400 validation_failed.

func encodeCursor(at time.Time, id uuid.UUID) string {
	return base64.RawURLEncoding.EncodeToString([]byte(at.UTC().Format(time.RFC3339Nano) + "|" + id.String()))
}

func decodeCursor(c string) (*time.Time, *uuid.UUID, error) {
	if c == "" {
		return nil, nil, nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(c)
	if err != nil {
		return nil, nil, ErrValidation
	}
	ts, ids, ok := strings.Cut(string(raw), "|")
	if !ok {
		return nil, nil, ErrValidation
	}
	at, err := time.Parse(time.RFC3339Nano, ts)
	if err != nil {
		return nil, nil, ErrValidation
	}
	id, err := uuid.Parse(ids)
	if err != nil {
		return nil, nil, ErrValidation
	}
	return &at, &id, nil
}
