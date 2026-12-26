package controllers_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func (e *admEnv) eventsOf(tok, email string) []string {
	e.t.Helper()
	var got []string
	events, _ := decode(e.t, e.do(http.MethodGet, "/admin/events", tok, nil))["data"].([]any)
	for _, ev := range events {
		if m := ev.(obj); m["account_email"] == email {
			got = append(got, m["source"].(string)+" "+m["action"].(string))
		}
	}
	return got
}

// detailsOf hesabın işlem ayrıntılarıdır, yeniden eskiye.
func (e *admEnv) detailsOf(tok, email string) []any {
	e.t.Helper()
	var got []any
	events, _ := decode(e.t, e.do(http.MethodGet, "/admin/events", tok, nil))["data"].([]any)
	for _, ev := range events {
		if m := ev.(obj); m["account_email"] == email {
			require.Contains(e.t, m, "detail")
			got = append(got, m["detail"])
		}
	}
	return got
}

func (e *admEnv) bell(tok, query string) obj {
	e.t.Helper()
	return data(e.t, e.do(http.MethodGet, "/me/notifications"+query, tok, nil), http.StatusOK)
}

func TestAccountPlanDutyAndOverrides(t *testing.T) {
	e := newAdm(t)
	owner, tok := e.owner()
	u := makeAdmin(t, uniqueEmail("plan"), adminPass)
	userTok, _ := e.login(u.Email, adminPass)
	path := "/admin/accounts/" + u.ID.String()
	caps := func() obj {
		t.Helper()
		me := data(t, e.do(http.MethodGet, "/me", userTok, nil), http.StatusOK)
		assert.Equal(t, me["capabilities"], e.account(tok, u.ID.String())["capabilities"], "liste ve /me aynı hesaptır")
		return me["capabilities"].(obj)
	}
	standard := obj{"explore": true, "share": true, "media_quota_mb": 500.0, "open_games": nil, "teams_per_game": 100.0}
	me := data(t, e.do(http.MethodGet, "/me", userTok, nil), http.StatusOK)
	assert.Equal(t, []any{"member", "standard"}, []any{me["duty"], me["plan"]})
	assert.Equal(t, standard, caps())

	// Site sahibi olmayan hiçbirini yapamaz; kendi hesabında da.
	for _, r := range []struct{ method, path string }{{http.MethodPatch, path}, {http.MethodPut, path + "/overrides/share"},
		{http.MethodDelete, path + "/overrides/share?kind=permanent"}} {
		errCode(t, e.do(r.method, r.path, userTok, obj{"plan": "institution"}), http.StatusNotFound, "not_found")
	}

	for _, body := range []any{obj{}, obj{"plan": "x"}, obj{"duty": "owner"}, obj{"plan": nil}, obj{"is_platform_owner": true},
		obj{"duty": "moderator", "is_platform_owner": true}} {
		errCode(t, e.do(http.MethodPatch, path, tok, body), http.StatusBadRequest, "validation_failed")
	}
	errCode(t, e.do(http.MethodPatch, path, tok, obj{"name": " ", "plan": "limited"}), http.StatusBadRequest, "invalid_name")
	errCode(t, e.do(http.MethodPatch, "/admin/accounts/"+uuid.NewString(), tok, obj{"plan": "limited"}), http.StatusNotFound, "not_found")
	assert.Equal(t, standard, caps(), "reddedilen istek bir şey yazmaz")

	data(t, e.do(http.MethodPatch, path, tok, obj{"name": " Yeni Okul ", "duty": "moderator", "plan": "limited"}), http.StatusOK)
	data(t, e.do(http.MethodPatch, path, tok, obj{"name": "Yeni Okul", "plan": "limited"}), http.StatusOK) // aynı değer: kayıt yok
	acc := e.account(tok, u.ID.String())
	assert.Equal(t, []any{"Yeni Okul", "moderator", "limited", []any{}}, []any{acc["name"], acc["duty"], acc["plan"], acc["overrides"]})
	limited := obj{"explore": true, "share": false, "media_quota_mb": 500.0, "open_games": 1.0, "teams_per_game": 20.0}
	assert.Equal(t, limited, caps())
	// Moderatör yönetim uçlarına erişemez.
	errCode(t, e.do(http.MethodGet, "/admin/accounts", userTok, nil), http.StatusNotFound, "not_found")

	put := func(capability string, body obj) { // geçerli istisna
		t.Helper()
		data(t, e.do(http.MethodPut, path+"/overrides/"+capability, tok, body), http.StatusOK)
	}
	for capability, body := range map[string]obj{
		"share": {"value": 2}, "explore": {"value": nil}, "open_games": {}, "teams_per_game": {"value": 101}, "media_quota_mb": {"value": -1}, "x": {"value": 1},
	} {
		errCode(t, e.do(http.MethodPut, path+"/overrides/"+capability, tok, body), http.StatusBadRequest, "validation_failed")
	}
	for _, body := range []obj{{"value": 1, "expires_in_days": 0}, {"value": 1, "expires_in_days": 366}, {"value": 1, "reason": strings.Repeat("ş", 201)}} {
		errCode(t, e.do(http.MethodPut, path+"/overrides/share", tok, body), http.StatusBadRequest, "validation_failed")
	}
	errCode(t, e.do(http.MethodDelete, path+"/overrides/share", tok, nil), http.StatusBadRequest, "validation_failed")

	put("open_games", obj{"value": 3})
	put("open_games", obj{"value": nil}) // öncekinin yerine geçer
	put("open_games", obj{"value": 0, "expires_in_days": 7, "reason": " Çok oyun "})
	put("share", obj{"value": 1, "expires_in_days": 1})
	assert.Equal(t, []any{0.0, true}, []any{caps()["open_games"], caps()["share"]})
	list := e.account(tok, u.ID.String())["overrides"].([]any)
	require.Len(t, list, 3)
	assert.Equal(t, "Çok oyun", list[1].(obj)["reason"])
	require.NoError(t, testDB.Create(&models.MediaAsset{Kind: "image", Mime: "image/png", StorageKey: uuid.NewString(), SizeBytes: 1234,
		SHA256: strings.Repeat("0", 64), OriginalName: "x", OwnerID: &u.ID}).Error)
	me = data(t, e.do(http.MethodGet, "/me", userTok, nil), http.StatusOK)
	assert.Equal(t, 1234.0, me["media_bytes"])
	assert.Equal(t, e.account(tok, u.ID.String())["media_bytes"], me["media_bytes"])
	own := me["overrides"].([]any)
	require.Len(t, own, 3)
	assert.Equal(t, obj{"capability": "open_games", "value": 0.0, "expires_at": list[1].(obj)["expires_at"], "reason": "Çok oyun"}, own[1], "işlemi yapan dönmez")
	assert.Contains(t, own[0], "reason")
	assert.Nil(t, own[0].(obj)["reason"])
	assert.NotNil(t, list[1].(obj)["expires_at"])

	// Süre kendiliğinden dolar: süreli kalkınca kalıcıya (sınırsız), kalıcı yoksa pakete döner.
	e.clock.Advance(24 * time.Hour)
	tok, _ = e.login(owner.Email, adminPass)
	userTok, _ = e.login(u.Email, adminPass)
	assert.Equal(t, []any{0.0, false}, []any{caps()["open_games"], caps()["share"]})
	require.Len(t, e.account(tok, u.ID.String())["overrides"], 2, "dolan istisna listelenmez")
	require.Len(t, data(t, e.do(http.MethodGet, "/me", userTok, nil), http.StatusOK)["overrides"], 2)
	data(t, e.do(http.MethodDelete, path+"/overrides/open_games?kind=temporary", tok, nil), http.StatusOK)
	data(t, e.do(http.MethodDelete, path+"/overrides/open_games?kind=temporary", tok, nil), http.StatusOK) // zaten yok: kayıt yok
	assert.Nil(t, caps()["open_games"])
	data(t, e.do(http.MethodDelete, path+"/overrides/open_games?kind=permanent", tok, nil), http.StatusOK)
	assert.Equal(t, limited, caps())

	set, removed := "panel override_set", "panel override_removed"
	assert.Equal(t, []string{removed, removed, set, set, set, set, "panel plan_changed", "panel duty_changed", "panel name_changed"}, e.eventsOf(tok, u.Email))
}

