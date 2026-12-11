package controllers

import (
	"errors"
	"net/http"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
)

func TestFail(t *testing.T) {
	opt := uuid.New()
	tests := []struct {
		name   string
		err    error
		status int
		body   string
		header string
	}{
		{"not_revealed iç kapı 403 forbidden", services.ErrNotRevealed, http.StatusForbidden, `{"success":false,"error":"forbidden"}`, ""},
		{"çakışma", services.ErrVersionConflict, http.StatusConflict, `{"success":false,"error":"version_conflict"}`, ""},
		{"already_answered kendi option_id", &services.AlreadyAnsweredError{OptionID: &opt}, http.StatusConflict,
			`{"success":false,"error":"already_answered","option_id":"` + opt.String() + `"}`, ""},
		{"açık oyun kimliği", &services.GameOpenError{GameID: opt}, http.StatusConflict,
			`{"success":false,"error":"game_open","game_id":"` + opt.String() + `"}`, ""},
		{"beklenmeyen", errors.New("secret sql detail"), http.StatusInternalServerError, `{"success":false,"error":"internal_error"}`, ""},
		{"db yok", errors.New("failed to connect to `host=db`"), http.StatusServiceUnavailable, `{"success":false,"error":"db_unavailable"}`, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			c, w := newCtx()
			Fail(c, tt.err)
			assert.Equal(t, tt.status, w.Code)
			assert.JSONEq(t, tt.body, w.Body.String())
			assert.Equal(t, tt.header, w.Header().Get("Retry-After"))
		})
	}
}
