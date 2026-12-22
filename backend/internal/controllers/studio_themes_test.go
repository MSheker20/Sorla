package controllers_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Tema uçları (PC §3.4, §8.7): CRUD, doğrulama, kontrast, yarışma bağlama.

func themeColors() obj {
	return obj{"background": "#F5F0E1", "surface": "#EAE4D2", "text": "#1A1A1A", "primary": "#B3361B", "on_primary": "#FFFFFF", "accent": "#B3361B"}
}

func themeBody(extra obj) obj {
	b := obj{"name": "Tema " + randHex(6), "colors": themeColors(), "font_family": "system"}
	for k, v := range extra {
		b[k] = v
	}
	return b
}

func TestThemeCRUD(t *testing.T) {
	s := newStudioEnv(t)
	img, _ := s.newMedia("image", "logo.png")
	snd, _ := s.newMedia("audio", "a.mp3")

	th := s.ok(http.MethodPost, "/themes", themeBody(obj{"assets": obj{"logo": img.String(), "sound_correct": snd.String()}}), http.StatusCreated)
	id := th["id"].(string)
	assert.Equal(t, "system", th["font_family"])
	assert.Equal(t, "stamp", th["style"])
	assert.EqualValues(t, 0, th["usage_count"])
	colors := th["colors"].(obj)
	assert.Equal(t, "#f5f0e1", colors["background"], "kayıtta küçük harf")
	assert.Len(t, colors, 6)
	assets := th["assets"].(obj)
	require.Len(t, assets, 2)
	assert.Equal(t, img.String(), assets["logo"].(obj)["media_id"])
	assert.Contains(t, assets["logo"].(obj)["url"], "/uploads/")

	got := s.ok(http.MethodGet, "/themes/"+id, nil, http.StatusOK)
	assert.Equal(t, id, got["id"])

	found := false
	for _, it := range listData(t, s.do(http.MethodGet, "/themes", nil)) {
		if it.(obj)["id"] == id {
			found = true
		}
	}
	assert.True(t, found, "liste yeni temayı içerir")

	// PATCH: yalnız gönderilen alan değişir; varlıklar korunur.
	up := s.ok(http.MethodPatch, "/themes/"+id, obj{"name": "Yeni ad " + randHex(4)}, http.StatusOK)
	assert.Len(t, up["assets"], 2)
	up = s.ok(http.MethodPatch, "/themes/"+id, obj{"font_family": "system_ui", "assets": obj{}}, http.StatusOK)
	assert.Equal(t, "system_ui", up["font_family"])
	assert.Empty(t, up["assets"])
	s.ok(http.MethodPatch, "/themes/"+id, obj{"style": "stamp"}, http.StatusOK)
	s.fail(http.MethodPatch, "/themes/"+id, obj{"style": "chalk"}, http.StatusBadRequest, "theme_locked")
	s.fail(http.MethodPatch, "/themes/"+id, obj{"style": "neon"}, http.StatusBadRequest, "theme_style_invalid")
	assert.Equal(t, "stamp", s.ok(http.MethodGet, "/themes/"+id, nil, http.StatusOK)["style"])

	// Kullanımdaki tema silinemez.
	comp := s.newQuiz(obj{"theme_id": id})
	assert.Equal(t, id, s.ok(http.MethodGet, "/quizzes/"+comp, nil, http.StatusOK)["theme_id"])
	rec := s.do(http.MethodDelete, "/themes/"+id, nil)
	errCode(t, rec, http.StatusConflict, "theme_in_use")
	assert.EqualValues(t, 1, decode(t, rec)["usage_count"])
	assert.EqualValues(t, 1, s.ok(http.MethodGet, "/themes/"+id, nil, http.StatusOK)["usage_count"])

	// Aynı tema ikinci yarışmada da kullanılabilir.
	comp2 := s.ok("POST", "/competitions", quizBody(nil), 201)["id"].(string)
	s.ok(http.MethodPatch, "/competitions/"+comp2, obj{"theme_id": id}, http.StatusOK)
	assert.EqualValues(t, 2, s.ok(http.MethodGet, "/themes/"+id, nil, http.StatusOK)["usage_count"])

	// theme_id: null varsayılana döner.
	s.ok(http.MethodPatch, "/quizzes/"+comp, obj{"theme_id": nil}, http.StatusOK)
	s.fail("DELETE", "/themes/"+id, nil, 409, "theme_in_use")
	s.ok(http.MethodPatch, "/competitions/"+comp2, obj{"theme_id": nil}, http.StatusOK)
	s.ok(http.MethodDelete, "/themes/"+id, nil, http.StatusOK)
	s.fail(http.MethodGet, "/themes/"+id, nil, http.StatusNotFound, "not_found")
	s.fail(http.MethodDelete, "/themes/"+id, nil, http.StatusNotFound, "not_found")
	s.fail(http.MethodPatch, "/themes/"+id, obj{"name": "x"}, http.StatusNotFound, "not_found")
}

