package controllers_test

import (
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// gfDelta izin listesinin büyük final farkıdır; Remove alt anahtarları da düşürür.
type gfDelta struct {
	Base   string   `json:"base"`
	Remove []string `json:"remove"`
	Add    []string `json:"add"`
}

// gfChecker büyük finalde bir anın play (her grup) ve display yanıtını denetler.
type gfChecker struct {
	t     *testing.T
	rw    *rich
	cl    leakClients
	allow allowlist
	delta map[string]map[string]gfDelta
	seen  map[string]bool
}

func newGFChecker(t *testing.T, rw *rich, cl leakClients, seen map[string]bool) *gfChecker {
	raw, err := os.ReadFile("testdata/leak_allowlist.json")
	require.NoError(t, err)
	var a struct {
		GrandFinal map[string]map[string]gfDelta `json:"grand_final"`
	}
	require.NoError(t, json.Unmarshal(raw, &a))
	return &gfChecker{t: t, rw: rw, cl: cl, allow: loadAllowlist(t), delta: a.GrandFinal, seen: seen}
}

func (c *gfChecker) want(aud, moment string) []string {
	d, ok := c.delta[aud][moment]
	require.True(c.t, ok, "grand_final.%s.%s izin listesinde yok", aud, moment)
	base := c.allow.Play[d.Base]
	if aud == "display" {
		base = c.allow.Display[d.Base]
	}
	require.NotNil(c.t, base, d.Base)
	out := append([]string{}, d.Add...)
	for _, k := range base {
		drop := false
		for _, r := range d.Remove {
			drop = drop || k == r || strings.HasPrefix(k, r+".")
		}
		if !drop {
			out = append(out, k)
		}
	}
	return out
}

// check anahtar kümesini karşılaştırır ve display'de görünen grup numaralarını sırasıyla döner.
func (c *gfChecker) check(moment string) (numbers []int, disp obj) {
	c.t.Helper()
	c.seen[moment] = true
	rec := c.rw.call(http.MethodGet, "/display/state", c.cl.display, nil)
	disp = data(c.t, rec, http.StatusOK)
	extra, missing := diff(dataPaths(c.t, rec), c.want("display", moment))
	assert.Empty(c.t, extra, "%s display: fazla anahtar", moment)
	assert.Empty(c.t, missing, "%s display: eksik anahtar", moment)
	for _, tm := range disp["teams"].([]any) {
		numbers = append(numbers, int(tm.(obj)["number"].(float64)))
	}
	play := c.rw.call(http.MethodGet, "/play/state", c.cl.players[0], nil)
	extra, missing = diff(dataPaths(c.t, play), c.want("play", moment))
	assert.Empty(c.t, extra, "%s play: fazla anahtar", moment)
	assert.Empty(c.t, missing, "%s play: eksik anahtar", moment)
	return numbers, disp
}

// hiddenFrom gövdede bu grupların adı ve kimliği geçmemeli.
func (c *gfChecker) hiddenFrom(body, label string, teams ...int) {
	c.t.Helper()
	for _, i := range teams {
		assert.Empty(c.t, containsAny(body, []string{c.rw.teams[i].ID.String(), `"` + c.rw.teams[i].Name["tr"] + `"`}), "%s: grup %d sızdı", label, i+1)
	}
}

func (c *gfChecker) body(aud, tok string) string {
	return c.rw.call(http.MethodGet, "/"+aud+"/state", tok, nil).Body.String()
}

func grandFinalWorld(t *testing.T, cfg worldCfg, points ...int) *rich {
	rw := buildRich(t, cfg)
	require.NoError(t, testDB.Model(&models.Game{}).Where("id = ?", rw.gm.ID).Update("grand_final", true).Error)
	require.NoError(t, testDB.Model(&models.GameStage{}).Where("id = ?", rw.stage.ID).Update("advance_count", nil).Error)
	for i, p := range points {
		require.NoError(t, testDB.Model(&models.GameQuestion{}).Where("id = ?", rw.qs[i].ID).Update("points", p).Error)
	}
	return rw
}

// TestLeakGrandFinal: kapalı son soruda, sonuç ekranında ve törenin her adımında play/display yalnız
// izinli alanları alır; açılmamış grup ve kazanan hiçbir yanıtta yoktur, host gerçek sıralamayı görür.
func TestLeakGrandFinal(t *testing.T) {
	seen := map[string]bool{}
	rw := grandFinalWorld(t, worldCfg{}, 10, 20, 40)
	cl := rw.clients()
	c := newGFChecker(t, rw, cl, seen)
	g := rw.startGame(cl.host)
	play := func(q int, right ...int) {
		sq := g.sqID(g.act("start_timer", nil))
		for i, tok := range cl.players {
			opt := rw.wrongID(q)
			for _, r := range right {
				if r == i {
					opt = rw.correctID(q)
				}
			}
			data(t, rw.answer(tok, sq, opt, uuid.NewString()), http.StatusCreated)
		}
	}
	// Açık sorular: grup 1 10, grup 2 30, grup 3 0. Kapalı soru: grup 1 ve 3 bilir → 50, 30, 40.
	g.act("show_question", nil)
	play(0, 0, 1)
	g.act("reveal", nil)
	g.act("show_question", nil)
	assert.NotContains(t, c.body("display", cl.display), "scores_closed", "sondan bir önceki soru açıktır")
	play(1, 1)
	g.act("reveal", nil)
	g.act("show_scoreboard", nil)
	assert.Equal(t, 2.0, data(t, rw.call(http.MethodGet, "/display/state", cl.display, nil), 200)["teams"].([]any)[0].(obj)["number"], "açıkken sıralama görünür")

	closedOrder := []int{1, 2, 3} // sıraya göre değil, grup numarasına göre
	at := func(moment string) obj {
		n, d := c.check(moment)
		assert.Equal(t, closedOrder, n, moment)
		return d
	}
	g.act("show_question", nil)
	at("question_shown")
	sq := g.sqID(g.act("start_timer", nil))
	data(t, rw.answer(cl.players[0], sq, rw.correctID(2), uuid.NewString()), http.StatusCreated)
	data(t, rw.answer(cl.players[1], sq, rw.wrongID(2), uuid.NewString()), http.StatusCreated)
	at("answering")
	g.act("pause", nil)
	at("paused")
	g.act("resume", nil)
	data(t, rw.answer(cl.players[2], sq, rw.correctID(2), uuid.NewString()), http.StatusCreated)
	g.act("close", nil)
	at("locked")
	g.act("reveal", nil)
	var knew []bool
	for _, tm := range at("revealed")["teams"].([]any) {
		knew = append(knew, tm.(obj)["correct"] == true)
	}
	assert.Equal(t, []bool{true, false, true}, knew, "kimin bildiği görünür")
	st := g.hostState()
	assert.Equal(t, true, st["session"].(obj)["scores_closed"])
	assert.Equal(t, 50.0, st["teams"].([]any)[0].(obj)["total"], "host gerçek puanı görür")
	g.act("show_scoreboard", nil)
	at("scoreboard")
	g.act("end_stage", nil)
	at("stage_results")

	g.act("finalize", nil)
	assert.Equal(t, 1.0, g.hostState()["results"].(obj)["ranking"].([]any)[0].(obj)["rank"])
	step := func(view string, want []int, hidden ...int) {
		if view != "curtain" {
			assert.Equal(t, view, g.hostState()["session"].(obj)["next_final_view"])
			g.act("set_final_view", obj{"view": view})
		}
		n, d := c.check(view)
		assert.Equal(t, view, d["final_view"])
		assert.Equal(t, want, n, view)
		if view != "race" { // yarışta grupların adı geçer, sonuç geçmez
			c.hiddenFrom(c.body("display", cl.display), view+" display", hidden...)
		}
		if len(hidden) == 0 {
			return
		}
		for i, tok := range cl.players {
			body := c.body("play", tok)
			assert.Empty(t, containsAny(body, []string{`"rank"`, `"total"`, `"summary"`, "won", "fastest", "streak"}), "%s play %d", view, i+1)
			c.hiddenFrom(body, view+" play", (i+1)%3, (i+2)%3)
		}
	}
	step("curtain", nil, 0, 1, 2)
	step("race", nil, 0, 1, 2)
	frames := data(t, rw.call(http.MethodGet, "/display/state", cl.display, nil), 200)["race"].(obj)["frames"].([]any)
	last := frames[len(frames)-1].(obj)
	assert.Equal(t, 2.0, last["ordinal"], "yarış puanların kapandığı yerde durur")
	assert.Equal(t, 30.0, last["bars"].([]any)[0].(obj)["total"], "kapalı sorunun puanı yarışta yoktur")
	step("third", []int{2}, 0, 2)
	step("second", []int{3, 2}, 0)
	step("first", []int{1, 3, 2})
	step("podium", []int{1, 3, 2})
	assert.Nil(t, g.hostState()["session"].(obj)["next_final_view"])

	// Birincilik eşitliği: tur başlayana kadar yalnız host görür; tur sürerken de puanlar kapalıdır.
	rw = grandFinalWorld(t, worldCfg{tiebreak: true})
	cl = rw.clients()
	c = newGFChecker(t, rw, cl, seen)
	g = rw.startGame(cl.host)
	g.act("show_question", nil)
	play(0, 1, 2)
	g.act("reveal", nil)
	g.act("end_stage", nil)
	at("stage_results") // tie ve tie_pending yok (izin listesi)
	assert.Equal(t, false, data(t, rw.call(http.MethodGet, "/display/state", cl.display, nil), 200)["stage"].(obj)["tie_pending"])
	assert.Equal(t, true, g.hostState()["results"].(obj)["tie"].(obj)["final"])
	g.act("start_tiebreak", nil)
	assert.Len(t, at("tiebreak_question_shown")["tie"].(obj)["team_ids"], 2)
	sq = g.sqID(g.act("start_timer", nil))
	data(t, rw.answer(cl.players[1], sq, rw.wrongID(3), uuid.NewString()), http.StatusCreated)
	data(t, rw.answer(cl.players[2], sq, rw.correctID(3), uuid.NewString()), http.StatusCreated)
	at("tiebreak_answering")
	g.act("reveal", nil)
	at("tiebreak_revealed")
	g.act("end_stage", nil)
	at("stage_results")
	assert.Nil(t, g.hostState()["results"].(obj)["tie"], "tur birinciyi belirledi")

	for aud, moments := range c.delta {
		for m := range moments {
			assert.True(t, seen[m], "izin listesinde kullanılmayan grand_final.%s.%s", aud, m)
		}
	}
}
