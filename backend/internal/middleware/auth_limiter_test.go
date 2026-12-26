package middleware

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakeAuth struct {
	err   error
	calls int
}

func (f *fakeAuth) AuthenticateHost(context.Context, string) (*services.HostPrincipal, error) {
	f.calls++
	return &services.HostPrincipal{SessionID: uuid.New(), GameID: uuid.New()}, f.err
}

func (f *fakeAuth) AuthenticatePlayer(context.Context, string) (*services.PlayerPrincipal, error) {
	f.calls++
	return &services.PlayerPrincipal{DeviceID: uuid.New()}, f.err
}

func (f *fakeAuth) AuthenticateDisplay(context.Context, string) (*services.DisplayPrincipal, error) {
	f.calls++
	return &services.DisplayPrincipal{SessionID: uuid.New()}, f.err
}

func serve(h gin.HandlerFunc, header string) *httptest.ResponseRecorder {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.GET("/x", h, func(c *gin.Context) { c.JSON(http.StatusOK, gin.H{"ok": true}) })
	req := httptest.NewRequest(http.MethodGet, "/x", nil)
	if header != "" {
		req.Header.Set("Authorization", header)
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func TestBearerToken(t *testing.T) {
	gin.SetMode(gin.TestMode)
	tests := []struct {
		header string
		want   string
		ok     bool
	}{
		{"Bearer abc", "abc", true},
		{"bearer abc", "abc", true},
		{"Bearer   abc  ", "abc", true},
		{"Bearer ", "", false},
		{"Bearer", "", false},
		{"Basic abc", "", false},
		{"", "", false},
	}
	for _, tt := range tests {
		c, _ := gin.CreateTestContext(httptest.NewRecorder())
		c.Request = httptest.NewRequest(http.MethodGet, "/", nil)
		if tt.header != "" {
			c.Request.Header.Set("Authorization", tt.header)
		}
		got, ok := BearerToken(c)
		assert.Equal(t, tt.ok, ok, tt.header)
		assert.Equal(t, tt.want, got, tt.header)
	}
}

func TestRoleMiddleware(t *testing.T) {
	tests := []struct {
		name   string
		mw     func(Authenticator) gin.HandlerFunc
		header string
		code   int
		errMsg string
	}{
		{"host ok", RequireHost, "Bearer shk_abc", 200, ""},
		{"belirteçsiz", RequireHost, "", 401, "unauthorized"},
		{"tanınmayan önek", RequireHost, "Bearer opaque-token", 401, "unauthorized"},
		{"admin JWT biçimi host ucunda", RequireHost, "Bearer jwt.like.token", 403, "forbidden"},
		{"admin JWT biçimi player ucunda", RequirePlayer, "Bearer jwt.like.token", 403, "forbidden"},
		{"player host ucunda", RequireHost, "Bearer spk_abc", 403, "forbidden"},
		{"display host ucunda", RequireHost, "Bearer sdk_abc", 403, "forbidden"},
		{"host player ucunda", RequirePlayer, "Bearer shk_abc", 403, "forbidden"},
		{"player ok", RequirePlayer, "Bearer spk_abc", 200, ""},
		{"display ok", RequireDisplay, "Bearer sdk_abc", 200, ""},
		{"host display ucunda", RequireDisplay, "Bearer shk_abc", 403, "forbidden"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			fa := &fakeAuth{}
			w := serve(tt.mw(fa), tt.header)
			assert.Equal(t, tt.code, w.Code)
			if tt.errMsg != "" {
				assert.JSONEq(t, `{"success":false,"error":"`+tt.errMsg+`"}`, w.Body.String())
				assert.Zero(t, fa.calls, "rol uyuşmazsa doğrulayıcıya gidilmemeli")
			}
		})
	}
}

func TestAuthFailureMapping(t *testing.T) {
	w := serve(RequireHost(&fakeAuth{err: services.ErrUnauthorized}), "Bearer shk_x")
	assert.Equal(t, http.StatusUnauthorized, w.Code)
	assert.JSONEq(t, `{"success":false,"error":"unauthorized"}`, w.Body.String())

	w = serve(RequireHost(&fakeAuth{err: errors.New("dial tcp 127.0.0.1:5432: connect: connection refused")}), "Bearer shk_x")
	assert.Equal(t, http.StatusServiceUnavailable, w.Code)
	assert.JSONEq(t, `{"success":false,"error":"db_unavailable"}`, w.Body.String())

	w = serve(RequireHost(&fakeAuth{err: errors.New("boom secret detail")}), "Bearer shk_x")
	assert.Equal(t, http.StatusInternalServerError, w.Code)
	assert.JSONEq(t, `{"success":false,"error":"internal_error"}`, w.Body.String())
}

func TestMapError(t *testing.T) {
	tests := []struct {
		err    error
		status int
		code   string
	}{
		{services.ErrVersionConflict, 409, "version_conflict"},
		{services.ErrQuizNotReady, 422, "quiz_not_ready"},
		{services.ErrInvalidTicket, 401, "invalid_ticket"},
		{services.ErrInvalidPIN, 404, "invalid_pin"},
		{services.ErrTeamNameTaken, 409, "team_name_taken"},
		{services.ErrTeamNotInStage, 403, "team_not_in_stage"},
		{&services.AlreadyAnsweredError{}, 409, "already_answered"},
		{services.ErrInvalidCode, 404, "invalid_code"},
		{services.ErrNotRevealed, 403, "not_revealed"},
		{errors.New("failed to connect to host"), 503, "db_unavailable"},
	}
	for _, tt := range tests {
		status, code, ok := MapError(tt.err)
		assert.True(t, ok, tt.code)
		assert.Equal(t, tt.status, status, tt.code)
		assert.Equal(t, tt.code, code)
	}
	_, _, ok := MapError(errors.New("unexpected"))
	assert.False(t, ok)
	// Servisteki her kararlı kod bir durum koduna eşlenmiş olmalı.
	for _, e := range []*services.Error{
		services.ErrNotFound, services.ErrForbidden, services.ErrValidation, services.ErrUnknownAction,
		services.ErrInvalidRequestID, services.ErrInvalidTransition, services.ErrVersionConflict,
		services.ErrTooLateToPause, services.ErrTimeExtensionLimit, services.ErrNoQuestionsLeft,
		services.ErrQuestionAlreadyPlayed, services.ErrNotAllowedDuringAnswer, services.ErrUnsupportedLocale,
		services.ErrNoScoredQuestions, services.ErrTieUnresolved, services.ErrSessionOpen,
		services.ErrStageNotPending, services.ErrPreviousStageIncomplete, services.ErrNotEnoughTeams,
		services.ErrAlreadyAnswered, services.ErrAnswerWindowClosed, services.ErrGamePaused,
		services.ErrQuestionNotCurrent, services.ErrAnswerModeForbidsPlayers, services.ErrAnswerModeForbidsHost,
		services.ErrTeamNotInStage, services.ErrOptionNotInQuestion, services.ErrRequestIDReused,
		services.ErrAlreadyRevealed, services.ErrStageFinalized, services.ErrAlreadyReversed,
		services.ErrCannotReverseReversal, services.ErrMissingDefaultLocale, services.ErrConfirmationMismatch,
		services.ErrStageLimit, services.ErrOrderMismatch, services.ErrTeamLimit, services.ErrTeamIdentityTaken,
		services.ErrStageTeamLimit, services.ErrStageNotEditable,
		services.ErrQuestionLimit, services.ErrOptionCount, services.ErrNoCorrect,
		services.ErrAssetKindMismatch, services.ErrInvalidVideoURL, services.ErrVideoWithImage, services.ErrNoVideo, services.ErrNoAudio, services.ErrSlideEmpty, services.ErrSlideLimit, services.ErrNoSlidesLeft, services.ErrFileMissing, services.ErrFileTooLarge,
		services.ErrUnsupportedMediaType, services.ErrImportInvalid, services.ErrInvalidStatus,
		services.ErrNoOpenSession, services.ErrGameOpen, services.ErrGameFinished, services.ErrQuizNotReady,
		services.ErrStagesNotAllowed, services.ErrAdvanceWithoutNext, services.ErrTeamAlreadyInGame,
		services.ErrInvalidTicket, services.ErrInvalidPIN, services.ErrTeamNameTaken, services.ErrGameFull,
		services.ErrOpenGameLimit, services.ErrPlanTeamLimit,
		services.ErrGameNotJoinable, services.ErrJoinClosed, services.ErrNoOpenGame, services.ErrTeamNotInGame, services.ErrNotRevealed,
	} {
		_, _, ok := MapError(e)
		assert.True(t, ok, "eşlenmemiş kod: %s", e.Code)
	}
}

func TestLimiterTokenBucket(t *testing.T) {
	now := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	l := NewLimiter(func() time.Time { return now })
	for i := 0; i < 3; i++ {
		ok, _ := l.Allow("k", 1, 3)
		assert.True(t, ok)
	}
	ok, wait := l.Allow("k", 1, 3)
	assert.False(t, ok)
	assert.InDelta(t, 1.0, wait.Seconds(), 0.01)
	// Başka anahtar etkilenmez.
	ok, _ = l.Allow("other", 1, 3)
	assert.True(t, ok)
	// Zaman geçince jeton dolar.
	now = now.Add(2 * time.Second)
	ok, _ = l.Allow("k", 1, 3)
	assert.True(t, ok)
	ok, _ = l.Allow("k", 1, 3)
	assert.True(t, ok)
	ok, _ = l.Allow("k", 1, 3)
	assert.False(t, ok)
}

func TestLimiterFailureBlock(t *testing.T) {
	now := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	l := NewLimiter(func() time.Time { return now })
	for i := 0; i < 2; i++ {
		assert.False(t, l.Failure("ip", 10*time.Minute, 3, 30*time.Minute))
	}
	_, blocked := l.Blocked("ip")
	assert.False(t, blocked)
	// Pencere dışına düşen başarısızlıklar sayılmaz.
	now = now.Add(11 * time.Minute)
	assert.False(t, l.Failure("ip", 10*time.Minute, 3, 30*time.Minute))
	assert.False(t, l.Failure("ip", 10*time.Minute, 3, 30*time.Minute))
	assert.True(t, l.Failure("ip", 10*time.Minute, 3, 30*time.Minute))
	left, blocked := l.Blocked("ip")
	assert.True(t, blocked)
	assert.Equal(t, 30*time.Minute, left)
	now = now.Add(31 * time.Minute)
	_, blocked = l.Blocked("ip")
	assert.False(t, blocked)
}

func TestRateLimitMiddleware(t *testing.T) {
	gin.SetMode(gin.TestMode)
	now := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	l := NewLimiter(func() time.Time { return now })
	r := gin.New()
	r.GET("/x", RateLimit(l, ByIP("t"), 1, 2), func(c *gin.Context) { c.Status(http.StatusOK) })
	do := func() *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/x", nil))
		return w
	}
	require.Equal(t, 200, do().Code)
	require.Equal(t, 200, do().Code)
	w := do()
	assert.Equal(t, http.StatusTooManyRequests, w.Code)
	assert.Equal(t, "1", w.Header().Get("Retry-After"))
	assert.JSONEq(t, `{"success":false,"error":"rate_limited"}`, w.Body.String())
}