func TestThemeQuizBinding(t *testing.T) {
	s := newStudioEnv(t)
	s.fail(http.MethodPost, "/quizzes", quizBody(obj{"theme_id": uuid.NewString()}), http.StatusBadRequest, "validation_failed")
	comp := s.newQuiz(nil)
	s.fail(http.MethodPatch, "/quizzes/"+comp, obj{"theme_id": uuid.NewString()}, http.StatusBadRequest, "validation_failed")
	assert.Nil(t, s.ok(http.MethodGet, "/quizzes/"+comp, nil, http.StatusOK)["theme_id"])
}

func TestThemeValidation(t *testing.T) {
	s := newStudioEnv(t)
	img, _ := s.newMedia("image", "i.png")
	aud, _ := s.newMedia("audio", "a.mp3")
	fnt, _ := s.newMedia("font", "f.woff2")

	bad := func(mut func(b obj), status int, code string) {
		t.Helper()
		b := themeBody(nil)
		mut(b)
		s.fail(http.MethodPost, "/themes", b, status, code)
	}
	vf := http.StatusBadRequest
	bad(func(b obj) { b["name"] = "" }, vf, "validation_failed")
	bad(func(b obj) { b["name"] = "   " }, vf, "validation_failed")
	bad(func(b obj) { delete(b, "name") }, vf, "validation_failed")
	bad(func(b obj) { b["name"] = strings.Repeat("a", 81) }, vf, "validation_failed")
	bad(func(b obj) { b["unknown"] = 1 }, vf, "validation_failed")
	bad(func(b obj) { delete(b, "colors") }, vf, "validation_failed")
	bad(func(b obj) { b["colors"] = obj{"background": "#fff"} }, vf, "validation_failed")
	for _, v := range []any{"#fff", "F5F0E1", "#GGGGGG", "#f5f0e1ff", "rgb(0,0,0)", 12, nil, "#f5f0e1 "} {
		c := themeColors()
		c["accent"] = v
		bad(func(b obj) { b["colors"] = c }, vf, "validation_failed")
	}
	c := themeColors()
	c["border"] = "#000000"
	bad(func(b obj) { b["colors"] = c }, vf, "validation_failed") // bilinmeyen anahtar
	c = themeColors()
	delete(c, "on_primary")
	bad(func(b obj) { b["colors"] = c }, vf, "validation_failed") // eksik anahtar
	bad(func(b obj) { b["font_family"] = "comic_sans" }, vf, "validation_failed")
	bad(func(b obj) { b["style"] = "neon" }, vf, "theme_style_invalid")
	bad(func(b obj) { b["font_family"] = "custom" }, vf, "validation_failed") // font_regular yok
	bad(func(b obj) { b["assets"] = obj{"logo": uuid.NewString()} }, vf, "validation_failed")
	bad(func(b obj) { b["assets"] = obj{"nope": img.String()} }, vf, "validation_failed")
	bad(func(b obj) { b["assets"] = obj{"logo": "not-a-uuid"} }, vf, "validation_failed")
	bad(func(b obj) { b["assets"] = obj{"logo": aud.String()} }, vf, "asset_kind_mismatch")
	bad(func(b obj) { b["assets"] = obj{"sound_tick": img.String()} }, vf, "asset_kind_mismatch")
	bad(func(b obj) { b["assets"] = obj{"font_regular": img.String()} }, vf, "asset_kind_mismatch")
	bad(func(b obj) { b["assets"] = obj{"background_image": fnt.String()} }, vf, "asset_kind_mismatch")

	// custom + font_regular geçerli.
	s.ok(http.MethodPost, "/themes", themeBody(obj{"font_family": "custom", "assets": obj{"font_regular": fnt.String()}}), http.StatusCreated)
	// 13 ses yuvasının hepsi kabul edilir.
	slots := obj{}
	for _, k := range []string{"join", "question", "start", "tick", "tick_end", "lock", "answer", "correct", "wrong", "board", "stage", "final", "offline"} {
		slots["sound_"+k] = aud.String()
	}
	assert.Len(t, s.ok(http.MethodPost, "/themes", themeBody(obj{"assets": slots}), http.StatusCreated)["assets"], 13)
}

