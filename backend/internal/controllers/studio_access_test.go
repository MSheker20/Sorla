package controllers_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/realtime"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Admin oturum listesi, display anahtarı ve host oturumu uçları (PC §8.3, §8.8) ve çok yöneticili kabul senaryosu.

func TestAdminListSessions(t *testing.T) {
	f := newExportFixture(t)
	// İkinci (daha yeni, açık) oturum: ikinci etapta, soru yok.
	st2 := f.newStage(f.comp, "Etap 2", nil)
	later := time.Date(2026, 1, 16, 10, 0, 0, 0, time.UTC)
	open := models.GameSession{CompetitionID: uuid.MustParse(f.comp), StageID: uuid.MustParse(st2["id"].(string)), Status: models.StatusLobby,
		ContentLocale: "tr", PlayersEnabled: true, StartedAt: later}
	require.NoError(t, testDB.Create(&open).Error)

	rec := f.do(http.MethodGet, "/competitions/"+f.comp+"/sessions", nil)
	items := listData(t, rec)
	require.Len(t, items, 2)
	first, second := items[0].(obj), items[1].(obj)
	assert.Equal(t, open.ID.String(), first["id"], "started_at azalan")
	assert.Equal(t, models.StatusLobby, first["status"])
	assert.Nil(t, first["ended_at"])
	assert.EqualValues(t, 0, first["question_count"])
	assert.Equal(t, f.sid.String(), second["id"])
	assert.Equal(t, f.stage, second["stage_id"])
	assert.Equal(t, models.StatusFinished, second["status"])
	assert.NotNil(t, second["started_at"])
	assert.NotNil(t, second["ended_at"])
	assert.EqualValues(t, 2, second["question_count"])
	raw := rec.Body.String()
	for _, banned := range []string{"correct_option", "current_sq", "created_by_host_session", "tie_resolution"} {
		assert.NotContains(t, raw, banned)
	}

	// Liste CSV uçlarına bağlanır.
	got := f.csvOf(f.do(http.MethodGet, "/sessions/"+second["id"].(string)+"/answers.csv", nil), "answers.csv")
	assert.Greater(t, len(got), 1)

	f.fail(http.MethodGet, "/competitions/"+uuid.NewString()+"/sessions", nil, http.StatusNotFound, "not_found")
	f.fail(http.MethodGet, "/competitions/not-a-uuid/sessions", nil, http.StatusNotFound, "not_found")
	other := f.newComp(nil)
	assert.Empty(t, listData(t, f.do(http.MethodGet, "/competitions/"+other+"/sessions", nil)))
}

func TestAdminDisplayKeys(t *testing.T) {
	s := newStudioEnv(t)
	w := s.world
	comp := w.comp.ID.String()
	base := "/competitions/" + comp + "/display-keys"

	d := s.ok(http.MethodPost, base, obj{"label": "salon"}, http.StatusCreated)
	key, id := d["key"].(string), d["id"].(string)
	require.True(t, strings.HasPrefix(key, "sdk_"))
	assert.Contains(t, d["display_url"], "/display#k="+key)
	// Boş gövde de kabul edilir.
	d2 := s.ok(http.MethodPost, base, nil, http.StatusCreated)

	rec := s.do(http.MethodGet, base, nil)
	items := listData(t, rec)
	require.Len(t, items, 2)
	assert.NotContains(t, rec.Body.String(), key, "ham anahtar listede yok")
	assert.NotContains(t, rec.Body.String(), "key_hash")
	assert.Equal(t, "salon", items[0].(obj)["label"])

	// Anahtar çalışır; host ucundan da listelenir (aynı mantık).
	_, err := w.access.AuthenticateDisplay(t.Context(), key)
	require.NoError(t, err)
	host := w.hostLogin()
	assert.Len(t, listData(t, w.call(http.MethodGet, "/host/display-keys", host, nil)), 2)

	// Limit (5).
	for i := 0; i < 3; i++ {
		s.ok(http.MethodPost, base, nil, http.StatusCreated)
	}
	s.fail(http.MethodPost, base, nil, http.StatusConflict, "display_key_limit")
	s.fail(http.MethodPost, base, obj{"label": strings.Repeat("x", 201)}, http.StatusBadRequest, "validation_failed")

	// İptal; ikinci kez ya da başka yarışmanın anahtarı 404.
	s.ok(http.MethodDelete, base+"/"+id, nil, http.StatusOK)
	_, err = w.access.AuthenticateDisplay(t.Context(), key)
	assert.Error(t, err)
	s.fail(http.MethodDelete, base+"/"+id, nil, http.StatusNotFound, "not_found")
	s.fail(http.MethodDelete, base+"/"+uuid.NewString(), nil, http.StatusNotFound, "not_found")
	otherComp := s.newComp(nil)
	s.fail(http.MethodDelete, "/competitions/"+otherComp+"/display-keys/"+d2["id"].(string), nil, http.StatusNotFound, "not_found")
	s.fail(http.MethodGet, "/competitions/"+uuid.NewString()+"/display-keys", nil, http.StatusNotFound, "not_found")
	assert.Len(t, listData(t, s.do(http.MethodGet, base, nil)), 4)
}

