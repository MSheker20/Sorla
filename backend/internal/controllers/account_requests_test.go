package controllers_test

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func clearRequests(t *testing.T) {
	t.Helper()
	wipe := func() { require.NoError(t, testDB.Exec(`DELETE FROM account_requests`).Error) }
	wipe()
	t.Cleanup(wipe)
}

func requestBody(email string) obj {
	return obj{"name": "Deniz Okulu", "email": email, "place": "school", "note": "Merhaba\nbiz bir okuluz", "locale": "tr"}
}

// ask istek gönderir; IP sınırına takılmamak için saati ilerletir.
func (e *admEnv) ask(body any) *httptest.ResponseRecorder {
	e.t.Helper()
	e.clock.Advance(13 * time.Minute)
	return e.do(http.MethodPost, "/auth/account-request", "", body)
}

func (e *admEnv) requests(tok string) []obj {
	e.t.Helper()
	rec := e.do(http.MethodGet, "/admin/account-requests", tok, nil)
	require.Equal(e.t, http.StatusOK, rec.Code, rec.Body.String())
	list, ok := decode(e.t, rec)["data"].([]any)
	require.True(e.t, ok, "liste boşken de dizi olmalı")
	out := make([]obj, 0, len(list))
	for _, x := range list {
		out = append(out, x.(obj))
	}
	return out
}

func (e *admEnv) decide(tok, id, action string, body any) *httptest.ResponseRecorder {
	e.t.Helper()
	e.clock.Advance(13 * time.Second)
	return e.do(http.MethodPost, "/admin/account-requests/"+id+"/"+action, tok, body)
}

func requestNotices(t *testing.T, user uuid.UUID) []models.AccountNotification {
	t.Helper()
	var out []models.AccountNotification
	require.NoError(t, testDB.Order("id").Find(&out, "user_id = ? AND kind = 'account_requested'", user).Error)
	return out
}

// Yanıt her durumda aynıdır: yeni istek, yinelenen istek ve hesabı olan e-posta ayırt edilemez.
func TestAccountRequestSubmit(t *testing.T) {
	clearRequests(t)
	e := newAdm(t)
	owner := makeOwner(t)
	taken := makeAdmin(t, uniqueEmail("var"), adminPass)
	email := uniqueEmail("istek")

	first := e.ask(requestBody(" " + strings.ToUpper(email) + " "))
	assert.Empty(t, data(t, first, http.StatusOK))
	assert.Equal(t, "no-store", first.Header().Get("Cache-Control"))
	again := requestBody(email)
	again["name"], again["note"] = "Başka Ad", "değişti"
	for _, body := range []obj{again, requestBody(taken.Email)} {
		rec := e.ask(body)
		assert.Equal(t, first.Code, rec.Code)
		assert.Equal(t, first.Body.String(), rec.Body.String())
		assert.Equal(t, first.Header().Values("Cache-Control"), rec.Header().Values("Cache-Control"))
	}

	notices := requestNotices(t, owner.ID)
	tok, _ := e.login(owner.Email, adminPass)
	list := e.requests(tok)
	require.Len(t, list, 2, "ilk istek korunur, yinelenen yazılmaz")
	require.Len(t, notices, 2)
	for i, want := range []struct {
		email string
		taken bool
	}{{email, false}, {taken.Email, true}} {
		got := list[i]
		assert.NotEmpty(t, got["created_at"])
		assert.JSONEq(t, `{"request_id":"`+got["id"].(string)+`"}`, string(notices[i].Data), "bildirimde kişisel bilgi yoktur")
		delete(got, "id")
		delete(got, "created_at")
		assert.Equal(t, obj{"name": "Deniz Okulu", "email": want.email, "place": "school", "note": "Merhaba\nbiz bir okuluz",
			"locale": "tr", "email_taken": want.taken}, got)
	}
}

