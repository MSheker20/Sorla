package controllers

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func newCtx() (*gin.Context, *httptest.ResponseRecorder) {
	gin.SetMode(gin.TestMode)
	w := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(w)
	c.Request = httptest.NewRequest(http.MethodGet, "/x", nil)
	return c, w
}

func TestRespond(t *testing.T) {
	c, w := newCtx()
	Respond(c, http.StatusOK, gin.H{"a": 1})
	assert.Equal(t, http.StatusOK, w.Code)
	assert.JSONEq(t, `{"success":true,"data":{"a":1}}`, w.Body.String())
}

func TestRespondError(t *testing.T) {
	c, w := newCtx()
	RespondError(c, http.StatusConflict, "already_answered")
	assert.Equal(t, http.StatusConflict, w.Code)
	assert.JSONEq(t, `{"success":false,"error":"already_answered"}`, w.Body.String())
}

func TestRespondInternalHidesDetail(t *testing.T) {
	var logs bytes.Buffer
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logs, nil)))
	t.Cleanup(func() { slog.SetDefault(prev) })

	c, w := newCtx()
	c.Writer.Header().Set(requestIDHeader, "rid-1")
	RespondInternal(c, errors.New("secret sql detail"))

	require.Equal(t, http.StatusInternalServerError, w.Code)
	assert.JSONEq(t, `{"success":false,"error":"internal_error"}`, w.Body.String())
	assert.NotContains(t, w.Body.String(), "secret")
	assert.Contains(t, logs.String(), "secret sql detail")
	assert.Contains(t, logs.String(), "rid-1")
}

func TestRespondInternalClientCanceled(t *testing.T) {
	gin.SetMode(gin.TestMode)
	rec := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(rec)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	c.Request = httptest.NewRequest(http.MethodGet, "/x", nil).WithContext(ctx)
	RespondInternal(c, fmt.Errorf("query: %w", context.Canceled))
	assert.Equal(t, 499, c.Writer.Status())

	rec = httptest.NewRecorder()
	c, _ = gin.CreateTestContext(rec)
	c.Request = httptest.NewRequest(http.MethodGet, "/x", nil)
	RespondInternal(c, context.Canceled) // istek canlıyken iptal hatası gerçek iç hatadır
	assert.Equal(t, http.StatusInternalServerError, rec.Code)
}