func TestNoStore(t *testing.T) {
	w := serve(NoStore(), "")
	assert.Equal(t, "no-store", w.Header().Get("Cache-Control"))
}

// Reserve denemeyi önceden sayar, Refund geri alır; kayıt pencere bitmeden süpürülmez.
func TestLimiterReserveRefundAndSweep(t *testing.T) {
	now := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	l := NewLimiter(func() time.Time { return now })
	reserve := func() bool {
		_, ok := l.Reserve("k", 15*time.Minute, 2, 15*time.Minute)
		return ok
	}
	require.True(t, reserve())
	require.True(t, reserve())
	wait, ok := l.Reserve("k", 15*time.Minute, 2, 15*time.Minute)
	require.False(t, ok)
	assert.Equal(t, 15*time.Minute, wait)
	l.Refund("k") // ikinci deneme başarısızlık değilmiş: engel kalkar, ilki sayılı kalır

	now = now.Add(12 * time.Minute) // bucketIdle'dan uzun, pencereden kısa
	l.Allow("other", 1, 1)          // süpürmeyi tetikler
	require.True(t, reserve())
	require.False(t, reserve(), "ilk hata pencere içinde unutulmamalı")

	now = now.Add(15 * time.Minute) // engel bitti: sayım baştan
	require.True(t, reserve())
	require.True(t, reserve())
	require.False(t, reserve())
}