func TestAdminHostSessions(t *testing.T) {
	s := newStudioEnv(t)
	w := s.world
	base := "/competitions/" + w.comp.ID.String() + "/host-sessions"
	h1, h2 := w.hostLogin(), w.hostLogin()

	rec := s.do(http.MethodGet, base, nil)
	items := listData(t, rec)
	require.Len(t, items, 2)
	for _, k := range []string{"id", "label", "created_at", "last_seen_at", "expires_at"} {
		assert.Contains(t, items[0].(obj), k)
	}
	assert.Equal(t, "tablet", items[0].(obj)["label"])
	for _, banned := range []string{"token", "shk_", "ip", "user_agent"} {
		assert.NotContains(t, rec.Body.String(), `"`+banned+`"`)
	}
	assert.NotContains(t, rec.Body.String(), h1)

	id := items[0].(obj)["id"].(string)
	s.ok(http.MethodDelete, base+"/"+id, nil, http.StatusOK)
	left := listData(t, s.do(http.MethodGet, base, nil))
	require.Len(t, left, 1)
	assert.NotEqual(t, id, left[0].(obj)["id"])
	// Tam olarak biri öldü: iki token'dan yalnızca biri hâlâ geçerli.
	st1 := w.call(http.MethodGet, "/host/competition", h1, nil).Code
	st2 := w.call(http.MethodGet, "/host/competition", h2, nil).Code
	assert.ElementsMatch(t, []int{http.StatusOK, http.StatusUnauthorized}, []int{st1, st2})

	s.fail(http.MethodDelete, base+"/"+id, nil, http.StatusNotFound, "not_found")
	s.fail(http.MethodDelete, base+"/"+uuid.NewString(), nil, http.StatusNotFound, "not_found")
	other := s.newComp(nil)
	s.fail(http.MethodDelete, "/competitions/"+other+"/host-sessions/"+left[0].(obj)["id"].(string), nil, http.StatusNotFound, "not_found")
	s.fail(http.MethodGet, "/competitions/"+uuid.NewString()+"/host-sessions", nil, http.StatusNotFound, "not_found")
	assert.Len(t, listData(t, s.do(http.MethodGet, base, nil)), 1)
}

func TestAdminRevocationClosesStreams(t *testing.T) {
	e := newSSEEnv(t, realtime.Config{})
	u := makeAdmin(t, uniqueEmail("sse"), adminPass)
	res, err := e.auth.Login(t.Context(), u.Email, adminPass)
	require.NoError(t, err)
	adm := res.Token
	comp := e.comp.ID.String()

	host := e.hostLogin()
	hs := e.open("/host/game/events", host)
	_, _ = hs.next(2 * time.Second)
	id := listData(t, e.call(http.MethodGet, "/competitions/"+comp+"/host-sessions", adm, nil))[0].(obj)["id"].(string)
	data(t, e.call(http.MethodDelete, "/competitions/"+comp+"/host-sessions/"+id, adm, nil), http.StatusOK)
	expectRevoked(t, hs)

	d := data(t, e.call(http.MethodPost, "/competitions/"+comp+"/display-keys", adm, nil), http.StatusCreated)
	ds := e.open("/display/events", d["key"].(string))
	_, _ = ds.next(2 * time.Second)
	data(t, e.call(http.MethodDelete, "/competitions/"+comp+"/display-keys/"+d["id"].(string), adm, nil), http.StatusOK)
	expectRevoked(t, ds)
}

// Çok yöneticili kabul: tüm yöneticiler tüm yarışmaları görür ve düzenler (CLAUDE.md, tek kiracı).
func TestAcceptanceMultiAdmin(t *testing.T) {
	w := newWorld(t)
	pass2 := "second admin pass 123"
	first := makeAdmin(t, uniqueEmail("seed"), adminPass)
	res1, err := w.auth.Login(t.Context(), first.Email, adminPass)
	require.NoError(t, err)
	tok1 := res1.Token

	created := data(t, w.call(http.MethodPost, "/admin/users", tok1, obj{"email": uniqueEmail("second"), "name": "İkinci", "password": pass2}), http.StatusCreated)
	email2, id2 := created["email"].(string), created["id"].(string)
	res2, err := w.auth.Login(t.Context(), email2, pass2)
	require.NoError(t, err)
	tok2 := res2.Token

	// İlk yönetici yarışma oluşturur; ikinci yönetici görür ve düzenler.
	comp := data(t, w.call(http.MethodPost, "/competitions", tok1, compBody(nil)), http.StatusCreated)["id"].(string)
	got := data(t, w.call(http.MethodGet, "/competitions/"+comp, tok2, nil), http.StatusOK)
	assert.Equal(t, comp, got["id"])
	page := data(t, w.call(http.MethodGet, "/competitions", tok2, nil), http.StatusOK)
	assert.Contains(t, ids(page["items"], "id"), comp)

	patched := data(t, w.call(http.MethodPatch, "/competitions/"+comp, tok2, obj{"title": obj{"tr": "İkinci düzenledi", "en": "Edited"}}), http.StatusOK)
	assert.Equal(t, "İkinci düzenledi", patched["title"].(obj)["tr"])
	// İlk yönetici ikincinin değişikliğini görür.
	seen := data(t, w.call(http.MethodGet, "/competitions/"+comp, tok1, nil), http.StatusOK)
	assert.Equal(t, "İkinci düzenledi", seen["title"].(obj)["tr"])

	// İkinci yönetici silinince token'ı 401; ilk yönetici etkilenmez.
	data(t, w.call(http.MethodDelete, "/admin/users/"+id2, tok1, nil), http.StatusOK)
	errCode(t, w.call(http.MethodGet, "/competitions/"+comp, tok2, nil), http.StatusUnauthorized, "unauthorized")
	errCode(t, w.call(http.MethodPatch, "/competitions/"+comp, tok2, obj{"title": obj{"tr": "x", "en": "x"}}), http.StatusUnauthorized, "unauthorized")
	data(t, w.call(http.MethodGet, "/competitions/"+comp, tok1, nil), http.StatusOK)
	_, err = w.auth.Login(t.Context(), email2, pass2)
	assert.Error(t, err, "silinen yönetici giriş yapamaz")
}
