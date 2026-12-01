package controllers_test

import (
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Stüdyo içerik CRUD uçları (PC §8.3–§8.5, §8.8). Gerçek test veritabanı + HTTP üzerinden.

type studioEnv struct {
	*world
	tok string
}

func newStudioEnv(t *testing.T) *studioEnv {
	t.Helper()
	w := newWorld(t)
	u := makeAdmin(t, uniqueEmail("studio"), adminPass)
	res, err := w.auth.Login(t.Context(), u.Email, adminPass)
	require.NoError(t, err)
	return &studioEnv{world: w, tok: res.Token}
}

func (s *studioEnv) do(method, path string, body any) *httptest.ResponseRecorder {
	s.t.Helper()
	return s.call(method, path, s.tok, body)
}

func (s *studioEnv) ok(method, path string, body any, status int) obj {
	s.t.Helper()
	return data(s.t, s.do(method, path, body), status)
}

func (s *studioEnv) fail(method, path string, body any, status int, code string) {
	s.t.Helper()
	errCode(s.t, s.do(method, path, body), status, code)
}

func compBody(extra obj) obj {
	b := obj{"title": obj{"tr": "Bilgi Yarışması", "en": "Quiz"}, "content_locales": []string{"tr", "en"}, "default_locale": "tr"}
	for k, v := range extra {
		b[k] = v
	}
	return b
}

func (s *studioEnv) newComp(extra obj) string {
	s.t.Helper()
	return s.ok(http.MethodPost, "/competitions", compBody(extra), http.StatusCreated)["id"].(string)
}

func (s *studioEnv) newStage(compID string, title string, extra obj) obj {
	s.t.Helper()
	b := obj{"title": obj{"tr": title}}
	for k, v := range extra {
		b[k] = v
	}
	return s.ok(http.MethodPost, "/competitions/"+compID+"/stages", b, http.StatusCreated)
}

func (s *studioEnv) newTeam(compID, name string, extra obj) obj {
	s.t.Helper()
	b := obj{"name": obj{"tr": name}}
	for k, v := range extra {
		b[k] = v
	}
	return s.ok(http.MethodPost, "/competitions/"+compID+"/teams", b, http.StatusCreated)
}

func qBody(text string, correct int, n int) obj {
	opts := make([]obj, n)
	for i := range opts {
		opts[i] = obj{"text": obj{"tr": fmt.Sprintf("Şık %d", i)}, "is_correct": i == correct}
	}
	return obj{"text": obj{"tr": text}, "options": opts}
}

func (s *studioEnv) newQuestion(stageID, text string) obj {
	s.t.Helper()
	return s.ok(http.MethodPost, "/stages/"+stageID+"/questions", qBody(text, 0, 3), http.StatusCreated)
}

func ids(items any, key string) []string {
	var out []string
	for _, it := range items.([]any) {
		out = append(out, it.(obj)[key].(string))
	}
	return out
}

func listData(t *testing.T, rec *httptest.ResponseRecorder) []any {
	t.Helper()
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	m := decode(t, rec)
	require.Equal(t, true, m["success"])
	l, _ := m["data"].([]any)
	return l
}

func TestStudioRoutesRegisteredAsAdmin(t *testing.T) {
	s := newStudioEnv(t)
	want := []string{
		"GET /api/v1/competitions", "POST /api/v1/competitions", "GET /api/v1/competitions/:id", "PATCH /api/v1/competitions/:id",
		"DELETE /api/v1/competitions/:id", "PUT /api/v1/competitions/:id/host-pin", "DELETE /api/v1/competitions/:id/host-pin",
		"GET /api/v1/scoring-rules", "GET /api/v1/competitions/:id/stages", "POST /api/v1/competitions/:id/stages",
		"PUT /api/v1/competitions/:id/stages/order", "PATCH /api/v1/stages/:id", "DELETE /api/v1/stages/:id",
		"GET /api/v1/competitions/:id/teams", "POST /api/v1/competitions/:id/teams", "PATCH /api/v1/teams/:id",
		"DELETE /api/v1/teams/:id", "POST /api/v1/teams/:id/rotate-code", "GET /api/v1/stages/:id/teams", "PUT /api/v1/stages/:id/teams",
		"GET /api/v1/stages/:id/questions", "POST /api/v1/stages/:id/questions", "PUT /api/v1/stages/:id/questions/order",
		"GET /api/v1/questions/:id", "PUT /api/v1/questions/:id", "DELETE /api/v1/questions/:id", "POST /api/v1/questions/:id/duplicate",
	}
	got := map[string]string{}
	for _, ri := range s.routes {
		got[ri.Method+" "+ri.Path] = ri.Auth
	}
	for _, k := range want {
		assert.Equal(t, "admin", got[k], k)
	}
}

// ---- yarışma

func TestStudioCompetitionCreateValidation(t *testing.T) {
	s := newStudioEnv(t)
	long := strings.Repeat("ş", 81)
	cases := []struct {
		name   string
		extra  obj
		status int
		code   string
	}{
		{"varsayılan dil başlıkta yok", obj{"title": obj{"en": "Quiz"}}, 400, "missing_default_locale"},
		{"başlık boş", obj{"title": obj{"tr": "   "}}, 400, "missing_default_locale"},
		{"desteklenmeyen dil", obj{"title": obj{"tr": "A", "fr": "B"}}, 400, "unsupported_locale"},
		{"içerik dilleri dışında dil", obj{"content_locales": []string{"tr"}, "title": obj{"tr": "A", "en": "B"}}, 400, "unsupported_locale"},
		{"varsayılan dil içerik dilinde değil", obj{"content_locales": []string{"tr"}, "default_locale": "en"}, 400, "validation_failed"},
		{"desteklenmeyen içerik dili", obj{"content_locales": []string{"tr", "de"}}, 400, "unsupported_locale"},
		{"tekrarlı içerik dili", obj{"content_locales": []string{"tr", "tr"}}, 400, "validation_failed"},
		{"boş içerik dilleri", obj{"content_locales": []string{}}, 400, "validation_failed"},
		{"başlık 81 rune", obj{"title": obj{"tr": long}}, 400, "validation_failed"},
		{"kötü cevap modu", obj{"answer_mode": "everyone"}, 400, "validation_failed"},
		{"başlıkta satır sonu", obj{"title": obj{"tr": "A\nB"}}, 400, "validation_failed"},
		{"olmayan tema", obj{"theme_id": uuid.NewString()}, 400, "validation_failed"},
		{"bilinmeyen alan", obj{"bogus": 1}, 400, "validation_failed"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s.fail(http.MethodPost, "/competitions", compBody(tc.extra), tc.status, tc.code)
		})
	}
	// 80 rune sınırda geçer; boşluklar kırpılır.
	d := s.ok(http.MethodPost, "/competitions", compBody(obj{"title": obj{"tr": "  " + strings.Repeat("ş", 80) + "  "}}), http.StatusCreated)
	assert.Equal(t, strings.Repeat("ş", 80), d["title"].(obj)["tr"])
	assert.Equal(t, "draft", d["status"])
	assert.Equal(t, "players", d["answer_mode"])
	assert.Equal(t, true, d["players_enabled"])
	assert.Equal(t, false, d["host_pin_set"])
	assert.NotContains(t, fmt.Sprint(d), "host_pin_hash")
}

