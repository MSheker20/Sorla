package controllers_test

import (
	"fmt"
	"net/http"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Faz 2 parça 2d: çok etaplı ilerleme (PC §4.3, §6.5, §6.6) HTTP üzerinden.
// Yarışma tamamen admin API'siyle kurulur, host API'siyle oynanır.

type msGame struct {
	*studioEnv
	comp, stage1, stage2 string
	teams                []string
	host                 string
}

// buildTwoStage 4 gruplu, iki etaplı, her etapta CSV ile içe aktarılmış 20 soruluk yarışmayı kurar
// ve ready yapar. Etap 1: advance_count=adv, carry_points=carry. answer_mode=host.
func buildTwoStage(t *testing.T, adv int, carry bool) *msGame {
	t.Helper()
	s := newStudioEnv(t)
	s.fastLimit = true
	m := &msGame{studioEnv: s}
	m.comp = s.newComp(obj{"answer_mode": "host"})
	m.stage1 = s.newStage(m.comp, "Eleme", obj{"advance_count": adv, "carry_points": carry})["id"].(string)
	m.stage2 = s.newStage(m.comp, "Final", nil)["id"].(string)
	for i := 1; i <= 4; i++ {
		m.teams = append(m.teams, s.newTeam(m.comp, fmt.Sprintf("Grup %d", i), nil)["id"].(string))
	}
	s.ok(http.MethodPut, "/stages/"+m.stage1+"/teams", obj{"team_ids": m.teams}, http.StatusOK)
	csv := csvBytes(t, validRows(20))
	for _, st := range []string{m.stage1, m.stage2} {
		d := data(t, s.upload("/stages/"+st+"/questions/import?mode=commit", "q.csv", csv, s.tok), http.StatusCreated)
		require.EqualValues(t, 20, d["imported_count"])
	}
	s.ok(http.MethodPut, "/competitions/"+m.comp+"/host-pin", obj{"pin": testPIN}, http.StatusOK)
	rep := s.ok(http.MethodGet, "/competitions/"+m.comp+"/readiness", nil, http.StatusOK)
	require.Equal(t, true, rep["ready"], fmt.Sprint(rep["problems"]))
	require.Equal(t, "ready", s.ok(http.MethodPost, "/competitions/"+m.comp+"/ready", nil, http.StatusOK)["status"])
	d := data(t, s.call(http.MethodPost, "/host/sessions", "", obj{"competition_id": m.comp, "pin": testPIN, "label": "tablet"}), http.StatusCreated)
	m.host = d["host_token"].(string)
	return m
}

func (m *msGame) start(stage string) *gameCtx {
	m.t.Helper()
	d := data(m.t, m.call(http.MethodPost, "/host/game/sessions", m.host, obj{"stage_id": stage, "request_id": uuid.NewString()}), http.StatusCreated)
	g := &gameCtx{w: m.world, host: m.host}
	g.absorb(d)
	return g
}

// ask bir soruyu oynar: correct kümesindeki grup indeksleri doğru, wrong kümesindekiler yanlış cevaplar.
func (m *msGame) ask(g *gameCtx, correct, wrong []int) {
	m.t.Helper()
	g.act("show_question", nil)
	st := g.act("start_timer", nil)
	sq, ok, bad := g.sqID(st), g.correctOption(st), g.wrongOption(st)
	base := "/host/game/" + g.sid + "/answers"
	post := func(team int, opt string) {
		data(m.t, m.call(http.MethodPost, base, m.host, obj{"sq_id": sq, "team_id": m.teams[team], "option_id": opt, "request_id": uuid.NewString()}), http.StatusCreated)
	}
	for _, i := range correct {
		post(i, ok)
	}
	for _, i := range wrong {
		post(i, bad)
	}
	g.act("close", nil)
	g.act("reveal", nil)
	g.act("show_scoreboard", nil)
}

func (m *msGame) stageTeams(stage string) []obj {
	m.t.Helper()
	var out []obj
	for _, it := range listData(m.t, m.do(http.MethodGet, "/stages/"+stage+"/teams", nil)) {
		out = append(out, it.(obj))
	}
	return out
}

func (m *msGame) carryEvents(sid string) []obj {
	m.t.Helper()
	var out []obj
	for _, it := range listData(m.t, m.call(http.MethodGet, "/host/game/"+sid+"/score-events", m.host, nil)) {
		if e := it.(obj); e["kind"] == "carry_in" {
			out = append(out, e)
		}
	}
	return out
}

// Kabul senaryosu (ROADMAP Faz 2): seed benzeri kurulum, 2 etap 4 grup, ilk 2 grup finale.
func TestAcceptanceTwoStageFourTeamsFromScratch(t *testing.T) {
	m := buildTwoStage(t, 2, true)
	assert.Equal(t, "ready", m.status(m.comp))

	// ---- Etap 1: puanlar 45 / 30 / 15 / 0 (her soru 15 puan)
	g := m.start(m.stage1)
	assert.Equal(t, "live", m.status(m.comp))
	// İkinci etap, ilk etap bitmeden açılamaz.
	errCode(t, m.call(http.MethodPost, "/host/game/sessions", m.host, obj{"stage_id": m.stage2, "request_id": uuid.NewString()}), http.StatusConflict, "session_open")
	m.ask(g, []int{0, 1, 2}, []int{3})
	m.ask(g, []int{0, 1}, []int{2, 3})
	m.ask(g, []int{0}, []int{1, 2, 3})
	st := g.act("end_stage", nil)
	res := st["results"].(obj)
	assert.Nil(t, res["tie"])
	rank := res["ranking"].([]any)
	require.Len(t, rank, 4)
	wantTotals := []float64{45, 30, 15, 0}
	for i, r := range rank {
		assert.Equal(t, m.teams[i], r.(obj)["team_id"])
		assert.Equal(t, wantTotals[i], r.(obj)["total"])
		assert.EqualValues(t, i+1, r.(obj)["rank"])
	}
	st = g.act("finalize", nil)
	assert.Equal(t, "finished", st["session"].(obj)["status"])
	assert.Equal(t, "live", m.status(m.comp), "son etap değil")

	// Etap 1 grup durumları.
	s1 := m.stageTeams(m.stage1)
	require.Len(t, s1, 4)
	for i, want := range []string{"advanced", "advanced", "eliminated", "eliminated"} {
		assert.Equal(t, want, s1[i]["status"], "grup %d", i)
		assert.EqualValues(t, i+1, s1[i]["final_rank"])
	}
	// Etap 2'ye yalnız ilk iki grup eklendi.
	s2 := m.stageTeams(m.stage2)
	require.Len(t, s2, 2)
	for i, tm := range s2 {
		assert.Equal(t, m.teams[i], tm["team_id"])
		assert.Equal(t, "advanced", tm["entry"])
		assert.Equal(t, "active", tm["status"])
	}
	stages := listData(t, m.do(http.MethodGet, "/competitions/"+m.comp+"/stages", nil))
	assert.Equal(t, "completed", stages[0].(obj)["status"])

	// ---- Etap 2: carry_in 45 ve 30; grup 1 iki soru kazanır → 30+30 = 60 > 45.
	g2 := m.start(m.stage2)
	carry := m.carryEvents(g2.sid)
	require.Len(t, carry, 2)
	got := map[string]float64{}
	for _, c := range carry {
		got[c["team_id"].(string)] = c["delta"].(float64)
	}
	assert.Equal(t, map[string]float64{m.teams[0]: 45, m.teams[1]: 30}, got)
	m.ask(g2, []int{1}, []int{0})
	m.ask(g2, []int{1}, []int{0})
	st = g2.act("end_stage", nil)
	rank = st["results"].(obj)["ranking"].([]any)
	require.Len(t, rank, 2)
	assert.Equal(t, m.teams[1], rank[0].(obj)["team_id"])
	assert.Equal(t, 60.0, rank[0].(obj)["total"])
	assert.Equal(t, 45.0, rank[1].(obj)["total"])
	st = g2.act("finalize", nil)
	assert.Equal(t, "finished", st["session"].(obj)["status"])
	assert.Equal(t, "finished", m.status(m.comp), "son etap finalize → yarışma finished")
	s2 = m.stageTeams(m.stage2)
	assert.EqualValues(t, 1, s2[1]["final_rank"])
	assert.EqualValues(t, 2, s2[0]["final_rank"])

	// Bitmiş yarışmada yeni oturum açılamaz.
	rec := m.call(http.MethodPost, "/host/game/sessions", m.host, obj{"stage_id": m.stage2, "request_id": uuid.NewString()})
	assert.GreaterOrEqual(t, rec.Code, 400)
}

func TestAcceptanceCarryPointsOff(t *testing.T) {
	m := buildTwoStage(t, 2, false)
	g := m.start(m.stage1)
	m.ask(g, []int{0, 1, 2}, []int{3})
	m.ask(g, []int{0, 1}, []int{2, 3})
	m.ask(g, []int{0}, []int{1, 2, 3})
	g.act("end_stage", nil)
	g.act("finalize", nil)
	g2 := m.start(m.stage2)
	assert.Empty(t, m.carryEvents(g2.sid))
	st := g2.hostState()
	for _, tm := range st["teams"].([]any) {
		assert.Equal(t, 0.0, tm.(obj)["total"])
	}
}

// HTTP: tie_unresolved 409; geçersiz seçimler 400; geçerli seçim 200; durum yazılmaz.
func TestHTTPFinalizeTieResolution(t *testing.T) {
	m := buildTwoStage(t, 2, false)
	g := m.start(m.stage1)
	m.ask(g, []int{0, 1}, []int{2, 3})
	m.ask(g, []int{0, 2}, []int{1, 3})
	m.ask(g, []int{3}, []int{0, 1, 2}) // g0:30 g1:15 g2:15 g3:15 → 2. sırada üçlü eşitlik, 1 slot
	// g3 bir soruyu doğru bildi; 3 soru: g0 30, g1 15, g2 15, g3 15.
	st := g.act("end_stage", nil)
	tie := st["results"].(obj)["tie"].(obj)
	assert.EqualValues(t, 2, tie["rank"])
	assert.EqualValues(t, 1, tie["slots"])
	assert.Len(t, tie["team_ids"], 3)

	errCode(t, g.actWith("finalize", g.version, uuid.NewString(), nil), http.StatusConflict, "tie_unresolved")
	errCode(t, g.actWith("finalize", g.version, uuid.NewString(), obj{"tie_resolution": nil}), http.StatusConflict, "tie_unresolved")
	bad := []any{
		obj{"advancing_team_ids": []string{}},
		obj{"advancing_team_ids": []string{m.teams[0]}},
		obj{"advancing_team_ids": []string{m.teams[1], m.teams[2]}},
		obj{"advancing_team_ids": []string{m.teams[1], m.teams[1]}},
		obj{"advancing_team_ids": []string{uuid.NewString()}},
	}
	for i, b := range bad {
		assert.Equal(t, http.StatusBadRequest, g.actWith("finalize", g.version, uuid.NewString(), obj{"tie_resolution": b}).Code, "kötü seçim %d", i)
	}
	for _, s1 := range m.stageTeams(m.stage1) {
		assert.Equal(t, "active", s1["status"])
	}
	assert.Empty(t, m.stageTeams(m.stage2))

	rec := g.actWith("finalize", g.version, uuid.NewString(), obj{"tie_resolution": obj{"advancing_team_ids": []string{m.teams[3]}}})
	d := data(t, rec, http.StatusOK)
	assert.Equal(t, "finished", d["state"].(obj)["session"].(obj)["status"])
	s2 := m.stageTeams(m.stage2)
	require.Len(t, s2, 2)
	assert.ElementsMatch(t, []string{m.teams[0], m.teams[3]}, []string{s2[0]["team_id"].(string), s2[1]["team_id"].(string)})
}

// HTTP: eşitlik sorusu yolu ve reopen_stage.
func TestHTTPTieBreakerQuestionViaReopen(t *testing.T) {
	m := buildTwoStage(t, 1, false)
	g := m.start(m.stage1)
	m.ask(g, []int{0, 1}, []int{2, 3})
	g.act("end_stage", nil)
	errCode(t, g.actWith("finalize", g.version, uuid.NewString(), nil), http.StatusConflict, "tie_unresolved")
	g.act("reopen_stage", nil)
	m.ask(g, []int{1}, []int{0, 2, 3})
	st := g.act("end_stage", nil)
	assert.Nil(t, st["results"].(obj)["tie"])
	g.act("finalize", nil)
	s2 := m.stageTeams(m.stage2)
	require.Len(t, s2, 1)
	assert.Equal(t, m.teams[1], s2[0]["team_id"])
	// Tek grup kaldı: ikinci etap açılamaz.
	errCode(t, m.call(http.MethodPost, "/host/game/sessions", m.host, obj{"stage_id": m.stage2, "request_id": uuid.NewString()}), http.StatusConflict, "not_enough_teams")
}

// İki host cihazı aynı anda finalize: tek sonuç.
func TestHTTPConcurrentFinalize(t *testing.T) {
	m := buildTwoStage(t, 2, true)
	g := m.start(m.stage1)
	m.ask(g, []int{0, 1, 2}, []int{3})
	m.ask(g, []int{0, 1}, []int{2, 3})
	g.act("end_stage", nil)

	const n = 5
	codesOut := make([]int, n)
	applied := make([]any, n)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			<-start
			rec := g.actWith("finalize", g.version, uuid.NewString(), nil)
			codesOut[i] = rec.Code
			if rec.Code == http.StatusOK {
				applied[i] = decode(t, rec)["data"].(obj)["applied"]
			}
		}(i)
	}
	close(start)
	wg.Wait()
	nApplied := 0
	for i := 0; i < n; i++ {
		switch codesOut[i] {
		case http.StatusOK:
			if applied[i] == true {
				nApplied++
			}
		case http.StatusConflict:
		default:
			t.Fatalf("beklenmeyen durum %d", codesOut[i])
		}
	}
	assert.Equal(t, 1, nApplied)
	assert.Len(t, m.stageTeams(m.stage2), 2)
	g2 := m.start(m.stage2)
	assert.Len(t, m.carryEvents(g2.sid), 2)
}
