package controllers_test

import (
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"slices"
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

// makeOwner yeni bir hesap açar ve site sahibi işaretini ona taşır (işaret şemada tektir).
func makeOwner(t *testing.T) models.User {
	t.Helper()
	u := makeAdmin(t, uniqueEmail("owner"), adminPass)
	require.NoError(t, services.NewAccounts(repository.New(testDB), nil).SetOwner(t.Context(), u.ID))
	return u
}

func (e *admEnv) owner() (models.User, string) {
	e.t.Helper()
	u := makeOwner(e.t)
	tok, _ := e.login(u.Email, adminPass)
	return u, tok
}

// panel site sahibi olarak şifreli bir işlem yapar; dakikada 5 sınırına takılmamak için saati ilerletir.
func (e *admEnv) panel(tok, path string, extra obj) *httptest.ResponseRecorder {
	e.t.Helper()
	e.clock.Advance(13 * time.Second)
	body := obj{"current_password": adminPass}
	for k, v := range extra {
		body[k] = v
	}
	return e.do(http.MethodPost, "/admin/accounts"+path, tok, body)
}

// linkOf yanıttaki adresin # parçasındaki kodu döner.
func linkOf(t *testing.T, d obj) string {
	t.Helper()
	page, code, ok := strings.Cut(d["url"].(string), "#t=")
	require.True(t, ok)
	require.Equal(t, "https://sorla.test/set-password", page)
	require.NotEmpty(t, code)
	return code
}

func (e *admEnv) use(code, password string) *httptest.ResponseRecorder {
	e.t.Helper()
	e.clock.Advance(7 * time.Second)
	return e.do(http.MethodPost, "/auth/password-link", "", obj{"token": code, "password": password})
}

func (e *admEnv) account(tok string, id string) obj {
	e.t.Helper()
	list, _ := decode(e.t, e.do(http.MethodGet, "/admin/accounts", tok, nil))["data"].([]any)
	for _, a := range list {
		if a.(obj)["id"] == id {
			return a.(obj)
		}
	}
	e.t.Fatalf("hesap listede yok: %s", id)
	return nil
}

func TestPanelAccountLifecycle(t *testing.T) {
	e := newAdm(t)
	owner, tok := e.owner()
	me := data(t, e.do(http.MethodGet, "/me", tok, nil), http.StatusOK)
	assert.Equal(t, true, me["is_platform_owner"])
	email, pw := uniqueEmail("okul"), "okulun-kendi-sifresi"

	errCode(t, e.do(http.MethodPost, "/admin/accounts", tok, obj{"email": email, "name": "Okul"}), http.StatusBadRequest, "validation_failed")
	errCode(t, e.panel(tok, "", obj{"email": email, "name": "Okul", "current_password": "yanlis"}), http.StatusBadRequest, "wrong_password")
	errCode(t, e.panel(tok, "", obj{"email": "bozuk", "name": "Okul"}), http.StatusBadRequest, "invalid_email")
	errCode(t, e.panel(tok, "", obj{"email": email, "name": " "}), http.StatusBadRequest, "invalid_name")
	created := data(t, e.panel(tok, "", obj{"email": " " + strings.ToUpper(email), "name": "Okul"}), http.StatusCreated)
	id, first := created["account_id"].(string), linkOf(t, created)
	errCode(t, e.panel(tok, "", obj{"email": email, "name": "Okul"}), http.StatusConflict, "email_taken")
	assert.Equal(t, "password_pending", e.account(tok, id)["status"])
	var stored models.AccountLink
	require.NoError(t, testDB.First(&stored, "user_id = ?", id).Error)
	assert.NotContains(t, stored.LinkHash, first, "veritabanında yalnız özet durur")

	// Zayıf şifre bağlantıyı tüketmez; geçerli şifre bir kez çalışır ve oturum açmaz.
	errCode(t, e.use(first, "kisa"), http.StatusBadRequest, "weak_password")
	assert.Empty(t, data(t, e.use(first, pw), http.StatusOK))
	errCode(t, e.use(first, pw+"-2"), http.StatusUnauthorized, "invalid_ticket")
	assert.Equal(t, "active", e.account(tok, id)["status"])
	userTok, _ := e.login(email, pw)
	other := data(t, e.do(http.MethodGet, "/me", userTok, nil), http.StatusOK)
	assert.Equal(t, false, other["is_platform_owner"])

	// Sıfırlama: yeni bağlantı eskisini düşürür, eski şifre kullanılana dek çalışır, kullanılınca oturumlar kapanır.
	old := linkOf(t, data(t, e.panel(tok, "/"+id+"/password-link", nil), http.StatusCreated))
	fresh := linkOf(t, data(t, e.panel(tok, "/"+id+"/password-link", nil), http.StatusCreated))
	errCode(t, e.use(old, pw+"-2"), http.StatusUnauthorized, "invalid_ticket")
	e.login(email, pw)
	require.Equal(t, http.StatusOK, e.do(http.MethodGet, "/me", userTok, nil).Code)
	for range 5 { // giriş kilitlenir; bağlantı kilidi de kaldırır
		e.clock.Advance(7 * time.Second)
		errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": email, "password": "nope nope nope"}), http.StatusUnauthorized, "invalid_credentials")
	}
	errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": email, "password": pw}), http.StatusLocked, "account_locked")
	data(t, e.use(fresh, pw+"-2"), http.StatusOK)
	errCode(t, e.do(http.MethodGet, "/me", userTok, nil), http.StatusUnauthorized, "unauthorized")
	userTok, _ = e.login(email, pw+"-2")

	// Şifre stüdyodan değişince bekleyen bağlantı düşer.
	pending := linkOf(t, data(t, e.panel(tok, "/"+id+"/password-link", nil), http.StatusCreated))
	data(t, e.do(http.MethodPut, "/me/password", userTok, obj{"current_password": pw + "-2", "new_password": pw + "-3"}), http.StatusOK)
	errCode(t, e.use(pending, pw+"-4"), http.StatusUnauthorized, "invalid_ticket")

	// Süresi dolmuş.
	expired := linkOf(t, data(t, e.panel(tok, "/"+id+"/password-link", nil), http.StatusCreated))
	e.clock.Advance(48 * time.Hour)
	errCode(t, e.use(expired, pw+"-4"), http.StatusUnauthorized, "invalid_ticket")
	tok, _ = e.login(owner.Email, adminPass)

	// Dondurma bağlantıyı düşürür; donmuş hesaba bağlantı üretilmez, açılınca eski bağlantı geri gelmez.
	frozen := linkOf(t, data(t, e.panel(tok, "/"+id+"/password-link", nil), http.StatusCreated))
	data(t, e.panel(tok, "/"+id+"/disable", nil), http.StatusOK)
	assert.Equal(t, "disabled", e.account(tok, id)["status"])
	errCode(t, e.use(frozen, pw+"-4"), http.StatusUnauthorized, "invalid_ticket")
	errCode(t, e.panel(tok, "/"+id+"/password-link", nil), http.StatusConflict, "account_frozen")
	data(t, e.panel(tok, "/"+id+"/enable", nil), http.StatusOK)
	errCode(t, e.use(frozen, pw+"-4"), http.StatusUnauthorized, "invalid_ticket")
	e.login(email, pw+"-3")

	// Kendini donduramaz; olmayan hesap 404.
	errCode(t, e.panel(tok, "/"+owner.ID.String()+"/disable", nil), http.StatusConflict, "own_account")
	require.Equal(t, http.StatusOK, e.do(http.MethodGet, "/me", tok, nil).Code)
	errCode(t, e.panel(tok, "/"+uuid.NewString()+"/disable", nil), http.StatusNotFound, "not_found")
	errCode(t, e.panel(tok, "/bozuk/disable", nil), http.StatusNotFound, "not_found")

	var got []string
	events, _ := decode(t, e.do(http.MethodGet, "/admin/events", tok, nil))["data"].([]any)
	require.LessOrEqual(t, len(events), 50)
	for _, ev := range events {
		if m := ev.(obj); m["account_email"] == email {
			got = append(got, m["source"].(string)+" "+m["action"].(string))
		}
	}
	link := "panel password_link_created"
	assert.Equal(t, []string{"panel account_enabled", "panel account_disabled", link, link, link, "link password_set", link, link,
		"link password_set", "panel account_created"}, got, "yeniden eskiye")
}

// Aynı bağlantı aynı anda kullanılınca yalnız biri kazanır ve geçerli şifre onunkidir.
func TestPasswordLinkConcurrentUse(t *testing.T) {
	ctx := t.Context()
	accounts := services.NewAccounts(repository.New(testDB), nil)
	owner := makeOwner(t)
	u, link, err := accounts.CreateWithLink(ctx, services.PanelActor(owner.ID), services.NewAccount{Email: uniqueEmail("race"), Name: "Okul"})
	require.NoError(t, err)
	errs := make([]error, 6)
	pass := func(i int) string { return "yaris-sifresi-" + string(rune('a'+i)) }
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() { _, errs[i] = accounts.UseLink(ctx, link.Token, pass(i)) })
	}
	wg.Wait()
	winner := -1
	for i, err := range errs {
		if err == nil {
			require.Equal(t, -1, winner, "bağlantı iki kez kullanıldı")
			winner = i
			continue
		}
		require.ErrorIs(t, err, services.ErrInvalidTicket)
	}
	require.NotEqual(t, -1, winner)
	_, err = newAuthSvc(t, nil).Login(ctx, u.Email, pass(winner))
	require.NoError(t, err)
}