func TestAccountRequestValidation(t *testing.T) {
	clearRequests(t)
	e := newAdm(t)
	for name, change := range map[string]obj{
		"e-posta bozuk": {"email": "bozuk"}, "e-posta boş": {"email": ""},
		"e-posta uzun": {"email": strings.Repeat("a", 250) + "@x.test"},
		"ad boş":       {"name": "  "}, "ad uzun": {"name": strings.Repeat("ş", 81)}, "ad NUL": {"name": "a\x00b"},
		"yer bilinmiyor": {"place": "company"}, "yer boş": {"place": ""},
		"dil bilinmiyor": {"locale": "de"}, "dil boş": {"locale": ""},
		"not uzun": {"note": strings.Repeat("ş", 501)}, "not NUL": {"note": "a\x00b"}, "bilinmeyen alan": {"plan": "trusted"},
	} {
		body := requestBody(uniqueEmail("v"))
		for k, v := range change {
			body[k] = v
		}
		rec := e.ask(body)
		assert.Equal(t, http.StatusBadRequest, rec.Code, name)
		code := "validation_failed"
		switch name {
		case "e-posta bozuk", "e-posta boş", "e-posta uzun":
			code = "invalid_email"
		case "ad boş", "ad uzun":
			code = "invalid_name"
		}
		assert.JSONEq(t, `{"success":false,"error":"`+code+`"}`, rec.Body.String(), name)
	}
	var n int64
	require.NoError(t, testDB.Model(&models.AccountRequest{}).Count(&n).Error)
	assert.Zero(t, n)

	long := requestBody(uniqueEmail("uzun"))
	long["note"], long["place"], long["locale"] = strings.Repeat("ş", 500), "personal", "en"
	data(t, e.ask(long), http.StatusOK)
	bare := requestBody(uniqueEmail("notsuz"))
	delete(bare, "note")
	data(t, e.ask(bare), http.StatusOK)
}

// Site sahibi yoksa istek yine saklanır, bildirim sessizce atlanır.
func TestAccountRequestWithoutOwner(t *testing.T) {
	clearRequests(t)
	e := newAdm(t)
	require.NoError(t, testDB.Exec(`UPDATE users SET is_platform_owner = false WHERE is_platform_owner`).Error)
	var before, after int64
	count := func(n *int64) {
		require.NoError(t, testDB.Model(&models.AccountNotification{}).Where("kind = 'account_requested'").Count(n).Error)
	}
	count(&before)
	data(t, e.ask(requestBody(uniqueEmail("sahipsiz"))), http.StatusOK)
	count(&after)
	assert.Equal(t, before, after)
	_, tok := e.owner()
	assert.Len(t, e.requests(tok), 1)
}

func TestAccountRequestRateLimit(t *testing.T) {
	clearRequests(t)
	e := newAdm(t)
	send := func() *httptest.ResponseRecorder {
		return e.do(http.MethodPost, "/auth/account-request", "", requestBody(uniqueEmail("hiz")))
	}
	for range 5 {
		data(t, send(), http.StatusOK)
	}
	errCode(t, send(), http.StatusTooManyRequests, "rate_limited")
	// Boş duran kova dolmadan silinip sınırı sıfırlamaz: 11 dakikada bir hak bile dolmaz.
	e.clock.Advance(11 * time.Minute)
	errCode(t, send(), http.StatusTooManyRequests, "rate_limited")
	e.clock.Advance(2 * time.Minute)
	data(t, send(), http.StatusOK)
	errCode(t, send(), http.StatusTooManyRequests, "rate_limited")
}

// Bekleyen istek 200'le sınırlıdır; doluyken bekleyen e-posta da aynı yanıtı alır. Eşzamanlı istekler sınırı aşamaz.
func TestAccountRequestCap(t *testing.T) {
	clearRequests(t)
	e := newAdm(t)
	require.NoError(t, testDB.Exec(`INSERT INTO account_requests (name, email, place, note, locale, created_at)
SELECT 'X', 'dolu-' || i || '@example.test', 'club', '', 'tr', now() FROM generate_series(1, 198) i`).Error)
	accounts := services.NewAccounts(repository.New(testDB), nil)
	errs := make([]error, 6)
	var wg sync.WaitGroup
	for i := range errs {
		email := uniqueEmail("yaris")
		wg.Go(func() {
			errs[i] = accounts.RequestAccount(context.Background(), services.AccountRequestInput{Name: "X", Email: email, Place: "club", Locale: "tr"})
		})
	}
	wg.Wait()
	ok := 0
	for _, err := range errs {
		if err == nil {
			ok++
			continue
		}
		require.ErrorIs(t, err, services.ErrTooManyRequests)
	}
	assert.Equal(t, 2, ok)
	for _, email := range []string{uniqueEmail("fazla"), "dolu-1@example.test"} {
		rec := e.ask(requestBody(email))
		errCode(t, rec, http.StatusTooManyRequests, "rate_limited")
		assert.NotEmpty(t, rec.Header().Get("Retry-After"))
	}
	var n int64
	require.NoError(t, testDB.Model(&models.AccountRequest{}).Count(&n).Error)
	assert.EqualValues(t, 200, n)
}