func TestThemeContrastTooLow(t *testing.T) {
	s := newStudioEnv(t)
	c := themeColors()
	c["text"] = "#777777"
	c["background"] = "#FFFFFF"
	c["surface"] = "#EEEEEE"
	rec := s.do(http.MethodPost, "/themes", themeBody(obj{"colors": c}))
	errCode(t, rec, http.StatusBadRequest, "theme_contrast_too_low")
	details := decode(t, rec)["details"].([]any)
	require.NotEmpty(t, details)
	first := details[0].(obj)
	assert.Equal(t, "S1", first["rule"])
	assert.Equal(t, []any{"text", "background"}, first["pair"])
	assert.Equal(t, 4.47, first["ratio"], "4.4781 aşağı yuvarlanır (eşiği olduğundan fazla göstermez)")
	assert.Equal(t, 4.5, first["min"])

	// on_primary / primary.
	c = themeColors()
	c["on_primary"] = "#DDDDDD"
	c["primary"] = "#EEEEEE"
	rec = s.do(http.MethodPost, "/themes", themeBody(obj{"colors": c}))
	errCode(t, rec, http.StatusBadRequest, "theme_contrast_too_low")
	assert.Equal(t, "S3", decode(t, rec)["details"].([]any)[0].(obj)["rule"])

	// Sunucu düzeltmez: hiçbir kayıt oluşmadı; PATCH de reddedilir ve tema değişmez.
	th := s.ok(http.MethodPost, "/themes", themeBody(nil), http.StatusCreated)
	id := th["id"].(string)
	c = themeColors()
	c["text"] = "#FFFFFF"
	s.fail(http.MethodPatch, "/themes/"+id, obj{"colors": c}, http.StatusBadRequest, "theme_contrast_too_low")
	assert.Equal(t, "#1a1a1a", s.ok(http.MethodGet, "/themes/"+id, nil, http.StatusOK)["colors"].(obj)["text"])
	// Yalnız ad değişen PATCH kontrastı yeniden hesaplamaz ama geçerlidir.
	s.ok(http.MethodPatch, "/themes/"+id, obj{"name": "Ad " + randHex(5)}, http.StatusOK)
}

func TestThemeNameTaken(t *testing.T) {
	s := newStudioEnv(t)
	a := themeBody(nil)
	s.ok(http.MethodPost, "/themes", a, http.StatusCreated)
	s.fail(http.MethodPost, "/themes", a, http.StatusConflict, "theme_name_taken")
	b := s.ok(http.MethodPost, "/themes", themeBody(nil), http.StatusCreated)
	s.fail(http.MethodPatch, "/themes/"+b["id"].(string), obj{"name": a["name"]}, http.StatusConflict, "theme_name_taken")
}

func TestThemeEndpointsRequireAdmin(t *testing.T) {
	s := newStudioEnv(t)
	for _, tok := range []string{"", "garbage", "shk_x", "spk_x", "sdk_x"} {
		rec := s.call(http.MethodGet, "/themes", tok, nil)
		assert.Contains(t, []int{http.StatusUnauthorized, http.StatusForbidden}, rec.Code, tok)
		rec = s.call(http.MethodPost, "/themes", tok, themeBody(nil))
		assert.Contains(t, []int{http.StatusUnauthorized, http.StatusForbidden}, rec.Code, tok)
	}
}

// Tema API'den değişince durum yanıtlarındaki `theme` yeni modelle gelir: display ses yuvalarını
// alır, play/host almaz (S25, K4).
func TestThemeEditReflectedInStateWithoutLeakingSounds(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	adm := rw.adminToken()

	themeID := rw.gm.ThemeID.String()
	joinID, joinSndURL := rw.newMedia("audio", "katil2.mp3")
	logoID, logoURL := rw.newMedia("image", "yeni-logo.png")
	up := data(t, rw.call(http.MethodPatch, "/themes/"+themeID, adm, obj{
		"colors": themeColors(), "font_family": "system_ui",
		"assets": obj{"logo": logoID.String(), "sound_join": joinID.String()},
	}), http.StatusOK)
	assert.Equal(t, "system_ui", up["font_family"])
	// Stil API'den değişmez; yanıtlara taşındığı doğrudan kayıtla sınanır.
	require.NoError(t, testDB.Model(&models.Theme{}).Where("id = ?", themeID).Update("style", "space").Error)

	host := rw.hostLogin()
	disp := rw.call(http.MethodGet, "/display/state", rw.displayKey(host), nil)
	play := rw.call(http.MethodGet, "/play/state", rw.join(0), nil)
	hostSt := rw.call(http.MethodGet, "/host/game/state", host, nil)

	dt := data(t, disp, http.StatusOK)["theme"].(obj)
	assert.Equal(t, "system_ui", dt["font_family"])
	assert.Equal(t, "#f5f0e1", dt["colors"].(obj)["background"])
	da := dt["assets"].(obj)
	assert.Equal(t, logoURL, da["logo"])
	assert.Equal(t, joinSndURL, da["sound_join"], "display ses yuvasını alır")
	assert.NotContains(t, da, "sound_question", "değiştirilen küme tamamen yerine geçer")

	for name, rec := range map[string]*httptest.ResponseRecorder{"display": disp, "play": play, "host": hostSt} {
		assert.Equal(t, "space", data(t, rec, http.StatusOK)["theme"].(obj)["style"], name)
	}

	for name, rec := range map[string]interface{ String() string }{"play": play.Body, "host": hostSt.Body} {
		body := rec.String()
		assert.NotContains(t, body, "sound_", name)
		assert.NotContains(t, body, joinSndURL, name)
		assert.NotContains(t, body, rw.themeSnd, name)
	}
}