// Hesap satırındaki sayılar ve açık oyun sayısı hesaba özeldir; oyun içeriği yanıta girmez.
func TestPanelListCounts(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	owner := makeOwner(t)
	res, err := rw.auth.Login(t.Context(), owner.Email, adminPass)
	require.NoError(t, err)
	rec := rw.call(http.MethodGet, "/admin/accounts", res.Token, nil)
	var found, empty obj
	for _, a := range decode(t, rec)["data"].([]any) {
		switch a.(obj)["id"] {
		case testOwner.String():
			found = a.(obj)
		case owner.ID.String():
			empty = a.(obj)
		}
	}
	var want struct{ Quizzes, Games, Bytes float64 }
	require.NoError(t, testDB.Raw(`SELECT (SELECT count(*) FROM quizzes WHERE owner_id = @o) AS quizzes,
(SELECT coalesce(sum(size_bytes),0) FROM media_assets WHERE owner_id = @o) AS bytes,
(SELECT count(*) FROM games g WHERE g.status = 'open' AND (g.quiz_id IN (SELECT id FROM quizzes WHERE owner_id = @o)
  OR g.competition_id IN (SELECT id FROM competitions WHERE owner_id = @o))) AS games`, obj{"o": testOwner}).Scan(&want).Error)
	assert.Positive(t, want.Games)
	assert.Equal(t, want.Quizzes, found["quiz_count"])
	assert.Equal(t, want.Bytes, found["media_bytes"])
	assert.Equal(t, want.Games, found["open_game_count"])
	assert.Zero(t, empty["quiz_count"])
	assert.Zero(t, empty["open_game_count"])
	assert.NotContains(t, rec.Body.String(), rw.quiz.Title["tr"])
}

