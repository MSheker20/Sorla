package controllers_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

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
	limited := obj{"explore": true, "share": false, "media_quota_mb": 100.0, "open_games": 1.0, "teams_per_game": 20.0}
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
	assert.NotNil(t, list[1].(obj)["expires_at"])

	// Süre kendiliğinden dolar: süreli kalkınca kalıcıya (sınırsız), kalıcı yoksa pakete döner.
	e.clock.Advance(24 * time.Hour)
	tok, _ = e.login(owner.Email, adminPass)
	userTok, _ = e.login(u.Email, adminPass)
	assert.Equal(t, []any{0.0, false}, []any{caps()["open_games"], caps()["share"]})
	require.Len(t, e.account(tok, u.ID.String())["overrides"], 2, "dolan istisna listelenmez")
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
	assert.Equal(t, []string{"panel name_changed"}, e.eventsOf(ownerTok, u.Email))
	data(t, e.do(http.MethodPut, "/me/name", tok, obj{"name": "Kulüp"}), http.StatusOK)
	errCode(t, e.do(http.MethodPut, "/me/name", tok, obj{"name": "B"}), http.StatusTooManyRequests, "rate_limited")
}