func TestRenameOwnAccount(t *testing.T) {
	e := newAdm(t)
	_, ownerTok := e.owner()
	u := makeAdmin(t, uniqueEmail("ad"), adminPass)
	tok, _ := e.login(u.Email, adminPass)
	errCode(t, e.do(http.MethodPut, "/me/name", tok, obj{"name": "  "}), http.StatusBadRequest, "invalid_name")
	errCode(t, e.do(http.MethodPut, "/me/name", tok, obj{"name": strings.Repeat("a", 81)}), http.StatusBadRequest, "invalid_name")
	errCode(t, e.do(http.MethodPut, "/me/name", tok, obj{"name": "A", "plan": "trusted"}), http.StatusBadRequest, "validation_failed")
	data(t, e.do(http.MethodPut, "/me/name", tok, obj{"name": " Kulüp "}), http.StatusOK)
	assert.Equal(t, "Kulüp", data(t, e.do(http.MethodGet, "/me", tok, nil), http.StatusOK)["name"])
	assert.Equal(t, []string{"panel own_name_changed"}, e.eventsOf(ownerTok, u.Email))
	assert.Equal(t, obj{"from": "Test", "to": "Kulüp"}, e.detailsOf(ownerTok, u.Email)[0])
	assert.Empty(t, e.bell(tok, "")["items"], "kendi değişikliği bildirilmez")
	data(t, e.do(http.MethodPut, "/me/name", tok, obj{"name": "Kulüp"}), http.StatusOK)
	errCode(t, e.do(http.MethodPut, "/me/name", tok, obj{"name": "B"}), http.StatusTooManyRequests, "rate_limited")

	// E-posta biçimli ad verilemez; öteden beri öyle olan hesap ad değişmedikçe bozulmaz.
	e.clock.Advance(time.Minute)
	path, legacy := "/admin/accounts/"+u.ID.String(), "okul@example.test"
	errCode(t, e.do(http.MethodPut, "/me/name", tok, obj{"name": "Okul " + legacy}), http.StatusBadRequest, "invalid_name")
	errCode(t, e.do(http.MethodPatch, path, ownerTok, obj{"name": legacy}), http.StatusBadRequest, "invalid_name")
	require.NoError(t, testDB.Exec(`UPDATE users SET name = ? WHERE id = ?`, legacy, u.ID).Error)
	data(t, e.do(http.MethodPatch, path, ownerTok, obj{"name": legacy, "plan": "trusted"}), http.StatusOK)
	data(t, e.do(http.MethodPut, "/me/name", tok, obj{"name": legacy}), http.StatusOK)
}