func TestPanelRateLimits(t *testing.T) {
	e := newAdm(t)
	_, tok := e.owner()
	path := "/admin/accounts/" + uuid.NewString() + "/disable"
	// Şifre denemesi, şifre değiştirmeyle aynı sayaçtadır: 3 + 2 istekten sonra 429.
	for range 3 {
		errCode(t, e.do(http.MethodPost, path, tok, obj{"current_password": "yanlis"}), http.StatusBadRequest, "wrong_password")
	}
	for range 2 {
		errCode(t, e.do(http.MethodPut, "/me/password", tok, obj{"current_password": "yanlis", "new_password": "yeterince-uzun"}), http.StatusBadRequest, "wrong_password")
	}
	errCode(t, e.do(http.MethodPost, path, tok, obj{"current_password": adminPass}), http.StatusTooManyRequests, "rate_limited")

	body := obj{"token": "stk_yok", "password": "yeterince-uzun"}
	for range 10 {
		errCode(t, e.do(http.MethodPost, "/auth/password-link", "", body), http.StatusUnauthorized, "invalid_ticket")
	}
	errCode(t, e.do(http.MethodPost, "/auth/password-link", "", body), http.StatusTooManyRequests, "rate_limited")
}

func TestPanelLogsLeakNothing(t *testing.T) {
	buf := &syncBuffer{}
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(prev) })
	e := newAdm(t)
	_, tok := e.owner()
	const pw = "log-test-LINK-pass-1"
	created := data(t, e.panel(tok, "", obj{"email": uniqueEmail("log"), "name": "Okul"}), http.StatusCreated)
	first := linkOf(t, created)
	second := linkOf(t, data(t, e.panel(tok, "/"+created["account_id"].(string)+"/password-link", nil), http.StatusCreated))
	errCode(t, e.use(first, pw), http.StatusUnauthorized, "invalid_ticket")
	errCode(t, e.do(http.MethodPost, "/auth/password-link", "", `{"token":"`+second+`","password":"`+pw), http.StatusBadRequest, "validation_failed")
	data(t, e.use(second, pw), http.StatusOK)

	logs := buf.String()
	require.Contains(t, logs, "/auth/password-link", "istek logu yakalanmadı")
	for _, hit := range containsAny(logs, []string{first, second, "stk_", pw, adminPass, tok, "$2a$"}) {
		t.Errorf("log çıktısında yasak değer: %q", hit)
	}
	var row string
	require.NoError(t, testDB.Raw(`SELECT string_agg(e::text, ' ') FROM platform_events e`).Scan(&row).Error)
	assert.Empty(t, containsAny(row, []string{first, second, pw, "stk_"}))
}