func TestStudioCompetitionGetPatchList(t *testing.T) {
	s := newStudioEnv(t)
	id := s.newComp(obj{"description": obj{"tr": "Açıklama"}, "answer_mode": "host", "players_enabled": false})
	d := s.ok(http.MethodGet, "/competitions/"+id, nil, http.StatusOK)
	assert.Equal(t, "host", d["answer_mode"])
	assert.Equal(t, false, d["players_enabled"])
	s.fail(http.MethodGet, "/competitions/"+uuid.NewString(), nil, 404, "not_found")
	s.fail(http.MethodGet, "/competitions/not-a-uuid", nil, 404, "not_found")

	// Kısmi güncelleme: yalnızca gönderilen alan değişir; description {} ile temizlenir.
	d = s.ok(http.MethodPatch, "/competitions/"+id, obj{"title": obj{"tr": "Yeni", "en": "New"}, "description": obj{}}, http.StatusOK)
	assert.Equal(t, "Yeni", d["title"].(obj)["tr"])
	assert.Nil(t, d["description"])
	assert.Equal(t, "host", d["answer_mode"])
	assert.EqualValues(t, 0, d["missing_default_count"])

	// default_locale değişince eksik kayıtlar silinmez, sayılır: başlık en'de var, etap başlığı yok.
	s.newStage(id, "Etap 1", nil)
	d = s.ok(http.MethodPatch, "/competitions/"+id, obj{"default_locale": "en"}, http.StatusOK)
	assert.EqualValues(t, 1, d["missing_default_count"], "etap başlığının en çevirisi yok")
	s.fail(http.MethodPatch, "/competitions/"+id, obj{"title": obj{"tr": "Sadece TR"}}, 400, "missing_default_locale")
	s.fail(http.MethodPatch, "/competitions/"+id, obj{"theme_id": uuid.NewString()}, 400, "validation_failed")
	s.fail(http.MethodPatch, "/competitions/"+uuid.NewString(), obj{"title": obj{"tr": "x"}}, 404, "not_found")

	// theme_id null ile temizlenir.
	var th models.Theme
	th = models.Theme{Name: "tema-" + randHex(8), Colors: models.JSON(`{"background":"#ffffff"}`), FontFamily: "system"}
	require.NoError(t, testDB.Create(&th).Error)
	d = s.ok(http.MethodPatch, "/competitions/"+id, obj{"theme_id": th.ID.String()}, http.StatusOK)
	assert.Equal(t, th.ID.String(), d["theme_id"])
	d = s.ok(http.MethodPatch, "/competitions/"+id, obj{"theme_id": nil}, http.StatusOK)
	assert.Nil(t, d["theme_id"])

	// Liste: durum süzgeci, sayılar, sayfalama.
	id2 := s.newComp(obj{"title": obj{"tr": "İkinci"}, "content_locales": []string{"tr"}})
	s.newTeam(id2, "G1", nil)
	require.NoError(t, testDB.Model(&models.Competition{}).Where("id = ?", id2).Update("status", "archived").Error)
	m := decode(t, s.do(http.MethodGet, "/competitions?status=archived&limit=200", nil))["data"].(obj)
	var found obj
	for _, it := range m["items"].([]any) {
		if it.(obj)["id"] == id2 {
			found = it.(obj)
		}
	}
	require.NotNil(t, found)
	assert.Equal(t, "archived", found["status"])
	assert.EqualValues(t, 1, found["team_count"])
	assert.EqualValues(t, 0, found["stage_count"])
	assert.Nil(t, m["next_cursor"])

	var seen []string
	cursor := ""
	for page := 0; page < 4; page++ { // hız sınırı (60 patlama) nedeniyle kısa tutulur
		path := "/competitions?limit=1"
		if cursor != "" {
			path += "&cursor=" + cursor
		}
		m := decode(t, s.do(http.MethodGet, path, nil))["data"].(obj)
		items := m["items"].([]any)
		require.LessOrEqual(t, len(items), 1)
		for _, it := range items {
			seen = append(seen, it.(obj)["id"].(string))
		}
		nc, _ := m["next_cursor"].(string)
		require.NotEmpty(t, nc)
		cursor = nc
	}
	assert.Len(t, seen, 4, "ilk sayfalar dolu ve imleç ilerler")
	assert.Equal(t, len(seen), len(uniq(seen)), "sayfalar çakışmaz")
	s.fail(http.MethodGet, "/competitions?status=nope", nil, 400, "validation_failed")
	s.fail(http.MethodGet, "/competitions?limit=0x", nil, 400, "validation_failed")
	s.fail(http.MethodGet, "/competitions?limit=201", nil, 400, "validation_failed")
	s.fail(http.MethodGet, "/competitions?cursor=garbage", nil, 400, "validation_failed")
}

func uniq(in []string) map[string]bool {
	m := map[string]bool{}
	for _, s := range in {
		m[s] = true
	}
	return m
}

func TestStudioCompetitionLiveRestrictions(t *testing.T) {
	s := newStudioEnv(t)
	id := s.newComp(nil)
	require.NoError(t, testDB.Model(&models.Competition{}).Where("id = ?", id).Update("status", "live").Error)
	s.fail(http.MethodPatch, "/competitions/"+id, obj{"content_locales": []string{"tr"}}, 409, "competition_live")
	s.fail(http.MethodPatch, "/competitions/"+id, obj{"default_locale": "en"}, 409, "competition_live")
	s.fail(http.MethodPatch, "/competitions/"+id, obj{"answer_mode": "host"}, 409, "competition_live")
	// Aynı değerler ve diğer alanlar canlıda değişebilir.
	d := s.ok(http.MethodPatch, "/competitions/"+id, obj{"content_locales": []string{"en", "tr"}, "default_locale": "tr", "answer_mode": "players",
		"title": obj{"tr": "Canlı Başlık"}, "players_enabled": false}, http.StatusOK)
	assert.Equal(t, "Canlı Başlık", d["title"].(obj)["tr"])
	assert.Equal(t, false, d["players_enabled"])
	s.fail(http.MethodDelete, "/competitions/"+id, obj{"confirm_title": "Canlı Başlık"}, 409, "competition_live")
}

func TestStudioDeleteCompetitionConfirmation(t *testing.T) {
	s := newStudioEnv(t)
	id := s.newComp(obj{"title": obj{"tr": "Silinecek", "en": "Doomed"}})
	s.fail(http.MethodDelete, "/competitions/"+id, obj{"confirm_title": "yanlış"}, 400, "confirmation_mismatch")
	s.fail(http.MethodDelete, "/competitions/"+id, obj{"confirm_title": "Doomed"}, 400, "confirmation_mismatch") // varsayılan dil tr
	s.fail(http.MethodDelete, "/competitions/"+id, nil, 400, "validation_failed")
	s.fail(http.MethodDelete, "/competitions/"+id, obj{}, 400, "confirmation_mismatch")
	s.fail(http.MethodDelete, "/competitions/"+uuid.NewString(), obj{"confirm_title": "x"}, 404, "not_found")
	s.ok(http.MethodDelete, "/competitions/"+id, obj{"confirm_title": "  Silinecek "}, http.StatusOK)
	s.fail(http.MethodGet, "/competitions/"+id, nil, 404, "not_found")
}

