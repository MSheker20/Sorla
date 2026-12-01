package controllers_test

import (
	"net/http"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Yarışma yaşam döngüsü, kopyalama, cevap modu çözümlemesi, withdraw ve cihaz uçları
// (PC §3.3, §4.6, §8.3, §8.4). Gerçek test veritabanı + HTTP üzerinden.

func codes(items any) []string {
	var out []string
	for _, it := range items.([]any) {
		out = append(out, it.(obj)["code"].(string))
	}
	return out
}

func (s *studioEnv) status(compID string) string {
	s.t.Helper()
	return s.ok(http.MethodGet, "/competitions/"+compID, nil, http.StatusOK)["status"].(string)
}

// readyComp API ile iki gruplu, tek etaplı, tek soruluk yarışma kurar (readiness sağlanır).
func (s *studioEnv) readyComp() (comp, stage string) {
	s.t.Helper()
	comp = s.newComp(nil)
	stage = s.newStage(comp, "Etap 1", nil)["id"].(string)
	s.newQuestion(stage, "Soru 1")
	t1 := s.newTeam(comp, "A", nil)["id"].(string)
	t2 := s.newTeam(comp, "B", nil)["id"].(string)
	s.ok(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": []string{t1, t2}}, http.StatusOK)
	return comp, stage
}

func TestReadinessReportAndReady(t *testing.T) {
	s := newStudioEnv(t)
	comp := s.newComp(nil)

	rep := s.ok(http.MethodGet, "/competitions/"+comp+"/readiness", nil, http.StatusOK)
	assert.Equal(t, false, rep["ready"])
	assert.Equal(t, []string{"no_stages"}, codes(rep["problems"]))
	assert.Contains(t, codes(rep["warnings"]), "host_pin_not_set")
	s.fail(http.MethodPost, "/competitions/"+comp+"/ready", nil, http.StatusUnprocessableEntity, "competition_not_ready")
	assert.Equal(t, "draft", s.status(comp))

	stage := s.newStage(comp, "Etap 1", nil)["id"].(string)
	rep = s.ok(http.MethodGet, "/competitions/"+comp+"/readiness", nil, http.StatusOK)
	assert.ElementsMatch(t, []string{"stage_no_questions", "not_enough_teams"}, codes(rep["problems"]))
	for _, p := range rep["problems"].([]any) {
		assert.Equal(t, "stage", p.(obj)["ref_type"])
		assert.Equal(t, stage, p.(obj)["ref_id"])
	}

	q := s.newQuestion(stage, "Soru 1")["id"].(string)
	t1 := s.newTeam(comp, "A", nil)["id"].(string)
	t2 := s.newTeam(comp, "B", nil)["id"].(string)
	s.ok(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": []string{t1, t2}}, http.StatusOK)
	rep = s.ok(http.MethodGet, "/competitions/"+comp+"/readiness", nil, http.StatusOK)
	assert.Equal(t, true, rep["ready"])
	assert.Empty(t, rep["problems"])
	// İçerik dilleri tr+en; etap/soru/grup yalnızca tr → çeviri uyarısı (hata değil).
	var trans int
	for _, w := range rep["warnings"].([]any) {
		if w.(obj)["code"] == "missing_translation" {
			assert.Equal(t, "en", w.(obj)["locale"])
			trans++
		}
	}
	assert.Greater(t, trans, 0)

	// Soru şıkları bozulursa (tek şık) sorun çıkar ve ready reddedilir.
	require.NoError(t, testDB.Exec(`DELETE FROM options WHERE id IN (SELECT id FROM options WHERE question_id = ? AND is_correct = false LIMIT 2)`, q).Error)
	rep = s.ok(http.MethodGet, "/competitions/"+comp+"/readiness", nil, http.StatusOK)
	assert.Equal(t, false, rep["ready"])
	assert.Equal(t, []string{"option_count"}, codes(rep["problems"]))
	assert.Equal(t, q, rep["problems"].([]any)[0].(obj)["ref_id"])
	s.fail(http.MethodPost, "/competitions/"+comp+"/ready", nil, http.StatusUnprocessableEntity, "competition_not_ready")
	s.fail(http.MethodGet, "/competitions/"+uuid.NewString()+"/readiness", nil, http.StatusNotFound, "not_found")
}

func TestReadinessAdvanceRules(t *testing.T) {
	s := newStudioEnv(t)
	comp, stage1 := s.readyComp()
	stage2 := s.newStage(comp, "Etap 2", nil)["id"].(string)
	s.newQuestion(stage2, "Soru 2")
	// ilerleme sayısı gruptan çok → uyarı; son etapta ilerleme → sorun.
	s.ok(http.MethodPatch, "/stages/"+stage1, obj{"advance_count": 2}, http.StatusOK)
	rep := s.ok(http.MethodGet, "/competitions/"+comp+"/readiness", nil, http.StatusOK)
	assert.Contains(t, codes(rep["warnings"]), "advance_count_covers_all_teams")
	assert.NotContains(t, codes(rep["problems"]), "not_enough_teams", "yalnızca ilk etabın grup sayısı denetlenir")
	s.ok(http.MethodPatch, "/stages/"+stage2, obj{"advance_count": 1}, http.StatusOK)
	rep = s.ok(http.MethodGet, "/competitions/"+comp+"/readiness", nil, http.StatusOK)
	assert.Contains(t, codes(rep["problems"]), "advance_without_next_stage")
}

func TestLifecycleDraftReadyAndAutoDemote(t *testing.T) {
	s := newStudioEnv(t)
	comp, stage := s.readyComp()

	s.fail(http.MethodPost, "/competitions/"+comp+"/draft", nil, http.StatusConflict, "invalid_status") // draft → draft
	s.fail(http.MethodPost, "/competitions/"+comp+"/finish", nil, http.StatusConflict, "invalid_status")
	s.fail(http.MethodPost, "/competitions/"+comp+"/archive", nil, http.StatusConflict, "invalid_status")
	s.fail(http.MethodPost, "/competitions/"+comp+"/unarchive", nil, http.StatusConflict, "invalid_status")

	assert.Equal(t, "ready", s.ok(http.MethodPost, "/competitions/"+comp+"/ready", nil, http.StatusOK)["status"])
	s.fail(http.MethodPost, "/competitions/"+comp+"/ready", nil, http.StatusConflict, "invalid_status")

	// PIN ve yarışma ayarı (başlık dışı) düzenlemesi ready'yi bozmaz.
	s.ok(http.MethodPut, "/competitions/"+comp+"/host-pin", obj{"pin": testPIN}, http.StatusOK)
	s.ok(http.MethodPatch, "/competitions/"+comp, obj{"description": obj{"tr": "açıklama"}}, http.StatusOK)
	assert.Equal(t, "ready", s.status(comp))

	// Etap/grup/soru/şık/başlık düzenlemesi → draft.
	edits := []struct {
		name string
		do   func()
	}{
		{"yeni soru", func() { s.newQuestion(stage, "Soru 2") }},
		{"etap başlığı", func() { s.ok(http.MethodPatch, "/stages/"+stage, obj{"title": obj{"tr": "Yeni"}}, http.StatusOK) }},
		{"yeni grup", func() { s.newTeam(comp, "C", nil) }},
		{"yarışma başlığı", func() {
			s.ok(http.MethodPatch, "/competitions/"+comp, obj{"title": obj{"tr": "Yeni başlık"}}, http.StatusOK)
		}},
	}
	for _, e := range edits {
		if s.status(comp) != "ready" {
			s.ok(http.MethodPost, "/competitions/"+comp+"/ready", nil, http.StatusOK)
		}
		e.do()
		assert.Equal(t, "draft", s.status(comp), e.name)
	}

	s.ok(http.MethodPost, "/competitions/"+comp+"/ready", nil, http.StatusOK)
	assert.Equal(t, "draft", s.ok(http.MethodPost, "/competitions/"+comp+"/draft", nil, http.StatusOK)["status"])
	s.fail(http.MethodPost, "/competitions/"+uuid.NewString()+"/ready", nil, http.StatusNotFound, "not_found")
}

func TestLifecycleLiveFinishArchiveAbort(t *testing.T) {
	s := newStudioEnv(t)
	comp := s.comp.ID.String()
	abort := "/competitions/" + comp + "/sessions/current/abort"

	s.fail(http.MethodPost, abort, obj{"confirm": "ABORT"}, http.StatusNotFound, "no_open_session")
	s.fail(http.MethodPost, "/competitions/"+comp+"/finish", nil, http.StatusConflict, "invalid_status") // ready

	host := s.hostLogin()
	g := s.startGame(host)
	assert.Equal(t, "live", s.status(comp))
	s.fail(http.MethodPost, "/competitions/"+comp+"/finish", nil, http.StatusConflict, "session_open")
	s.fail(http.MethodPost, "/competitions/"+comp+"/draft", nil, http.StatusConflict, "competition_has_sessions")
	s.fail(http.MethodPost, abort, obj{"confirm": "abort"}, http.StatusBadRequest, "confirmation_mismatch")
	s.fail(http.MethodPost, abort, obj{}, http.StatusBadRequest, "confirmation_mismatch")
	// Host belirteci admin ucuna giremez.
	errCode(t, s.call(http.MethodPost, abort, host, obj{"confirm": "ABORT"}), http.StatusForbidden, "forbidden")

	s.ok(http.MethodPost, abort, obj{"confirm": "ABORT"}, http.StatusOK)
	var sess models.GameSession
	require.NoError(t, testDB.Where("id = ?", g.sid).Take(&sess).Error)
	assert.Equal(t, models.StatusAborted, sess.Status)
	var tr models.SessionTransition
	require.NoError(t, testDB.Where("session_id = ? AND action = ?", g.sid, "abort").Take(&tr).Error)
	assert.Equal(t, models.ActorAdmin, *tr.ActorType)
	s.fail(http.MethodPost, abort, obj{"confirm": "ABORT"}, http.StatusNotFound, "no_open_session")
	s.fail(http.MethodPost, "/competitions/"+comp+"/draft", nil, http.StatusConflict, "competition_has_sessions")

	// Oturum kapandı: finish → archive → unarchive.
	assert.Equal(t, "finished", s.ok(http.MethodPost, "/competitions/"+comp+"/finish", nil, http.StatusOK)["status"])
	s.fail(http.MethodPost, "/competitions/"+comp+"/finish", nil, http.StatusConflict, "invalid_status")
	s.fail(http.MethodPost, "/competitions/"+comp+"/unarchive", nil, http.StatusConflict, "invalid_status")
	assert.Equal(t, "archived", s.ok(http.MethodPost, "/competitions/"+comp+"/archive", nil, http.StatusOK)["status"])
	s.fail(http.MethodPost, "/competitions/"+comp+"/archive", nil, http.StatusConflict, "invalid_status")
	assert.Equal(t, "finished", s.ok(http.MethodPost, "/competitions/"+comp+"/unarchive", nil, http.StatusOK)["status"])
}

func TestCloneCompetition(t *testing.T) {
	s := newStudioEnv(t)
	w := s.world
	// Kaynakta oturum, cevap ve puan olsun; medya referansı ve çekilmiş grup da.
	img, _ := w.newMedia("image", "a.png")
	require.NoError(t, testDB.Model(&models.Question{}).Where("id = ?", w.qs[0].ID).Update("image_asset_id", img).Error)
	require.NoError(t, testDB.Model(&models.Stage{}).Where("id = ?", w.stage.ID).Update("answer_mode", "both").Error)
	require.NoError(t, testDB.Model(&models.StageTeam{}).Where("stage_id = ? AND team_id = ?", w.stage.ID, w.teams[2].ID).Update("status", "withdrawn").Error)
	host := w.hostLogin()
	player := w.join(0)
	g := w.startGame(host)
	st := g.act("show_question", nil)
	st = g.act("start_timer", nil)
	data(t, w.answer(player, g.sqID(st), g.correctOption(st), uuid.NewString()), http.StatusCreated)
	g.act("close", nil)
	g.act("reveal", nil)
	var srcEvents int64
	require.NoError(t, testDB.Model(&models.ScoreEvent{}).Where("session_id = ?", g.sid).Count(&srcEvents).Error)
	require.Greater(t, srcEvents, int64(0))

	src := w.comp.ID.String()
	cp := s.ok(http.MethodPost, "/competitions/"+src+"/clone", nil, http.StatusCreated)
	id := cp["id"].(string)
	assert.NotEqual(t, src, id)
	assert.Equal(t, "draft", cp["status"])
	assert.Equal(t, obj{"tr": "Yarışma (prova)", "en": "Contest (rehearsal)"}, cp["title"])
	assert.Equal(t, false, cp["host_pin_set"])
	assert.Equal(t, "players", cp["answer_mode"])

	// Kopyada oturum/cevap/puan/host/cihaz/display kaydı yok.
	var n int64
	for _, q := range []string{
		`SELECT count(*) FROM game_sessions WHERE competition_id = ?`,
		`SELECT count(*) FROM answers a JOIN game_sessions g ON g.id = a.session_id WHERE g.competition_id = ?`,
		`SELECT count(*) FROM score_events e JOIN game_sessions g ON g.id = e.session_id WHERE g.competition_id = ?`,
		`SELECT count(*) FROM host_sessions WHERE competition_id = ?`,
		`SELECT count(*) FROM player_devices WHERE competition_id = ?`,
		`SELECT count(*) FROM display_keys WHERE competition_id = ?`,
	} {
		require.NoError(t, testDB.Raw(q, id).Scan(&n).Error, q)
		assert.Zero(t, n, q)
	}
	// Kaynak etkilenmedi.
	var after int64
	require.NoError(t, testDB.Model(&models.ScoreEvent{}).Where("session_id = ?", g.sid).Count(&after).Error)
	assert.Equal(t, srcEvents, after)

	stages := listData(t, s.do(http.MethodGet, "/competitions/"+id+"/stages", nil))
	require.Len(t, stages, 1)
	cs := stages[0].(obj)
	assert.Equal(t, "pending", cs["status"])
	assert.Equal(t, "both", cs["answer_mode"])
	assert.Equal(t, float64(3), cs["question_count"])
	assert.Equal(t, float64(2), cs["team_count"], "çekilmiş grup kopyalanmaz")
	assert.NotEqual(t, w.stage.ID.String(), cs["id"])

	qs := listData(t, s.do(http.MethodGet, "/stages/"+cs["id"].(string)+"/questions", nil))
	require.Len(t, qs, 3)
	q0 := qs[0].(obj)
	assert.Equal(t, img.String(), q0["image_asset_id"], "medya aynı kayda referans verir")
	assert.NotEqual(t, w.qs[0].ID.String(), q0["id"])
	require.Len(t, q0["options"], 3)
	correct := 0
	for _, o := range q0["options"].([]any) {
		if o.(obj)["is_correct"] == true {
			correct++
		}
	}
	assert.Equal(t, 1, correct)

	teams := listData(t, s.do(http.MethodGet, "/competitions/"+id+"/teams", nil))
	require.Len(t, teams, 3)
	srcCodes := map[string]bool{}
	for _, tm := range w.teams {
		srcCodes[tm.JoinCode] = true
	}
	for _, tm := range teams {
		assert.False(t, srcCodes[tm.(obj)["join_code"].(string)], "her gruba yeni katılım kodu")
	}
	var mediaCount int64
	require.NoError(t, testDB.Model(&models.MediaAsset{}).Where("id = ?", img).Count(&mediaCount).Error)
	assert.Equal(t, int64(1), mediaCount)

	// Kopya ready yapılabilir; silme akışıyla silinir.
	s.ok(http.MethodPost, "/competitions/"+id+"/ready", nil, http.StatusOK)
	s.ok(http.MethodPost, "/competitions/"+id+"/draft", nil, http.StatusOK)
	s.ok(http.MethodDelete, "/competitions/"+id, obj{"confirm_title": "Yarışma (prova)"}, http.StatusOK)
	s.fail(http.MethodGet, "/competitions/"+id, nil, http.StatusNotFound, "not_found")
	s.fail(http.MethodPost, "/competitions/"+uuid.NewString()+"/clone", nil, http.StatusNotFound, "not_found")
}

func TestStageTeamWithdraw(t *testing.T) {
	s := newStudioEnv(t)
	w := s.world
	path := func(team int) string {
		return "/stages/" + w.stage.ID.String() + "/teams/" + w.teams[team].ID.String() + "/withdraw"
	}
	host := w.hostLogin()
	players := []string{w.join(0), w.join(1)}
	g := w.startGame(host)
	st := g.act("show_question", nil)
	st = g.act("start_timer", nil)
	sq, correct := g.sqID(st), g.correctOption(st)
	data(t, w.answer(players[0], sq, correct, uuid.NewString()), http.StatusCreated)

	// reason zorunlu.
	s.fail(http.MethodPost, path(0), obj{}, http.StatusBadRequest, "validation_failed")
	s.fail(http.MethodPost, path(0), obj{"reason": "   "}, http.StatusBadRequest, "validation_failed")
	// Başka yarışmanın etabı host için 404.
	other := s.newComp(nil)
	otherStage := s.newStage(other, "X", nil)["id"].(string)
	errCode(t, w.call(http.MethodPost, "/stages/"+otherStage+"/teams/"+w.teams[0].ID.String()+"/withdraw", host, obj{"reason": "x"}), http.StatusNotFound, "not_found")
	errCode(t, w.call(http.MethodPost, "/stages/"+w.stage.ID.String()+"/teams/"+uuid.NewString()+"/withdraw", host, obj{"reason": "x"}), http.StatusNotFound, "not_found")
	// Oyuncu belirteci giremez.
	errCode(t, w.call(http.MethodPost, path(0), players[0], obj{"reason": "x"}), http.StatusForbidden, "forbidden")

	// Host grup 0'ı çeker (cevap vermişti): yeni cevap 403 team_not_in_stage, cevabı puanlanmaz.
	d := data(t, w.call(http.MethodPost, path(0), host, obj{"reason": "ayrıldı"}), http.StatusOK)
	assert.Equal(t, "withdrawn", d["status"])
	assert.Equal(t, w.teams[0].ID.String(), d["team_id"])
	var row models.StageTeam
	require.NoError(t, testDB.Where("stage_id = ? AND team_id = ?", w.stage.ID, w.teams[0].ID).Take(&row).Error)
	assert.NotNil(t, row.WithdrawnAt)
	errCode(t, w.answer(players[0], sq, correct, uuid.NewString()), http.StatusForbidden, "team_not_in_stage")
	data(t, w.answer(players[1], sq, correct, uuid.NewString()), http.StatusCreated)
	// İdempotent.
	data(t, w.call(http.MethodPost, path(0), host, obj{"reason": "tekrar"}), http.StatusOK)
	g.act("close", nil)
	g.act("reveal", nil)
	var ev int64
	require.NoError(t, testDB.Model(&models.ScoreEvent{}).Where("session_id = ? AND team_id = ?", g.sid, w.teams[0].ID).Count(&ev).Error)
	assert.Zero(t, ev, "çekilen grubun cevabı puanlanmaz")

	// Admin de çekebilir.
	assert.Equal(t, "withdrawn", s.ok(http.MethodPost, path(1), obj{"reason": "admin"}, http.StatusOK)["status"])

	// Tamamlanmış etapta 409 stage_finalized.
	require.NoError(t, testDB.Model(&models.Stage{}).Where("id = ?", w.stage.ID).Update("status", "completed").Error)
	s.fail(http.MethodPost, path(2), obj{"reason": "geç"}, http.StatusConflict, "stage_finalized")
}

func TestDeviceEndpointsAdminOrHost(t *testing.T) {
	s := newStudioEnv(t)
	w := s.world
	host := w.hostLogin()
	w.join(0)
	team := w.teams[0].ID.String()

	list := listData(t, s.do(http.MethodGet, "/teams/"+team+"/devices", nil))
	require.Len(t, list, 1)
	assert.Equal(t, list, listData(t, w.call(http.MethodGet, "/teams/"+team+"/devices", host, nil)))
	dev := list[0].(obj)["id"].(string)

	// Başka yarışmanın hostu ve olmayan grup (admin) için 404.
	s.fail(http.MethodGet, "/teams/"+uuid.NewString()+"/devices", nil, http.StatusNotFound, "not_found")
	other := newWorld(t)
	errCode(t, w.call(http.MethodGet, "/teams/"+team+"/devices", other.hostLogin(), nil), http.StatusNotFound, "not_found")

	s.ok(http.MethodDelete, "/teams/"+team+"/devices/"+dev, nil, http.StatusOK)
	s.fail(http.MethodDelete, "/teams/"+team+"/devices/"+dev, nil, http.StatusNotFound, "not_found")
	assert.Empty(t, listData(t, s.do(http.MethodGet, "/teams/"+team+"/devices", nil)))
	player := w.join(0)
	errCode(t, w.call(http.MethodGet, "/teams/"+team+"/devices", player, nil), http.StatusForbidden, "forbidden")
}

// ---- cevap modu (PC §4.6)

func TestAnswerModeStageQuestionAdminFields(t *testing.T) {
	s := newStudioEnv(t)
	comp := s.newComp(nil)
	stage := s.newStage(comp, "E", obj{"answer_mode": "host"})
	assert.Equal(t, "host", stage["answer_mode"])
	sid := stage["id"].(string)
	assert.Equal(t, "both", s.ok(http.MethodPatch, "/stages/"+sid, obj{"answer_mode": "both"}, http.StatusOK)["answer_mode"])
	assert.Nil(t, s.ok(http.MethodPatch, "/stages/"+sid, obj{"answer_mode": nil}, http.StatusOK)["answer_mode"], "null miras demektir")
	s.fail(http.MethodPatch, "/stages/"+sid, obj{"answer_mode": "everyone"}, http.StatusBadRequest, "validation_failed")

	qb := qBody("Soru", 0, 3)
	qb["answer_mode"] = "players"
	q := s.ok(http.MethodPost, "/stages/"+sid+"/questions", qb, http.StatusCreated)
	assert.Equal(t, "players", q["answer_mode"])
	qb["answer_mode"] = nil
	assert.Nil(t, s.ok(http.MethodPut, "/questions/"+q["id"].(string), qb, http.StatusOK)["answer_mode"])
	qb["answer_mode"] = "x"
	s.fail(http.MethodPut, "/questions/"+q["id"].(string), qb, http.StatusBadRequest, "validation_failed")
}

// TestAnswerModeResolutionIntegration her düzeyde (yarışma, etap, soru) üç modu dener; alt düzey
// üst düzeyi ezer (üst düzeyler farklı "tuzak" modla doldurulur). Etkin mod gösterimde dondurulur
// ve cevap kabul yolunda uygulanır.
func TestAnswerModeResolutionIntegration(t *testing.T) {
	modes := []string{models.ModePlayers, models.ModeHost, models.ModeBoth}
	other := func(m string, not ...string) string {
		for _, c := range []string{models.ModeHost, models.ModeBoth, models.ModePlayers} {
			if c == m {
				continue
			}
			skip := false
			for _, n := range not {
				skip = skip || c == n
			}
			if !skip {
				return c
			}
		}
		return ""
	}
	for _, level := range []string{"competition", "stage", "question"} {
		for _, mode := range modes {
			t.Run(level+"/"+mode, func(t *testing.T) {
				w := newWorld(t)
				mode := mode
				cm := models.ModePlayers
				var sm, qm *string
				d1 := other(mode)
				d2 := other(mode, d1)
				switch level {
				case "competition":
					cm = mode
				case "stage":
					cm, sm = d1, &mode
				case "question":
					cm, sm, qm = d1, &d2, &mode
				}
				require.NoError(t, testDB.Model(&models.Competition{}).Where("id = ?", w.comp.ID).Update("answer_mode", cm).Error)
				require.NoError(t, testDB.Model(&models.Stage{}).Where("id = ?", w.stage.ID).Update("answer_mode", sm).Error)
				require.NoError(t, testDB.Model(&models.Question{}).Where("id = ?", w.qs[0].ID).Update("answer_mode", qm).Error)
				assertAnswerMode(t, w, mode)
			})
		}
	}
	t.Run("players_enabled=false zorlar host", func(t *testing.T) {
		w := newWorld(t)
		require.NoError(t, testDB.Model(&models.Competition{}).Where("id = ?", w.comp.ID).Updates(map[string]any{"answer_mode": models.ModeBoth, "players_enabled": false}).Error)
		assertAnswerMode(t, w, models.ModeHost)
	})
}

func assertAnswerMode(t *testing.T, w *world, want string) {
	t.Helper()
	host := w.hostLogin()
	player := w.join(0)
	g := w.startGame(host)
	st := g.act("show_question", nil)
	st = g.act("start_timer", nil)
	assert.Equal(t, want, st["question"].(obj)["answer_mode"])
	sq, opt := g.sqID(st), g.correctOption(st)

	rec := w.answer(player, sq, opt, uuid.NewString())
	if want == models.ModeHost {
		errCode(t, rec, http.StatusConflict, "answer_mode_forbids_players")
	} else {
		data(t, rec, http.StatusCreated)
	}
	hostRec := g.hostAnswer(1, sq, opt)
	if want == models.ModePlayers {
		errCode(t, hostRec, http.StatusConflict, "answer_mode_forbids_host")
	} else {
		data(t, hostRec, http.StatusCreated)
	}
}