func TestAccountRequestOwnerOnly(t *testing.T) {
	clearRequests(t)
	e := newAdm(t)
	data(t, e.ask(requestBody(uniqueEmail("yetki"))), http.StatusOK)
	_, tok := e.owner()
	id := e.requests(tok)[0]["id"].(string)
	plain, mod := makeAdmin(t, uniqueEmail("duz"), adminPass), makeAdmin(t, uniqueEmail("mod"), adminPass)
	require.NoError(t, testDB.Model(&mod).Update("duty", models.DutyModerator).Error)
	for _, u := range []models.User{plain, mod} {
		other, _ := e.login(u.Email, adminPass)
		errCode(t, e.do(http.MethodGet, "/admin/account-requests", other, nil), http.StatusNotFound, "not_found")
		errCode(t, e.decide(other, id, "approve", obj{"current_password": adminPass}), http.StatusNotFound, "not_found")
		errCode(t, e.decide(other, id, "reject", nil), http.StatusNotFound, "not_found")
	}
	errCode(t, e.do(http.MethodGet, "/admin/account-requests", "", nil), http.StatusUnauthorized, "unauthorized")
	assert.Len(t, e.requests(tok), 1)
}

func TestAccountRequestApprove(t *testing.T) {
	clearRequests(t)
	e := newAdm(t)
	owner, tok := e.owner()
	email := uniqueEmail("onay")
	body := requestBody(email)
	body["locale"] = "en"
	data(t, e.ask(body), http.StatusOK)
	id := e.requests(tok)[0]["id"].(string)

	errCode(t, e.decide(tok, id, "approve", nil), http.StatusBadRequest, "validation_failed")
	errCode(t, e.decide(tok, id, "approve", obj{"current_password": "yanlis"}), http.StatusBadRequest, "wrong_password")
	require.Len(t, e.requests(tok), 1)
	created := data(t, e.decide(tok, id, "approve", obj{"current_password": adminPass}), http.StatusCreated)
	sample := data(t, e.panel(tok, "", obj{"email": uniqueEmail("ornek"), "name": "Okul"}), http.StatusCreated)
	assert.Len(t, created, len(sample))
	for k := range sample {
		assert.Contains(t, created, k, "yanıt POST /admin/accounts ile aynı biçimdedir")
	}
	assert.Empty(t, e.requests(tok), "istek silinir")
	errCode(t, e.decide(tok, id, "approve", obj{"current_password": adminPass}), http.StatusNotFound, "not_found")

	var u models.User
	require.NoError(t, testDB.First(&u, "id = ?", created["account_id"]).Error)
	require.NotNil(t, u.UILocale)
	assert.Equal(t, []any{email, "Deniz Okulu", "en", true}, []any{u.Email, u.Name, *u.UILocale, u.PasswordPending})
	var ev models.PlatformEvent
	require.NoError(t, testDB.First(&ev, "account_id = ?", u.ID).Error)
	assert.Equal(t, []any{models.PlatformAccountCreated, owner.ID}, []any{ev.Action, *ev.ActorID})
	data(t, e.use(linkOf(t, created), "okulun-kendi-sifresi"), http.StatusOK)
	e.login(email, "okulun-kendi-sifresi")

	errCode(t, e.decide(tok, uuid.NewString(), "approve", obj{"current_password": adminPass}), http.StatusNotFound, "not_found")
	errCode(t, e.decide(tok, "bozuk", "approve", obj{"current_password": adminPass}), http.StatusNotFound, "not_found")
}