func TestStudioDeleteCompetitionWithPlayedData(t *testing.T) {
	s := newStudioEnv(t)
	w := s.world
	host := w.hostLogin()
	players := []string{w.join(0), w.join(1), w.join(2)}
	g := w.startGame(host)
	for q := 0; q < 3; q++ {
		st := g.act("show_question", nil)
		g.act("start_timer", nil)
		for i, p := range players {
			opt := g.correctOption(st)
			if i == 2 {
				opt = g.wrongOption(st)
			}
			data(t, w.answer(p, g.sqID(st), opt, uuid.NewString()), http.StatusCreated)
		}
		g.act("close", nil)
		g.act("reveal", nil)
		g.act("show_scoreboard", nil)
	}
	g.act("end_stage", nil)

	compID := w.comp.ID.String()
	// Açık oturum (stage_results) varken: live → 409 competition_live; draft'a çekilse bile session_open.
	s.fail(http.MethodDelete, "/competitions/"+compID, obj{"confirm_title": "Yarışma"}, 409, "competition_live")
	require.NoError(t, testDB.Model(&models.Competition{}).Where("id = ?", w.comp.ID).Update("status", "finished").Error)
	s.fail(http.MethodDelete, "/competitions/"+compID, obj{"confirm_title": "Yarışma"}, 409, "session_open")
	g.act("finalize", nil)

	var nEvents int64
	require.NoError(t, testDB.Model(&models.ScoreEvent{}).Where("team_id = ?", w.teams[0].ID).Count(&nEvents).Error)
	require.Greater(t, nEvents, int64(0))
	// Oyun verisi olan grup silinemez.
	s.fail(http.MethodDelete, "/teams/"+w.teams[0].ID.String(), nil, 409, "team_has_history")
	// Oynanmış soru düzenlenemez/silinemez.
	s.fail(http.MethodDelete, "/questions/"+w.qs[0].ID.String(), nil, 409, "question_already_played")
	s.fail(http.MethodDelete, "/stages/"+w.stage.ID.String(), nil, 409, "stage_has_sessions")

	// Yanlış onay hiçbir şey silmez.
	s.fail(http.MethodDelete, "/competitions/"+compID, obj{"confirm_title": "x"}, 400, "confirmation_mismatch")
	require.NoError(t, testDB.Model(&models.ScoreEvent{}).Where("team_id = ?", w.teams[0].ID).Count(&nEvents).Error)
	assert.Greater(t, nEvents, int64(0))

	s.ok(http.MethodDelete, "/competitions/"+compID, obj{"confirm_title": "Yarışma"}, http.StatusOK)
	for name, model := range map[string]any{"competitions": &models.Competition{}, "stages": &models.Stage{}, "teams": &models.Team{},
		"questions": &models.Question{}, "options": &models.Option{}, "stage_teams": &models.StageTeam{}, "game_sessions": &models.GameSession{},
		"session_questions": &models.SessionQuestion{}, "answers": &models.Answer{}, "score_events": &models.ScoreEvent{},
		"player_devices": &models.PlayerDevice{}, "host_sessions": &models.HostSession{}, "display_keys": &models.DisplayKey{}} {
		var n int64
		require.NoError(t, testDB.Model(model).Count(&n).Error, name)
		// Diğer testlerden kalan veri olabilir; bu yarışmaya ait satır kalmamalı.
		switch name {
		case "competitions":
			require.NoError(t, testDB.Model(model).Where("id = ?", w.comp.ID).Count(&n).Error)
		case "stages":
			require.NoError(t, testDB.Model(model).Where("competition_id = ?", w.comp.ID).Count(&n).Error)
		case "teams":
			require.NoError(t, testDB.Model(model).Where("competition_id = ?", w.comp.ID).Count(&n).Error)
		case "score_events":
			require.NoError(t, testDB.Model(model).Where("stage_id = ?", w.stage.ID).Count(&n).Error)
		case "answers":
			require.NoError(t, testDB.Model(model).Where("team_id IN ?", []uuid.UUID{w.teams[0].ID, w.teams[1].ID, w.teams[2].ID}).Count(&n).Error)
		case "game_sessions":
			require.NoError(t, testDB.Model(model).Where("competition_id = ?", w.comp.ID).Count(&n).Error)
		case "questions":
			require.NoError(t, testDB.Model(model).Where("stage_id = ?", w.stage.ID).Count(&n).Error)
		default:
			continue
		}
		assert.Zero(t, n, name)
	}
}

func TestStudioDeleteBlockedByOpenSessionWhenNotLive(t *testing.T) {
	s := newStudioEnv(t)
	w := s.world
	g := w.startGame(w.hostLogin())
	_ = g
	require.NoError(t, testDB.Model(&models.Competition{}).Where("id = ?", w.comp.ID).Update("status", "draft").Error)
	s.fail(http.MethodDelete, "/competitions/"+w.comp.ID.String(), obj{"confirm_title": "Yarışma"}, 409, "session_open")
}

// ---- host PIN

func TestStudioHostPIN(t *testing.T) {
	buf := &syncBuffer{}
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug})))
	t.Cleanup(func() { slog.SetDefault(prev) })

	s := newStudioEnv(t)
	w := s.world
	cid := w.comp.ID.String()
	const newPIN = "739204"
	host := w.hostLogin() // testPIN ile açık oturum
	s.fail(http.MethodPut, "/competitions/"+cid+"/host-pin", obj{"pin": "123456"}, 400, "weak_pin")
	s.fail(http.MethodPut, "/competitions/"+cid+"/host-pin", obj{"pin": "111111"}, 400, "weak_pin")
	s.fail(http.MethodPut, "/competitions/"+cid+"/host-pin", obj{"pin": "12345"}, 400, "validation_failed")
	s.fail(http.MethodPut, "/competitions/"+cid+"/host-pin", obj{"pin": "123456789"}, 400, "validation_failed")
	s.fail(http.MethodPut, "/competitions/"+cid+"/host-pin", obj{"pin": "abcdef"}, 400, "validation_failed")
	s.fail(http.MethodPut, "/competitions/"+cid+"/host-pin", obj{"pin": 739204}, 400, "validation_failed")
	s.fail(http.MethodPut, "/competitions/"+uuid.NewString()+"/host-pin", obj{"pin": newPIN}, 404, "not_found")
	d := s.ok(http.MethodPut, "/competitions/"+cid+"/host-pin", obj{"pin": newPIN}, http.StatusOK)
	assert.Equal(t, true, d["host_pin_set"])
	assert.NotContains(t, fmt.Sprint(d), newPIN)

	// Eski host oturumu iptal; eski PIN geçmez; yeni PIN geçer.
	assert.Equal(t, http.StatusUnauthorized, w.call(http.MethodGet, "/host/game/state", host, nil).Code)
	errCode(t, w.call(http.MethodPost, "/host/sessions", "", obj{"competition_id": cid, "pin": testPIN}), 401, "invalid_pin")
	data(t, w.call(http.MethodPost, "/host/sessions", "", obj{"competition_id": cid, "pin": newPIN}), http.StatusCreated)
	assert.Equal(t, true, s.ok(http.MethodGet, "/competitions/"+cid, nil, 200)["host_pin_set"])

	// Sıfırlama: host girişi artık host_pin_not_set.
	s.ok(http.MethodDelete, "/competitions/"+cid+"/host-pin", nil, http.StatusOK)
	assert.Equal(t, false, s.ok(http.MethodGet, "/competitions/"+cid, nil, 200)["host_pin_set"])
	errCode(t, w.call(http.MethodPost, "/host/sessions", "", obj{"competition_id": cid, "pin": newPIN}), 409, "host_pin_not_set")
	s.fail(http.MethodDelete, "/competitions/"+uuid.NewString()+"/host-pin", nil, 404, "not_found")

	for _, hit := range containsAny(buf.String(), []string{newPIN, testPIN, "$2a$"}) {
		t.Errorf("log çıktısında PIN/özet: %q", hit)
	}
}

// ---- etap