// Site sahibinin her değişikliği eski ve yeni değeriyle kayda, işlemi yapan olmadan hesabın ziline düşer.
func TestAccountNotifications(t *testing.T) {
	e := newAdm(t)
	owner, tok := e.owner()
	const ownerName = "GIZLI-SAHIP-ADI"
	data(t, e.do(http.MethodPut, "/me/name", tok, obj{"name": ownerName}), http.StatusOK)
	u, other := makeAdmin(t, uniqueEmail("zil"), adminPass), makeAdmin(t, uniqueEmail("baska"), adminPass)
	userTok, _ := e.login(u.Email, adminPass)
	otherTok, _ := e.login(other.Email, adminPass)
	path := "/admin/accounts/" + u.ID.String()
	const reason = "Çok oyun açıldı"

	assert.Equal(t, obj{"items": []any{}, "next_cursor": nil, "unread": 0.0}, e.bell(userTok, ""))
	data(t, e.do(http.MethodPatch, path, tok, obj{"name": "Okul", "duty": "moderator", "plan": "limited"}), http.StatusOK)
	data(t, e.do(http.MethodPatch, path, tok, obj{"plan": "limited"}), http.StatusOK) // değişiklik yok
	data(t, e.do(http.MethodPut, path+"/overrides/open_games", tok, obj{"value": 3, "reason": reason}), http.StatusOK)
	data(t, e.do(http.MethodPut, path+"/overrides/open_games", tok, obj{"value": nil}), http.StatusOK)
	data(t, e.do(http.MethodDelete, path+"/overrides/open_games?kind=permanent", tok, nil), http.StatusOK)
	data(t, e.do(http.MethodPut, path+"/overrides/share", tok, obj{"value": 1, "expires_in_days": 1, "reason": reason}), http.StatusOK)
	until := e.clock.Now().Add(24 * time.Hour).UTC().Format(time.RFC3339)

	three, unlimited := obj{"value": 3.0, "expires_at": nil, "reason": reason}, obj{"value": nil, "expires_at": nil, "reason": nil}
	share := obj{"value": 1.0, "expires_at": until, "reason": reason}
	change := func(capability string, from, to any) obj {
		return obj{"capability": capability, "from": from, "to": to}
	}
	kinds := []any{"override_set", "override_removed", "override_set", "override_set", "plan_changed", "duty_changed", "name_changed"}
	want := []any{change("share", nil, share), change("open_games", unlimited, nil), change("open_games", three, unlimited), change("open_games", nil, three),
		obj{"from": "standard", "to": "limited"}, obj{"from": "member", "to": "moderator"}, obj{"from": "Test", "to": "Okul"}}
	pluck := func(page obj, key string) (out []any) {
		for _, it := range page["items"].([]any) {
			out = append(out, it.(obj)[key])
		}
		return out
	}
	page := e.bell(userTok, "")
	assert.Equal(t, 7.0, page["unread"])
	assert.Equal(t, kinds, pluck(page, "kind"))
	assert.Equal(t, want, pluck(page, "data"))

	// Kayıttaki ayrıntı bildirimle aynıdır; dondurma gibi değeri olmayan işlemde ayrıntı boştur.
	events, _ := decode(t, e.do(http.MethodGet, "/admin/events", tok, nil))["data"].([]any)
	assert.Equal(t, ownerName, events[0].(obj)["actor_name"])
	details := e.detailsOf(tok, u.Email)
	require.Len(t, details, 7)
	assert.Equal(t, want[0], details[0])
	assert.Equal(t, want[2], details[2])
	data(t, e.panel(tok, "/"+u.ID.String()+"/disable", nil), http.StatusOK)
	data(t, e.panel(tok, "/"+u.ID.String()+"/enable", nil), http.StatusOK)
	assert.Nil(t, e.detailsOf(tok, u.Email)[0])
	userTok, _ = e.login(u.Email, adminPass)

	// Sayfalama ve okundu işareti; başka hesap ne görür ne işaretler.
	first := e.bell(userTok, "?limit=5")
	second := e.bell(userTok, "?limit=5&cursor="+first["next_cursor"].(string))
	assert.Equal(t, kinds, append(pluck(first, "kind"), pluck(second, "kind")...))
	assert.Nil(t, second["next_cursor"])
	for _, q := range []string{"?limit=0", "?limit=51", "?limit=x", "?cursor=x", "?cursor=-1"} {
		errCode(t, e.do(http.MethodGet, "/me/notifications"+q, userTok, nil), http.StatusBadRequest, "validation_failed")
	}
	upTo := obj{"up_to_id": pluck(first, "id")[2]}
	data(t, e.do(http.MethodPost, "/me/notifications/read", otherTok, upTo), http.StatusOK)
	assert.Empty(t, e.bell(otherTok, "")["items"])
	assert.Equal(t, 7.0, e.bell(userTok, "")["unread"])
	data(t, e.do(http.MethodPost, "/me/notifications/read", userTok, upTo), http.StatusOK)
	read := e.bell(userTok, "")
	assert.Equal(t, 2.0, read["unread"])
	assert.Nil(t, pluck(read, "read_at")[1])
	assert.NotNil(t, pluck(read, "read_at")[2])
	errCode(t, e.do(http.MethodPost, "/me/notifications/read", userTok, obj{}), http.StatusBadRequest, "validation_failed")

	// Süre dolunca ilk okuma bir bildirim yazar, ikincisi yazmaz.
	e.clock.Advance(24 * time.Hour)
	userTok, _ = e.login(u.Email, adminPass)
	for range 2 {
		page = e.bell(userTok, "")
		assert.Equal(t, 3.0, page["unread"])
		assert.Equal(t, "override_expired", pluck(page, "kind")[0])
		assert.Equal(t, change("share", share, nil), pluck(page, "data")[0])
	}

	// İzin listesi ve ham baytlar: işlemi yapan yanıta girmez.
	rec := e.do(http.MethodGet, "/me/notifications", userTok, nil)
	for _, it := range page["items"].([]any) {
		var keys []string
		for k := range it.(obj) {
			keys = append(keys, k)
		}
		assert.ElementsMatch(t, []string{"id", "kind", "data", "created_at", "read_at"}, keys)
	}
	assert.Empty(t, containsAny(rec.Body.String(), []string{owner.ID.String(), owner.Email, ownerName, "actor", "owner"}))
}