func TestAccountRequestApproveTakenEmail(t *testing.T) {
	clearRequests(t)
	e := newAdm(t)
	_, tok := e.owner()
	taken := makeAdmin(t, uniqueEmail("dolu"), adminPass)
	data(t, e.ask(requestBody(taken.Email)), http.StatusOK)
	id := e.requests(tok)[0]["id"].(string)
	errCode(t, e.decide(tok, id, "approve", obj{"current_password": adminPass}), http.StatusConflict, "email_taken")
	assert.Len(t, e.requests(tok), 1, "istek yerinde kalır")
}

// Aynı istek aynı anda onaylanınca hesap bir kez açılır; öbürleri ErrNotFound alır.
func TestAccountRequestConcurrentApprove(t *testing.T) {
	clearRequests(t)
	ctx := t.Context()
	accounts := services.NewAccounts(repository.New(testDB), nil)
	owner := makeOwner(t)
	email := uniqueEmail("esonay")
	require.NoError(t, accounts.RequestAccount(ctx, services.AccountRequestInput{Name: "Okul", Email: email, Place: "school", Locale: "tr"}))
	list, err := accounts.AccountRequests(ctx)
	require.NoError(t, err)
	require.Len(t, list, 1)
	errs := make([]error, 6)
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() { _, _, errs[i] = accounts.ApproveRequest(ctx, services.PanelActor(owner.ID), list[0].ID) })
	}
	wg.Wait()
	won := 0
	for _, err := range errs {
		if err == nil {
			won++
			continue
		}
		require.ErrorIs(t, err, services.ErrNotFound)
	}
	assert.Equal(t, 1, won)
	var n int64
	require.NoError(t, testDB.Model(&models.User{}).Where("email = ?", email).Count(&n).Error)
	assert.EqualValues(t, 1, n)
}

func TestAccountRequestReject(t *testing.T) {
	clearRequests(t)
	e := newAdm(t)
	_, tok := e.owner()
	email := uniqueEmail("ret")
	data(t, e.ask(requestBody(email)), http.StatusOK)
	id := e.requests(tok)[0]["id"].(string)
	assert.Empty(t, data(t, e.decide(tok, id, "reject", nil), http.StatusOK))
	assert.Empty(t, e.requests(tok))
	errCode(t, e.decide(tok, id, "reject", nil), http.StatusNotFound, "not_found")
	errCode(t, e.decide(tok, "bozuk", "reject", nil), http.StatusNotFound, "not_found")
	var n int64
	require.NoError(t, testDB.Model(&models.User{}).Where("email = ?", email).Count(&n).Error)
	assert.Zero(t, n)
	data(t, e.ask(requestBody(email)), http.StatusOK) // reddedilen kişi yeniden isteyebilir
	assert.Len(t, e.requests(tok), 1)
}

func TestAccountRequestLogsLeakNothing(t *testing.T) {
	clearRequests(t)
	buf := &syncBuffer{}
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(prev) })
	e := newAdm(t)
	_, tok := e.owner()
	taken := makeAdmin(t, uniqueEmail("logdolu"), adminPass)
	email, name, note := uniqueEmail("logistek"), "AD-"+randHex(8), "NOT-"+randHex(8)
	for _, mail := range []string{email, email, taken.Email, "bozuk-" + email + "@"} {
		e.ask(obj{"name": name, "email": mail, "place": "club", "note": note, "locale": "tr"})
	}
	list := e.requests(tok)
	require.Len(t, list, 2)
	created := data(t, e.decide(tok, list[0]["id"].(string), "approve", obj{"current_password": adminPass}), http.StatusCreated)
	errCode(t, e.decide(tok, list[1]["id"].(string), "approve", obj{"current_password": adminPass}), http.StatusConflict, "email_taken")
	data(t, e.decide(tok, list[1]["id"].(string), "reject", nil), http.StatusOK)

	logs := buf.String()
	require.Contains(t, logs, "/auth/account-request", "istek logu yakalanmadı")
	assert.Empty(t, containsAny(logs, []string{email, taken.Email, name, note, linkOf(t, created)}))
	var rows []json.RawMessage
	require.NoError(t, testDB.Raw(`SELECT detail FROM platform_events WHERE account_id = ? AND detail IS NOT NULL`, created["account_id"]).Scan(&rows).Error)
	assert.Empty(t, rows)
}