func TestStudioStages(t *testing.T) {
	s := newStudioEnv(t)
	cid := s.newComp(nil)
	assert.Equal(t, []any{"fixed"}, decode(t, s.do(http.MethodGet, "/scoring-rules", nil))["data"])

	a := s.newStage(cid, "A", nil)
	b := s.newStage(cid, "B", obj{"advance_count": 2, "carry_points": true, "answer_mode": "both"})
	c := s.newStage(cid, "C", obj{"carry_points": true}) // advance_count yok → carry_points false
	assert.EqualValues(t, 0, a["position"])
	assert.EqualValues(t, 1, b["position"])
	assert.EqualValues(t, 2, c["position"])
	assert.Equal(t, "fixed", a["scoring_rule"])
	assert.Equal(t, true, b["carry_points"])
	assert.Equal(t, false, c["carry_points"])
	assert.Equal(t, "both", b["answer_mode"])
	assert.Equal(t, "pending", a["status"])

	s.fail(http.MethodPost, "/competitions/"+cid+"/stages", obj{"title": obj{"tr": "X"}, "scoring_rule": "bogus@9"}, 400, "validation_failed")
	s.fail(http.MethodPost, "/competitions/"+cid+"/stages", obj{"title": obj{"tr": "X"}, "advance_count": 0}, 400, "validation_failed")
	s.fail(http.MethodPost, "/competitions/"+cid+"/stages", obj{"title": obj{"tr": "X"}, "advance_count": 21}, 400, "validation_failed")
	s.fail(http.MethodPost, "/competitions/"+cid+"/stages", obj{"title": obj{"tr": "X"}, "answer_mode": "x"}, 400, "validation_failed")
	s.fail(http.MethodPost, "/competitions/"+cid+"/stages", obj{"title": obj{"en": "X"}}, 400, "missing_default_locale")
	s.fail(http.MethodPost, "/competitions/"+uuid.NewString()+"/stages", obj{"title": obj{"tr": "X"}}, 404, "not_found")

	// Patch: advance_count null → carry_points false; sonra yeniden aç.
	aid, bid, cidStage := a["id"].(string), b["id"].(string), c["id"].(string)
	d := s.ok(http.MethodPatch, "/stages/"+bid, obj{"advance_count": nil}, http.StatusOK)
	assert.Nil(t, d["advance_count"])
	assert.Equal(t, false, d["carry_points"])
	d = s.ok(http.MethodPatch, "/stages/"+bid, obj{"advance_count": 3, "carry_points": true, "answer_mode": nil, "title": obj{"tr": "B2"}}, http.StatusOK)
	assert.EqualValues(t, 3, d["advance_count"])
	assert.Equal(t, true, d["carry_points"])
	assert.Nil(t, d["answer_mode"])
	assert.Equal(t, "B2", d["title"].(obj)["tr"])
	s.fail(http.MethodPatch, "/stages/"+uuid.NewString(), obj{"title": obj{"tr": "x"}}, 404, "not_found")

	// Sıralama.
	list := listData(t, s.do(http.MethodGet, "/competitions/"+cid+"/stages", nil))
	assert.Equal(t, []string{aid, bid, cidStage}, ids(list, "id"))
	rev := s.do(http.MethodPut, "/competitions/"+cid+"/stages/order", obj{"stage_ids": []string{cidStage, aid, bid}})
	assert.Equal(t, []string{cidStage, aid, bid}, ids(listData(t, rev), "id"))
	s.fail(http.MethodPut, "/competitions/"+cid+"/stages/order", obj{"stage_ids": []string{aid, bid}}, 400, "order_mismatch")
	s.fail(http.MethodPut, "/competitions/"+cid+"/stages/order", obj{"stage_ids": []string{aid, aid, bid}}, 400, "order_mismatch")
	s.fail(http.MethodPut, "/competitions/"+cid+"/stages/order", obj{"stage_ids": []string{aid, bid, uuid.NewString()}}, 400, "order_mismatch")

	// Silme sonrası konumlar sıkışır.
	s.ok(http.MethodDelete, "/stages/"+aid, nil, http.StatusOK)
	list = listData(t, s.do(http.MethodGet, "/competitions/"+cid+"/stages", nil))
	assert.Equal(t, []string{cidStage, bid}, ids(list, "id"))
	assert.EqualValues(t, 0, list[0].(obj)["position"])
	assert.EqualValues(t, 1, list[1].(obj)["position"])
	s.fail(http.MethodDelete, "/stages/"+aid, nil, 404, "not_found")
}

func TestStudioStageLimitAndLiveRules(t *testing.T) {
	s := newStudioEnv(t)
	cid := s.newComp(nil)
	var last string
	for i := 0; i < 10; i++ {
		last = s.newStage(cid, fmt.Sprintf("E%d", i), nil)["id"].(string)
	}
	s.fail(http.MethodPost, "/competitions/"+cid+"/stages", obj{"title": obj{"tr": "11"}}, 409, "stage_limit")

	// Canlı etap: yalnızca başlık değişir.
	require.NoError(t, testDB.Model(&models.Stage{}).Where("id = ?", last).Update("status", "live").Error)
	s.fail(http.MethodPatch, "/stages/"+last, obj{"advance_count": 2}, 409, "stage_not_pending")
	s.fail(http.MethodPatch, "/stages/"+last, obj{"scoring_rule": "fixed", "answer_mode": "host"}, 409, "stage_not_pending")
	d := s.ok(http.MethodPatch, "/stages/"+last, obj{"title": obj{"tr": "Yeni ad"}, "scoring_rule": "fixed"}, http.StatusOK)
	assert.Equal(t, "Yeni ad", d["title"].(obj)["tr"])

	// Canlı yarışmada etap sıralaması yasak.
	require.NoError(t, testDB.Model(&models.Competition{}).Where("id = ?", cid).Update("status", "live").Error)
	list := listData(t, s.do(http.MethodGet, "/competitions/"+cid+"/stages", nil))
	s.fail(http.MethodPut, "/competitions/"+cid+"/stages/order", obj{"stage_ids": ids(list, "id")}, 409, "competition_live")
}

// ---- grup