// Site varsayılanı hemen her hesaba yansır, istisnalı hesaba dokunmaz; eski ve yeni değer kayda geçer.
func TestDefaultMediaQuota(t *testing.T) {
	e := newAdm(t)
	owner, tok := e.owner()
	t.Cleanup(func() { require.NoError(t, testDB.Exec(`DELETE FROM site_settings`).Error) })
	plain, special := makeAdmin(t, uniqueEmail("kota"), adminPass), makeAdmin(t, uniqueEmail("kota"), adminPass)
	data(t, e.do(http.MethodPut, "/admin/accounts/"+special.ID.String()+"/overrides/media_quota_mb", tok, obj{"value": 900}), http.StatusOK)
	quotas := func() []any {
		t.Helper()
		out := []any{data(t, e.do(http.MethodGet, "/admin/settings", tok, nil), http.StatusOK)["media_quota_mb"]}
		for _, u := range []models.User{plain, special} {
			out = append(out, e.account(tok, u.ID.String())["capabilities"].(obj)["media_quota_mb"])
		}
		return out
	}
	put := func(body any) *httptest.ResponseRecorder { return e.do(http.MethodPut, "/admin/settings", tok, body) }
	assert.Equal(t, []any{500.0, 500.0, 900.0}, quotas(), "ayarlanmamışken MEDIA_QUOTA_MB")
	for _, body := range []obj{{}, {"media_quota_mb": nil}, {"media_quota_mb": -1}, {"media_quota_mb": 1_000_001}, {"media_quota_mb": 5, "x": 1}} {
		errCode(t, put(body), http.StatusBadRequest, "validation_failed")
	}
	before := len(e.detailsOf(tok, owner.Email))
	data(t, put(obj{"media_quota_mb": 500}), http.StatusOK) // aynı değer: kayıt yok
	data(t, put(obj{"media_quota_mb": 300}), http.StatusOK)
	assert.Equal(t, []any{300.0, 300.0, 900.0}, quotas())
	data(t, put(obj{"media_quota_mb": 0}), http.StatusOK)
	assert.Equal(t, []any{0.0, 0.0, 900.0}, quotas())
	details := e.detailsOf(tok, owner.Email)
	require.Len(t, details, before+2)
	assert.Equal(t, []any{obj{"from": 300.0, "to": 0.0}, obj{"from": 500.0, "to": 300.0}}, details[:2])
	assert.Equal(t, "panel default_quota_changed", e.eventsOf(tok, owner.Email)[0])
	userTok, _ := e.login(plain.Email, adminPass)
	assert.Empty(t, data(t, e.do(http.MethodGet, "/me/notifications", userTok, nil), http.StatusOK)["items"])
}