// Canlı oyun satırı yalnız izinli alanları taşır: quiz ve etap adı, soru, sonuç, grup adı ve PIN girmez.
func TestPanelLiveGamesLeakNothing(t *testing.T) {
	owner := makeOwner(t)
	for _, mode := range []string{models.JoinTeams, models.JoinOpen} {
		rw := buildRich(t, worldCfg{joinMode: mode})
		title, stage := "QUIZ-ADI-"+randHex(6), "ETAP-ADI-"+randHex(6)
		require.NoError(t, testDB.Model(&rw.gm).Update("title", models.LocalizedText{"tr": title}).Error)
		require.NoError(t, testDB.Model(&rw.stage).Update("title", models.LocalizedText{"tr": stage}).Error)
		g := rw.session(rw.clients().host)
		g.act("show_question", nil)
		res, err := rw.auth.Login(t.Context(), owner.Email, adminPass)
		require.NoError(t, err)
		rec := rw.call(http.MethodGet, "/admin/games", res.Token, nil)
		require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())

		var row obj
		for _, x := range decode(t, rec)["data"].([]any) {
			if x.(obj)["id"] == rw.gm.ID.String() {
				row = x.(obj)
			}
		}
		require.NotNil(t, row, "açık oyun listede yok")
		var keys []string
		for k, v := range row {
			keys = append(keys, k)
			if rw.gm.PIN != nil {
				assert.NotEqual(t, *rw.gm.PIN, fmt.Sprint(v), k)
			}
		}
		assert.ElementsMatch(t, []string{"id", "account_name", "started_at", "playing", "status", "stage", "stage_count", "question",
			"question_count", "tiebreak", "team_count", "last_activity_at", "host_connected"}, keys)
		assert.Equal(t, []any{models.StatusQuestionShown, 1.0, 1.0, 1.0, 3.0, true},
			[]any{row["status"], row["stage"], row["stage_count"], row["question"], row["question_count"], row["playing"]})

		forbidden := []string{title, stage}
		for _, q := range rw.qs {
			forbidden = slices.Concat(forbidden, rw.texts[q.ID], rw.secret[q.ID], rw.optIDs[q.ID], rw.urls[q.ID])
		}
		assert.Empty(t, containsAny(rec.Body.String(), append(forbidden, rw.codes...)))
	}
}