func TestStudioTeams(t *testing.T) {
	s := newStudioEnv(t)
	cid := s.newComp(nil)

	// Otomatik kimlik: i. grup team-(i+1), şekil i mod 10, 10'dan sonra halka.
	var first []obj
	for i := 0; i < 12; i++ {
		first = append(first, s.newTeam(cid, fmt.Sprintf("G%d", i+1), nil))
	}
	shapes := []string{"circle", "square", "triangle", "diamond", "plus", "star", "triangle_down", "cross", "pentagon", "half_disc"}
	codes := map[string]bool{}
	for i, tm := range first {
		assert.Equal(t, fmt.Sprintf("team-%d", i+1), tm["color"])
		assert.Equal(t, shapes[i%10], tm["shape"])
		if i < 10 {
			assert.Equal(t, "solid", tm["fill"])
		} else {
			assert.Equal(t, "ring", tm["fill"])
		}
		code := tm["join_code"].(string)
		assert.Regexp(t, `^[0-9A-HJKMNP-TV-Z]{8}$`, code, "Crockford 8")
		codes[code] = true
		assert.EqualValues(t, 0, tm["device_count"])
	}
	assert.Len(t, codes, 12, "kodlar benzersiz")

	// Elle seçim ve kısmi seçim.
	m := s.newTeam(cid, "Elle", obj{"color": "team-20", "shape": "star", "fill": "ring"})
	assert.Equal(t, "team-20", m["color"])
	assert.Equal(t, "ring", m["fill"])

	// Doğrulama.
	for name, extra := range map[string]obj{"renk": {"color": "team-21"}, "renk0": {"color": "team-0"}, "renk biçimi": {"color": "team-01"},
		"şekil": {"shape": "hexagon"}, "dolgu": {"fill": "dashed"}, "logo yok": {"logo_asset_id": uuid.NewString()}} {
		t.Run(name, func(t *testing.T) {
			s.fail(http.MethodPost, "/competitions/"+cid+"/teams", mergeObj(obj{"name": obj{"tr": "X"}}, extra), 400, "validation_failed")
		})
	}
	s.fail(http.MethodPost, "/competitions/"+cid+"/teams", obj{"name": obj{"en": "X"}}, 400, "missing_default_locale")
	s.fail(http.MethodPost, "/competitions/"+cid+"/teams", obj{"name": obj{"tr": strings.Repeat("a", 81)}}, 400, "validation_failed")
	s.fail(http.MethodPost, "/competitions/"+uuid.NewString()+"/teams", obj{"name": obj{"tr": "X"}}, 404, "not_found")

	// Logo türü: ses medyası logo olamaz.
	audioID, _ := s.world.newMedia("audio", "ses.mp3")
	imgID, _ := s.world.newMedia("image", "logo.png")
	s.fail(http.MethodPost, "/competitions/"+cid+"/teams", obj{"name": obj{"tr": "X"}, "logo_asset_id": audioID.String()}, 400, "asset_kind_mismatch")
	withLogo := s.newTeam(cid, "Logolu", obj{"logo_asset_id": imgID.String()})
	assert.Equal(t, imgID.String(), withLogo["logo_asset_id"])

	// Üst sınır 40.
	n := int64(0)
	require.NoError(t, testDB.Model(&models.Team{}).Where("competition_id = ?", cid).Count(&n).Error)
	for i := n; i < 40; i++ {
		s.newTeam(cid, fmt.Sprintf("D%d", i), nil)
	}
	s.fail(http.MethodPost, "/competitions/"+cid+"/teams", obj{"name": obj{"tr": "41"}}, 409, "team_limit")

	// Liste join_code ve device_count taşır.
	list := listData(t, s.do(http.MethodGet, "/competitions/"+cid+"/teams", nil))
	assert.Len(t, list, 40)
	assert.NotEmpty(t, list[0].(obj)["join_code"])
	assert.Contains(t, list[0], "device_count")

	// Patch: ad ve logo; logo null ile temizlenir.
	id := withLogo["id"].(string)
	d := s.ok(http.MethodPatch, "/teams/"+id, obj{"name": obj{"tr": "Yeni Ad"}, "logo_asset_id": nil}, http.StatusOK)
	assert.Equal(t, "Yeni Ad", d["name"].(obj)["tr"])
	assert.Nil(t, d["logo_asset_id"])
	s.fail(http.MethodPatch, "/teams/"+id, obj{"logo_asset_id": audioID.String()}, 400, "asset_kind_mismatch")
	s.fail(http.MethodPatch, "/teams/"+uuid.NewString(), obj{"name": obj{"tr": "x"}}, 404, "not_found")
	s.ok(http.MethodDelete, "/teams/"+id, nil, http.StatusOK)
	s.fail(http.MethodDelete, "/teams/"+id, nil, 404, "not_found")
}

func mergeObj(a, b obj) obj {
	for k, v := range b {
		a[k] = v
	}
	return a
}

