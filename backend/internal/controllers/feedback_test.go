package controllers_test

import (
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func clearFeedback(t *testing.T) {
	t.Helper()
	wipe := func() { require.NoError(t, testDB.Exec(`DELETE FROM feedback_messages`).Error) }
	wipe()
	t.Cleanup(wipe)
}

func feedbackBody(kind, message string) obj {
	return obj{"kind": kind, "message": message, "page": "/studio/quizzes", "version": "2026.12.21", "error": ""}
}

func (e *admEnv) feedback(tok string) []obj {
	e.t.Helper()
	rec := e.do(http.MethodGet, "/admin/feedback", tok, nil)
	require.Equal(e.t, http.StatusOK, rec.Code, rec.Body.String())
	list, ok := decode(e.t, rec)["data"].([]any)
	require.True(e.t, ok, "liste boşken de dizi olmalı")
	out := make([]obj, 0, len(list))
	for _, x := range list {
		out = append(out, x.(obj))
	}
	return out
}

func feedbackNotices(t *testing.T, user uuid.UUID, kind string) []models.AccountNotification {
	t.Helper()
	var out []models.AccountNotification
	require.NoError(t, testDB.Order("id").Find(&out, "user_id = ? AND kind = ?", user, kind).Error)
	return out
}

func TestFeedbackFlow(t *testing.T) {
	clearFeedback(t)
	e := newAdm(t)
	owner, tok := e.owner()
	u := makeAdmin(t, uniqueEmail("fb"), adminPass)
	userTok, _ := e.login(u.Email, adminPass)
	require.Empty(t, e.feedback(tok))

	long := "Kaydet\ndüğmesi  çalışmıyor " + strings.Repeat("ş", 100)
	data(t, e.do(http.MethodPost, "/feedback", userTok, feedbackBody("bug", "  "+long+"  ")), http.StatusOK)
	list := e.feedback(tok)
	require.Len(t, list, 1)
	assert.Equal(t, long, list[0]["message"])
	assert.Equal(t, "bug", list[0]["kind"])
	assert.Equal(t, u.Name, list[0]["account_name"])
	assert.Equal(t, "/studio/quizzes", list[0]["page"])
	assert.Equal(t, "2026.12.21", list[0]["version"])
	assert.Nil(t, list[0]["resolved_at"])
	notices := feedbackNotices(t, owner.ID, models.NotifyFeedbackReceived)
	require.Len(t, notices, 1)
	assert.NotContains(t, string(notices[0].Data), "Kaydet", "site sahibinin bildiriminde metin yoktur")

	// Aynı anda iki "çözüldü": biri geçer, tek bildirim oluşur.
	path := "/admin/feedback/" + list[0]["id"].(string)
	codes := make([]int, 2)
	var wg sync.WaitGroup
	for i := range codes {
		wg.Go(func() { codes[i] = e.do(http.MethodPost, path+"/resolve", tok, nil).Code })
	}
	wg.Wait()
	assert.ElementsMatch(t, []int{http.StatusOK, http.StatusNotFound}, codes)
	resolved := feedbackNotices(t, u.ID, models.NotifyFeedbackResolved)
	require.Len(t, resolved, 1)
	assert.Contains(t, string(resolved[0].Data), "Kaydet düğmesi çalışmıyor")
	assert.Contains(t, string(resolved[0].Data), "…")
	list = e.feedback(tok)
	require.Len(t, list, 1)
	assert.NotNil(t, list[0]["resolved_at"])

	data(t, e.do(http.MethodDelete, path, tok, nil), http.StatusOK)
	errCode(t, e.do(http.MethodDelete, path, tok, nil), http.StatusNotFound, "not_found")
	require.Empty(t, e.feedback(tok))
	require.Len(t, feedbackNotices(t, u.ID, models.NotifyFeedbackResolved), 1, "silme bildirim üretmez")
}

func TestFeedbackValidation(t *testing.T) {
	clearFeedback(t)
	e := newAdm(t)
	u := makeAdmin(t, uniqueEmail("fbval"), adminPass)
	tok, _ := e.login(u.Email, adminPass)
	for name, change := range map[string]obj{
		"boş metin":       {"message": " \n "},
		"uzun metin":      {"message": strings.Repeat("ş", 2001)},
		"bilinmeyen tür":  {"kind": "praise"},
		"sayfa yok":       {"page": ""},
		"sayfada sorgu":   {"page": "/host/x?k=1"},
		"sayfada parça":   {"page": "/studio#gizli"},
		"dış adres":       {"page": "https://example.com"},
		"uzun sürüm":      {"version": strings.Repeat("1", 21)},
		"uzun hata metni": {"error": strings.Repeat("x", 301)},
	} {
		t.Run(name, func(t *testing.T) {
			e.clock.Advance(time.Hour)
			body := feedbackBody("idea", "Fikir")
			for k, v := range change {
				body[k] = v
			}
			tok, _ = e.login(u.Email, adminPass)
			errCode(t, e.do(http.MethodPost, "/feedback", tok, body), http.StatusBadRequest, "validation_failed")
		})
	}
}

func TestFeedbackLimits(t *testing.T) {
	clearFeedback(t)
	e := newAdm(t)
	u := makeAdmin(t, uniqueEmail("fblim"), adminPass)
	tok, _ := e.login(u.Email, adminPass)
	for range 10 {
		data(t, e.do(http.MethodPost, "/feedback", tok, feedbackBody("other", "Merhaba")), http.StatusOK)
	}
	errCode(t, e.do(http.MethodPost, "/feedback", tok, feedbackBody("other", "Merhaba")), http.StatusTooManyRequests, "rate_limited")

	// Bekleyen 500'e ulaşınca başka hesap da yazamaz.
	require.NoError(t, testDB.Exec(`INSERT INTO feedback_messages (user_id, kind, message, page, app_version, device, error, created_at)
SELECT ?, 'other', 'x', '/', '', '', '', now() FROM generate_series(1, 490)`, u.ID).Error)
	v := makeAdmin(t, uniqueEmail("fbcap"), adminPass)
	vTok, _ := e.login(v.Email, adminPass)
	errCode(t, e.do(http.MethodPost, "/feedback", vTok, feedbackBody("bug", "Dolu")), http.StatusTooManyRequests, "rate_limited")
}

func TestFeedbackOwnerOnly(t *testing.T) {
	clearFeedback(t)
	e := newAdm(t)
	e.owner()
	u := makeAdmin(t, uniqueEmail("fbown"), adminPass)
	tok, _ := e.login(u.Email, adminPass)
	data(t, e.do(http.MethodPost, "/feedback", tok, feedbackBody("bug", "Benim")), http.StatusOK)
	var m models.FeedbackMessage
	require.NoError(t, testDB.First(&m, "user_id = ?", u.ID).Error)
	path := "/admin/feedback/" + m.ID.String()
	errCode(t, e.do(http.MethodGet, "/admin/feedback", tok, nil), http.StatusNotFound, "not_found")
	errCode(t, e.do(http.MethodPost, path+"/resolve", tok, nil), http.StatusNotFound, "not_found")
	errCode(t, e.do(http.MethodDelete, path, tok, nil), http.StatusNotFound, "not_found")
	require.NoError(t, testDB.First(&m, "id = ? AND resolved_at IS NULL", m.ID).Error)
}

// TestFeedbackFromHost host oturumundan yazılan mesajın oyunun sahibine bağlandığını doğrular.
func TestFeedbackFromHost(t *testing.T) {
	clearFeedback(t)
	rw := buildRich(t, worldCfg{})
	body := `{"kind":"idea","message":"Oyun güzeldi","page":"/host/oyun","version":"1","error":""}`
	rec := rw.call(http.MethodPost, "/host/feedback", rw.hostLogin(), body)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	var m models.FeedbackMessage
	require.NoError(t, testDB.First(&m).Error)
	assert.Equal(t, testOwner, m.UserID)
	assert.Equal(t, "Oyun güzeldi", m.Message)
}

func TestFeedbackLogsLeakNothing(t *testing.T) {
	clearFeedback(t)
	buf := &syncBuffer{}
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(prev) })
	e := newAdm(t)
	u := makeAdmin(t, uniqueEmail("fblog"), adminPass)
	tok, _ := e.login(u.Email, adminPass)
	body := feedbackBody("bug", "GIZLI-METIN-42")
	body["error"] = "GIZLI-HATA-42"
	data(t, e.do(http.MethodPost, "/feedback", tok, body), http.StatusOK)
	require.Contains(t, buf.String(), `"msg":"request"`)
	assert.NotContains(t, buf.String(), "GIZLI")
}