func TestStudioStageTeamsAndIdentityConflicts(t *testing.T) {
	s := newStudioEnv(t)
	cid := s.newComp(nil)
	stage := s.newStage(cid, "E1", nil)["id"].(string)
	stage2 := s.newStage(cid, "E2", nil)["id"].(string)
	t1 := s.newTeam(cid, "A", nil)["id"].(string)
	t2 := s.newTeam(cid, "B", nil)["id"].(string)
	t3 := s.newTeam(cid, "C", nil)["id"].(string)

	set := s.ok(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": []string{t3, t1, t2}}, http.StatusOK)
	_ = set
	list := listData(t, s.do(http.MethodGet, "/stages/"+stage+"/teams", nil))
	assert.Equal(t, []string{t3, t1, t2}, ids(list, "team_id"))
	for i, it := range list {
		assert.EqualValues(t, i, it.(obj)["position"])
		assert.Equal(t, "active", it.(obj)["status"])
		assert.Equal(t, "manual", it.(obj)["entry"])
		assert.NotNil(t, it.(obj)["team"])
	}
	// Yeniden sıralama + çıkarma.
	rec := s.do(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": []string{t2, t3}})
	assert.Equal(t, []string{t2, t3}, ids(listData(t, rec), "team_id"))

	// Çakışma: aynı renk ya da aynı şekil+dolgu aynı etapta olamaz.
	dupColor := s.newTeam(cid, "Dup", obj{"color": "team-1", "shape": "cross", "fill": "ring"})["id"].(string)
	s.fail(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": []string{t1, dupColor}}, 409, "team_color_taken")
	dupShape := s.newTeam(cid, "DupS", obj{"color": "team-18", "shape": "circle", "fill": "solid"})["id"].(string)
	s.fail(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": []string{t1, dupShape}}, 409, "team_shape_taken")
	// Etap başka etap serbest: aynı çift başka etapta olabilir.
	s.ok(http.MethodPut, "/stages/"+stage2+"/teams", obj{"team_ids": []string{dupShape}}, http.StatusOK)

	// PATCH: grubun bulunduğu etapta çakışma.
	s.ok(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": []string{t1, t2}}, http.StatusOK) // t1=team-1 circle solid, t2=team-2 square solid
	s.fail(http.MethodPatch, "/teams/"+t2, obj{"color": "team-1"}, 409, "team_color_taken")
	s.fail(http.MethodPatch, "/teams/"+t2, obj{"shape": "circle"}, 409, "team_shape_taken")
	d := s.ok(http.MethodPatch, "/teams/"+t2, obj{"shape": "circle", "fill": "ring"}, http.StatusOK)
	assert.Equal(t, "circle", d["shape"])
	// Hiçbir etapta olmayan grup serbestçe değişir.
	s.ok(http.MethodPatch, "/teams/"+dupColor, obj{"color": "team-1"}, http.StatusOK)

	// Doğrulama.
	s.fail(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": []string{t1, t1}}, 400, "validation_failed")
	s.fail(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": []string{uuid.NewString()}}, 400, "validation_failed")
	s.fail(http.MethodPut, "/stages/"+uuid.NewString()+"/teams", obj{"team_ids": []string{}}, 404, "not_found")
	other := s.newComp(nil)
	foreign := s.newTeam(other, "Yabancı", nil)["id"].(string)
	s.fail(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": []string{foreign}}, 400, "validation_failed")

	// Grup silinince etap konumları sıkışır.
	s.ok(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": []string{t1, t2, t3}}, http.StatusOK)
	s.ok(http.MethodDelete, "/teams/"+t1, nil, http.StatusOK)
	list = listData(t, s.do(http.MethodGet, "/stages/"+stage+"/teams", nil))
	assert.Equal(t, []string{t2, t3}, ids(list, "team_id"))
	assert.EqualValues(t, 0, list[0].(obj)["position"])
	assert.EqualValues(t, 1, list[1].(obj)["position"])
}

func TestStudioStageTeamLimitAndEditability(t *testing.T) {
	s := newStudioEnv(t)
	cid := s.newComp(nil)
	stage := s.newStage(cid, "E1", nil)["id"].(string)
	var teams []string
	for i := 0; i < 21; i++ {
		// 21 grup: yarışma düzeyinde 40'a kadar serbest; kimlikler otomatik benzersiz (0..19) + sarma.
		extra := obj{}
		if i == 20 {
			extra = obj{"color": "team-1", "shape": "circle", "fill": "solid"}
		}
		teams = append(teams, s.newTeam(cid, fmt.Sprintf("G%d", i), extra)["id"].(string))
	}
	s.fail(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": teams}, 400, "stage_team_limit")
	s.ok(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": teams[:20]}, http.StatusOK)

	// Tamamlanmış etap düzenlenemez.
	require.NoError(t, testDB.Model(&models.Stage{}).Where("id = ?", stage).Update("status", "completed").Error)
	s.fail(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": teams[:2]}, 409, "stage_not_editable")
	require.NoError(t, testDB.Model(&models.Stage{}).Where("id = ?", stage).Update("status", "pending").Error)

	// Önceki etaptan gelen (advanced) kayıt çıkarılamaz.
	require.NoError(t, testDB.Model(&models.StageTeam{}).Where("stage_id = ? AND team_id = ?", stage, teams[0]).Update("entry", "advanced").Error)
	s.fail(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": teams[1:5]}, 409, "stage_not_editable")
	s.ok(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": teams[:5]}, http.StatusOK)
	// Gruplu etapta kimliksiz sızıntı yok: bir etapta oturumu olan gruba silme 409.
}

func TestStudioStageTeamsAddOnlyDuringOpenSession(t *testing.T) {
	s := newStudioEnv(t)
	w := s.world
	g := w.startGame(w.hostLogin()) // lobby
	extra := s.newTeam(w.comp.ID.String(), "Geç Gelen", obj{"color": "team-9", "shape": "star", "fill": "ring"})["id"].(string)
	all := []string{w.teams[0].ID.String(), w.teams[1].ID.String(), w.teams[2].ID.String()}
	stage := w.stage.ID.String()

	// Çıkarma yönü yasak; ekleme serbest; mevcut sıra korunur.
	s.fail(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": all[:2]}, 409, "stage_not_editable")
	rec := s.do(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": append([]string{all[2], all[0], all[1]}, extra)})
	got := listData(t, rec)
	assert.Equal(t, append(append([]string{}, all...), extra), ids(got, "team_id"), "mevcut konumlar korunur, yeni sona eklenir")
	assert.EqualValues(t, 3, got[3].(obj)["position"])

	// Soru gösterilince (answering vb.) düzenleme kapalı.
	g.act("show_question", nil)
	s.fail(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": append(all, extra)}, 409, "stage_not_editable")
	// Oturumu olan etapta silme.
	s.fail(http.MethodDelete, "/teams/"+extra, nil, 409, "stage_not_editable")
	s.fail(http.MethodDelete, "/stages/"+stage, nil, 409, "stage_has_sessions")
}

func TestStudioRotateCode(t *testing.T) {
	s := newStudioEnv(t)
	w := s.world
	tok := w.join(0)
	old := w.teams[0].JoinCode
	// Cihaz sayısı listede görünür.
	list := listData(t, s.do(http.MethodGet, "/competitions/"+w.comp.ID.String()+"/teams", nil))
	var count any
	for _, it := range list {
		if it.(obj)["id"] == w.teams[0].ID.String() {
			count = it.(obj)["device_count"]
			assert.Equal(t, old, it.(obj)["join_code"])
		}
	}
	assert.EqualValues(t, 1, count)
	assert.Equal(t, http.StatusOK, w.call(http.MethodGet, "/play/state", tok, nil).Code)

	d := s.ok(http.MethodPost, "/teams/"+w.teams[0].ID.String()+"/rotate-code", nil, http.StatusOK)
	code := d["join_code"].(string)
	assert.NotEqual(t, old, code)
	assert.Regexp(t, `^[0-9A-HJKMNP-TV-Z]{8}$`, code)
	// Cihaz iptal; eski kod geçmez; yeni kod geçer.
	assert.Equal(t, http.StatusUnauthorized, w.call(http.MethodGet, "/play/state", tok, nil).Code)
	errCode(t, w.call(http.MethodPost, "/play/join", "", obj{"code": old}), 404, "invalid_code")
	data(t, w.call(http.MethodPost, "/play/join", "", obj{"code": code}), http.StatusCreated)
	s.fail(http.MethodPost, "/teams/"+uuid.NewString()+"/rotate-code", nil, 404, "not_found")
}

// ---- soru

func TestStudioQuestionCreateValidation(t *testing.T) {
	s := newStudioEnv(t)
	cid := s.newComp(obj{"content_locales": []string{"tr", "en"}})
	stage := s.newStage(cid, "E1", nil)["id"].(string)
	opts := func(correct ...bool) []obj {
		var o []obj
		for i, c := range correct {
			o = append(o, obj{"text": obj{"tr": fmt.Sprintf("S%d", i)}, "is_correct": c})
		}
		return o
	}
	base := func(extra obj) obj {
		return mergeObj(obj{"text": obj{"tr": "Soru?"}, "options": opts(true, false)}, extra)
	}
	cases := []struct {
		name   string
		body   obj
		status int
		code   string
	}{
		{"tek şık", base(obj{"options": opts(true)}), 400, "option_count"},
		{"yedi şık", base(obj{"options": opts(true, false, false, false, false, false, false)}), 400, "option_count"},
		{"şıksız", base(obj{"options": []obj{}}), 400, "option_count"},
		{"doğru yok", base(obj{"options": opts(false, false)}), 400, "exactly_one_correct_required"},
		{"iki doğru", base(obj{"options": opts(true, true, false)}), 400, "exactly_one_correct_required"},
		{"metin yok", base(obj{"text": obj{}}), 400, "missing_default_locale"},
		{"varsayılan dil yok", base(obj{"text": obj{"en": "Question?"}}), 400, "missing_default_locale"},
		{"soru 281 rune", base(obj{"text": obj{"tr": strings.Repeat("ç", 281)}}), 400, "validation_failed"},
		{"pasaj 601 rune", base(obj{"passage": obj{"tr": strings.Repeat("ç", 601)}}), 400, "validation_failed"},
		{"pasajda varsayılan dil yok", base(obj{"passage": obj{"en": "poem"}}), 400, "missing_default_locale"},
		{"şık 141 rune", base(obj{"options": []obj{{"text": obj{"tr": strings.Repeat("a", 141)}, "is_correct": true}, {"text": obj{"tr": "b"}}}}), 400, "validation_failed"},
		{"şık metni boş", base(obj{"options": []obj{{"text": obj{"tr": " "}, "is_correct": true}, {"text": obj{"tr": "b"}}}}), 400, "missing_default_locale"},
		{"desteklenmeyen dil", base(obj{"text": obj{"tr": "S", "de": "F"}}), 400, "unsupported_locale"},
		{"süre 4", base(obj{"time_limit_sec": 4}), 400, "validation_failed"},
		{"süre 301", base(obj{"time_limit_sec": 301}), 400, "validation_failed"},
		{"puan 0", base(obj{"points": 0}), 400, "validation_failed"},
		{"puan 10001", base(obj{"points": 10001}), 400, "validation_failed"},
		{"tip", base(obj{"type": "free_text"}), 400, "validation_failed"},
		{"cevap modu", base(obj{"answer_mode": "all"}), 400, "validation_failed"},
		{"medya yok", base(obj{"audio_asset_id": uuid.NewString()}), 400, "validation_failed"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s.fail(http.MethodPost, "/stages/"+stage+"/questions", tc.body, tc.status, tc.code)
		})
	}
	s.fail(http.MethodPost, "/stages/"+uuid.NewString()+"/questions", base(nil), 404, "not_found")

	// Medya türü uyumu.
	audioID, _ := s.world.newMedia("audio", "a.mp3")
	imgID, _ := s.world.newMedia("image", "i.png")
	s.fail(http.MethodPost, "/stages/"+stage+"/questions", base(obj{"audio_asset_id": imgID.String()}), 400, "asset_kind_mismatch")
	s.fail(http.MethodPost, "/stages/"+stage+"/questions", base(obj{"image_asset_id": audioID.String()}), 400, "asset_kind_mismatch")
	s.fail(http.MethodPost, "/stages/"+stage+"/questions", base(obj{"options": []obj{
		{"text": obj{"tr": "a"}, "is_correct": true, "audio_asset_id": imgID.String()}, {"text": obj{"tr": "b"}}}}), 400, "asset_kind_mismatch")
	ok := s.ok(http.MethodPost, "/stages/"+stage+"/questions", base(obj{"audio_asset_id": audioID.String(), "image_asset_id": imgID.String()}), http.StatusCreated)
	assert.Equal(t, audioID.String(), ok["audio_asset_id"])
	assert.Equal(t, imgID.String(), ok["image_asset_id"])

	// Sınırlarda başarı; varsayılanlar; pasajda satır sonları korunur.
	passage := "Bir şiir\n\n  ikinci dörtlük\r\nüçüncü\tsatır  "
	max := base(obj{"text": obj{"tr": strings.Repeat("ç", 280)}, "passage": obj{"tr": passage},
		"explanation": obj{"tr": "Neden"}, "options": []obj{
			{"text": obj{"tr": strings.Repeat("a", 140)}, "is_correct": true}, {"text": obj{"tr": "b"}}, {"text": obj{"tr": "c"}},
			{"text": obj{"tr": "d"}}, {"text": obj{"tr": "e"}}, {"text": obj{"tr": "f"}}}})
	d := s.ok(http.MethodPost, "/stages/"+stage+"/questions", max, http.StatusCreated)
	assert.EqualValues(t, 20, d["time_limit_sec"])
	assert.EqualValues(t, 10, d["points"])
	assert.Equal(t, "multiple_choice", d["type"])
	assert.Equal(t, "Bir şiir\n\n  ikinci dörtlük\nüçüncü\tsatır", d["passage"].(obj)["tr"])
	assert.Len(t, d["options"], 6)
	assert.Equal(t, false, d["played"])
	assert.EqualValues(t, 1, d["position"])
	correct := 0
	for i, o := range d["options"].([]any) {
		assert.EqualValues(t, i, o.(obj)["position"])
		if o.(obj)["is_correct"] == true {
			correct++
		}
	}
	assert.Equal(t, 1, correct)
}

func TestStudioQuestionUpdateKeepsOptionIDs(t *testing.T) {
	s := newStudioEnv(t)
	cid := s.newComp(nil)
	stage := s.newStage(cid, "E1", nil)["id"].(string)
	q := s.newQuestion(stage, "İlk?")
	qid := q["id"].(string)
	o := q["options"].([]any)
	id0, id1, id2 := o[0].(obj)["id"].(string), o[1].(obj)["id"].(string), o[2].(obj)["id"].(string)
	created := o[1].(obj)["position"]
	assert.EqualValues(t, 1, created)

	// Yer değiştir: id1 başa, id0 sona (yeni doğru), id2 silinir, yeni şık eklenir.
	body := obj{"text": obj{"tr": "Değişti?"}, "time_limit_sec": 30, "points": 25, "options": []obj{
		{"id": id1, "text": obj{"tr": "Bir"}, "is_correct": false},
		{"text": obj{"tr": "Yeni"}, "is_correct": false},
		{"id": id0, "text": obj{"tr": "Sıfır"}, "is_correct": true},
	}}
	d := s.ok(http.MethodPut, "/questions/"+qid, body, http.StatusOK)
	got := d["options"].([]any)
	require.Len(t, got, 3)
	assert.Equal(t, id1, got[0].(obj)["id"])
	assert.Equal(t, id0, got[2].(obj)["id"])
	assert.NotEqual(t, id2, got[1].(obj)["id"])
	assert.NotEmpty(t, got[1].(obj)["id"])
	assert.Equal(t, true, got[2].(obj)["is_correct"])
	assert.Equal(t, "Değişti?", d["text"].(obj)["tr"])
	assert.EqualValues(t, 30, d["time_limit_sec"])
	assert.EqualValues(t, 25, d["points"])

	// Başkasının/yok şık kimliği, tekrarlı kimlik.
	bad := mergeObj(obj{}, body)
	bad["options"] = []obj{{"id": uuid.NewString(), "text": obj{"tr": "x"}, "is_correct": true}, {"text": obj{"tr": "y"}}}
	s.fail(http.MethodPut, "/questions/"+qid, bad, 400, "validation_failed")
	bad["options"] = []obj{{"id": id0, "text": obj{"tr": "x"}, "is_correct": true}, {"id": id0, "text": obj{"tr": "y"}}}
	s.fail(http.MethodPut, "/questions/"+qid, bad, 400, "validation_failed")
	s.fail(http.MethodPut, "/questions/"+uuid.NewString(), body, 404, "not_found")
	// Başarısız PUT durumu bozmaz.
	again := s.ok(http.MethodGet, "/questions/"+qid, nil, http.StatusOK)
	assert.Len(t, again["options"], 3)

	// PUT tam değiştirmedir: gönderilmeyen alanlar varsayılana döner.
	d = s.ok(http.MethodPut, "/questions/"+qid, qBody("Yalın?", 1, 2), http.StatusOK)
	assert.EqualValues(t, 20, d["time_limit_sec"])
	assert.EqualValues(t, 10, d["points"])
	assert.Nil(t, d["passage"])
}

func TestStudioQuestionListOrderDuplicateDelete(t *testing.T) {
	s := newStudioEnv(t)
	cid := s.newComp(nil)
	st1 := s.newStage(cid, "E1", nil)["id"].(string)
	st2 := s.newStage(cid, "E2", nil)["id"].(string)
	q1 := s.newQuestion(st1, "Bir")["id"].(string)
	q2 := s.newQuestion(st1, "İki")["id"].(string)
	q3 := s.newQuestion(st1, "Üç")["id"].(string)

	list := listData(t, s.do(http.MethodGet, "/stages/"+st1+"/questions", nil))
	assert.Equal(t, []string{q1, q2, q3}, ids(list, "id"))
	assert.Equal(t, false, list[0].(obj)["played"])
	// Admin ucu doğru şık işaretini döner.
	assert.Equal(t, true, list[0].(obj)["options"].([]any)[0].(obj)["is_correct"])

	rec := s.do(http.MethodPut, "/stages/"+st1+"/questions/order", obj{"question_ids": []string{q3, q1, q2}})
	assert.Equal(t, []string{q3, q1, q2}, ids(listData(t, rec), "id"))
	s.fail(http.MethodPut, "/stages/"+st1+"/questions/order", obj{"question_ids": []string{q3, q1}}, 400, "order_mismatch")
	s.fail(http.MethodPut, "/stages/"+st1+"/questions/order", obj{"question_ids": []string{q3, q3, q1}}, 400, "order_mismatch")

	// Kopya: aynı etapta sona; başka etaba; başka yarışmanın etabına yasak.
	d := s.ok(http.MethodPost, "/questions/"+q1+"/duplicate", nil, http.StatusCreated)
	assert.NotEqual(t, q1, d["id"])
	assert.EqualValues(t, 3, d["position"])
	assert.Equal(t, st1, d["stage_id"])
	assert.Equal(t, "Bir", d["text"].(obj)["tr"])
	o1 := s.ok(http.MethodGet, "/questions/"+q1, nil, 200)["options"].([]any)
	o2 := d["options"].([]any)
	require.Len(t, o2, len(o1))
	assert.NotEqual(t, o1[0].(obj)["id"], o2[0].(obj)["id"])
	assert.Equal(t, o1[0].(obj)["is_correct"], o2[0].(obj)["is_correct"])
	d2 := s.ok(http.MethodPost, "/questions/"+q2+"/duplicate", obj{"target_stage_id": st2}, http.StatusCreated)
	assert.Equal(t, st2, d2["stage_id"])
	assert.EqualValues(t, 0, d2["position"])
	otherStage := s.newStage(s.newComp(nil), "X", nil)["id"].(string)
	s.fail(http.MethodPost, "/questions/"+q2+"/duplicate", obj{"target_stage_id": otherStage}, 400, "validation_failed")
	s.fail(http.MethodPost, "/questions/"+q2+"/duplicate", obj{"target_stage_id": uuid.NewString()}, 400, "validation_failed")
	s.fail(http.MethodPost, "/questions/"+uuid.NewString()+"/duplicate", nil, 404, "not_found")

	// Silme konumları sıkıştırır.
	s.ok(http.MethodDelete, "/questions/"+q3, nil, http.StatusOK)
	list = listData(t, s.do(http.MethodGet, "/stages/"+st1+"/questions", nil))
	require.Len(t, list, 3)
	for i, it := range list {
		assert.EqualValues(t, i, it.(obj)["position"])
	}
	s.fail(http.MethodDelete, "/questions/"+q3, nil, 404, "not_found")
}

func TestStudioQuestionLimit(t *testing.T) {
	s := newStudioEnv(t)
	cid := s.newComp(nil)
	stage := s.newStage(cid, "E1", nil)["id"].(string)
	sid := uuid.MustParse(stage)
	rows := make([]models.Question, 200)
	for i := range rows {
		rows[i] = models.Question{StageID: sid, Position: int16(i), Text: models.LocalizedText{"tr": "q"}, TimeLimitSec: 20, Points: 10}
	}
	require.NoError(t, testDB.Create(&rows).Error)
	s.fail(http.MethodPost, "/stages/"+stage+"/questions", qBody("201", 0, 2), 409, "question_limit")
	s.fail(http.MethodPost, "/questions/"+rows[0].ID.String()+"/duplicate", nil, 409, "question_limit")
}

func TestStudioPlayedQuestionIsLocked(t *testing.T) {
	s := newStudioEnv(t)
	w := s.world
	g := w.startGame(w.hostLogin())
	g.act("show_question", nil) // soru 0 gösterildi → oynanmış
	played := w.qs[0].ID.String()
	unplayed := w.qs[1].ID.String()

	list := listData(t, s.do(http.MethodGet, "/stages/"+w.stage.ID.String()+"/questions", nil))
	assert.Equal(t, true, list[0].(obj)["played"])
	assert.Equal(t, false, list[1].(obj)["played"])

	body := qBody("Değiştirilmiş?", 1, 3)
	s.fail(http.MethodPut, "/questions/"+played, body, 409, "question_already_played")
	s.fail(http.MethodDelete, "/questions/"+played, nil, 409, "question_already_played")
	// Kopyalamak serbesttir (düzenlemenin tek yolu).
	s.ok(http.MethodPost, "/questions/"+played+"/duplicate", nil, http.StatusCreated)
	// Oynanmamış soru canlı etapta düzenlenebilir; yeni soru eklenebilir (E20).
	d := s.ok(http.MethodPut, "/questions/"+unplayed, body, http.StatusOK)
	assert.Equal(t, "Değiştirilmiş?", d["text"].(obj)["tr"])
	s.newQuestion(w.stage.ID.String(), "Canlıda eklendi")
	s.ok(http.MethodDelete, "/questions/"+unplayed, nil, http.StatusOK)
}

// ---- yetki ve önbellek

func TestStudioRoleChecks(t *testing.T) {
	s := newStudioEnv(t)
	w := s.world
	host, player := w.hostLogin(), w.join(0)
	display := w.displayKey(host)
	for _, tok := range []string{host, player, display} {
		for _, rt := range []struct{ method, path string }{
			{http.MethodGet, "/competitions"}, {http.MethodPost, "/competitions"}, {http.MethodGet, "/competitions/" + w.comp.ID.String()},
			{http.MethodGet, "/competitions/" + w.comp.ID.String() + "/teams"}, {http.MethodGet, "/questions/" + w.qs[0].ID.String()},
			{http.MethodPost, "/teams/" + w.teams[0].ID.String() + "/rotate-code"}, {http.MethodGet, "/stages/" + w.stage.ID.String() + "/questions"},
			{http.MethodPut, "/competitions/" + w.comp.ID.String() + "/host-pin"},
		} {
			errCode(t, w.call(rt.method, rt.path, tok, obj{}), 403, "forbidden")
		}
	}
	errCode(t, w.call(http.MethodGet, "/competitions", "", nil), 401, "unauthorized")
	rec := s.do(http.MethodGet, "/questions/"+w.qs[0].ID.String(), nil)
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
	// Host hâlâ kendi yarışmasının oyun ucuna erişir; stüdyo ucu kapalıdır (rol ayrımı).
	assert.Equal(t, http.StatusOK, w.call(http.MethodGet, "/host/game/state", host, nil).Code)
}

func TestStudioEditsDoNotLeakAnswersToPlayAndDisplay(t *testing.T) {
	s := newStudioEnv(t)
	w := s.world
	host := w.hostLogin()
	player, display := w.join(0), w.displayKey(host)
	g := w.startGame(host)
	st := g.act("show_question", nil)
	_ = st
	// Admin canlıda başka bir soruyu düzenlerken play/display yanıtlarında şık işareti ya da
	// doğru şık kimliği bulunmaz.
	d := s.ok(http.MethodPut, "/questions/"+w.qs[2].ID.String(), qBody("Gizli?", 2, 3), http.StatusOK)
	correct := ""
	for _, o := range d["options"].([]any) {
		if o.(obj)["is_correct"] == true {
			correct = o.(obj)["id"].(string)
		}
	}
	require.NotEmpty(t, correct)
	for _, tok := range []struct{ path, tok string }{{"/play/state", player}, {"/display/state", display}} {
		body := w.call(http.MethodGet, tok.path, tok.tok, nil).Body.String()
		assert.NotContains(t, body, "is_correct", tok.path)
		assert.NotContains(t, body, correct, tok.path)
		assert.NotContains(t, body, "Gizli?", tok.path+": gösterilmemiş sorunun metni")
		assert.NotContains(t, body, "join_code", tok.path)
	}
}

// Eşzamanlı soru ekleme: konumlar benzersiz ve boşluksuz kalır (etap satırı kilidi).
func TestStudioConcurrentQuestionCreate(t *testing.T) {
	s := newStudioEnv(t)
	stage := s.newStage(s.newComp(nil), "E1", nil)["id"].(string)
	const n = 8
	var wg sync.WaitGroup
	codes := make([]int, n)
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			codes[i] = s.do(http.MethodPost, "/stages/"+stage+"/questions", qBody(fmt.Sprintf("Soru %d", i), 0, 2)).Code
		}(i)
	}
	wg.Wait()
	for _, c := range codes {
		assert.Equal(t, http.StatusCreated, c)
	}
	list := listData(t, s.do(http.MethodGet, "/stages/"+stage+"/questions", nil))
	require.Len(t, list, n)
	for i, it := range list {
		assert.EqualValues(t, i, it.(obj)["position"])
	}
}
