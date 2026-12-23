package controllers_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path"
	"sort"
	"strings"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// PC §5.3 L1–L4 + ses/URL (E24, S25) + Cache-Control. Her durumda play ve display yanıtı üretilir;
// L1 anahtar kümesi testdata/leak_allowlist.json ile BİREBİR karşılaştırılır, L2–L4 değer
// taraması ham gövde üzerinde yapılır.

type allowlist struct {
	Play           map[string][]string `json:"play"`
	PlayPlayersOff map[string][]string `json:"play_players_disabled"`
	Display        map[string][]string `json:"display"`
	// Versus "O mu bu mu" akışı: istemci → an → anahtarlar (TestLeakVersus).
	Versus map[string]map[string][]string `json:"versus"`
	// OpenMode açık giriş farkı: Remove liste → her durumda düşen, Add liste → durum → eklenen anahtarlar.
	OpenMode struct {
		Remove map[string][]string            `json:"remove"`
		Add    map[string]map[string][]string `json:"add"`
	} `json:"open_mode"`
}

func loadAllowlist(t *testing.T) allowlist {
	t.Helper()
	raw, err := os.ReadFile("testdata/leak_allowlist.json")
	require.NoError(t, err)
	var a allowlist
	require.NoError(t, json.Unmarshal(raw, &a))
	return a
}

// leakStates PC §5.3 L1'in kapsamasını istediği durumlar.
var leakStates = []string{"lobby", "question_shown", "answering", "paused", "locked", "revealed", "scoreboard", "stage_results", "finished", "aborted"}

type leakClients struct {
	host, display string
	players       []string
}

func (rw *rich) clients() leakClients {
	host := rw.hostLogin()
	if rw.gm.JoinMode != models.JoinOpen {
		return leakClients{host: host, display: rw.displayKey(host), players: []string{rw.join(0), rw.join(1), rw.join(2)}}
	}
	// Açık giriş: oyun açılışı gibi lobi önce açılır; gruplar PIN + adla oluşur.
	rw.lobby = rw.startGame(host)
	cl := leakClients{host: host, display: rw.displayKey(host)}
	for i := 0; i < 3; i++ {
		d := data(rw.t, rw.call(http.MethodPost, "/play/join", "", obj{"pin": *rw.gm.PIN, "team_name": fmt.Sprintf("Grup %d", i+1)}), http.StatusCreated)
		cl.players = append(cl.players, d["player_token"].(string))
		var tm models.GameTeam
		require.NoError(rw.t, testDB.First(&tm, "id = ?", d["team"].(obj)["id"]).Error)
		rw.teams = append(rw.teams, tm)
	}
	return cl
}

// session açık girişte önceden açılmış lobiyi, yoksa yeni oturumu döner.
func (rw *rich) session(host string) *gameCtx {
	if g := rw.lobby; g != nil {
		rw.lobby = nil
		return g
	}
	return rw.startGame(host)
}

// phase akıştaki bir an: hangi izin listesiyle karşılaştırılacağı ve hangi sorunun içeriğinin
// görünebileceği (cur = -1: hiçbiri).
type phase struct {
	name       string // rapor etiketi
	playKey    string // "" ise L1 karşılaştırması yapılmaz
	playList   string // "play" | "play_players_disabled"
	dispKey    string
	cur        int
	revealed   bool
	inQuestion bool
	// onDisplay özet ekranındaki sorunun sırası + 1 (0: yok): metni ve şık metinleri yalnız display'de serbesttir.
	onDisplay int
}

type leakChecker struct {
	t        *testing.T
	rw       *rich
	cl       leakClients
	allow    allowlist
	seenPlay map[string]bool
	seenDisp map[string]bool
	seenOff  map[string]bool
}

func (lc *leakChecker) list(name, key string) []string {
	var base []string
	switch name {
	case "play":
		base = lc.allow.Play[key]
	case "play_players_disabled":
		base = lc.allow.PlayPlayersOff[key]
	default:
		base = lc.allow.Display[key]
	}
	if base == nil || lc.rw.gm.JoinMode != models.JoinOpen {
		return base
	}
	drop := map[string]bool{}
	for _, k := range lc.allow.OpenMode.Remove[name] {
		drop[k] = true
	}
	var out []string
	for _, k := range base {
		if !drop[k] {
			out = append(out, k)
		}
	}
	return append(out, lc.allow.OpenMode.Add[name][key]...)
}

func diff(got, want []string) (extra, missing []string) {
	w := map[string]bool{}
	for _, k := range want {
		w[k] = true
	}
	g := map[string]bool{}
	for _, k := range got {
		g[k] = true
		if !w[k] {
			extra = append(extra, k)
		}
	}
	for _, k := range want {
		if !g[k] {
			missing = append(missing, k)
		}
	}
	sort.Strings(extra)
	sort.Strings(missing)
	return extra, missing
}

func (lc *leakChecker) compare(label, listName, key string, rec *httptest.ResponseRecorder) {
	t := lc.t
	t.Helper()
	want := lc.list(listName, key)
	require.NotNil(t, want, "%s: izin listesinde %s.%s yok", label, listName, key)
	extra, missing := diff(dataPaths(t, rec), want)
	assert.Empty(t, extra, "%s: izin listesinde OLMAYAN anahtar(lar) (sızıntı adayı)", label)
	assert.Empty(t, missing, "%s: izin listesindeki anahtar(lar) yanıtta yok", label)
}

// leafCount v içinde değeri s olan yaprakların yollarını döner.
func leafPaths(v any, path string, s string, out *[]string) {
	switch x := v.(type) {
	case map[string]any:
		for k, c := range x {
			leafPaths(c, path+"."+k, s, out)
		}
	case []any:
		for _, c := range x {
			leafPaths(c, path+"[]", s, out)
		}
	case string:
		if x == s {
			*out = append(*out, path)
		}
	}
}

// check bir an için play ve display (ve host) yanıtlarını üretir ve tüm denetimleri uygular.
func (lc *leakChecker) check(p phase) {
	t := lc.t
	t.Helper()
	rw := lc.rw
	play := rw.call(http.MethodGet, "/play/state", lc.cl.players[0], nil)
	disp := rw.call(http.MethodGet, "/display/state", lc.cl.display, nil)
	host := rw.call(http.MethodGet, "/host/game/state", lc.cl.host, nil)
	for aud, rec := range map[string]*httptest.ResponseRecorder{"play": play, "display": disp, "host": host} {
		require.Equal(t, http.StatusOK, rec.Code, "%s %s: %s", p.name, aud, rec.Body.String())
		assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"), "%s %s Cache-Control", p.name, aud)
		assert.NotContains(t, rec.Body.String(), rw.origName, "%s %s: medya özgün adı sızdı", p.name, aud)
	}

	// L1: anahtar kümesi birebir.
	if p.playKey != "" {
		lc.compare(p.name+" play", p.playList, p.playKey, play)
		if p.playList == "play" {
			lc.seenPlay[p.playKey] = true
		} else {
			lc.seenOff[p.playKey] = true
		}
	}
	if p.dispKey != "" {
		lc.compare(p.name+" display", "display", p.dispKey, disp)
		lc.seenDisp[p.dispKey] = true
	}

	// L2b: play her durumda (revealed dahil) hiçbir sorunun metnini, pasajını, açıklamasını, şık
	// metinlerini (her dilde) ve görsel/ses storage_key'lerini almaz.
	var l2b []string
	for _, q := range rw.qs {
		l2b = append(append(l2b, rw.texts[q.ID]...), rw.secret[q.ID]...)
		for _, u := range rw.urls[q.ID] {
			l2b = append(l2b, path.Base(u))
		}
	}
	assert.Empty(t, containsAny(play.Body.String(), l2b), "%s play: L2b içerik sızıntısı", p.name)

	for aud, rec := range map[string]*httptest.ResponseRecorder{"play": play, "display": disp} {
		body := rec.Body.String()
		label := p.name + " " + aud
		// Soru kimlikleri play/display'e hiç verilmez (sq_id verilir).
		for _, q := range rw.qs {
			assert.NotContains(t, body, q.ID.String(), "%s: question_id sızdı", label)
		}
		// L3/L4: yalnızca geçerli (görünür) sorunun içeriği; diğer soruların hiçbir alanı yok.
		for j, q := range rw.qs {
			if p.inQuestion && j == p.cur {
				continue
			}
			banned := append(append([]string{}, rw.optIDs[q.ID]...), rw.urls[q.ID]...)
			banned = append(banned, rw.secret[q.ID][:2]...) // açıklamalar
			if aud != "display" || p.onDisplay != j+1 {
				banned = append(banned, rw.texts[q.ID]...)
			}
			assert.Empty(t, containsAny(body, banned), "%s: soru %d (geçerli değil) içeriği sızdı", label, j+1)
		}
		// Ses: play hiçbir ses URL'si almaz (S25); display yalnızca geçerli sorunun seslerini ve tema seslerini.
		if aud == "play" {
			assert.NotContains(t, body, "audio_url", label)
			assert.NotContains(t, body, rw.themeSnd, "%s: tema sesi play'e gitti", label)
			for _, q := range rw.qs {
				assert.Empty(t, containsAny(body, rw.audio[q.ID]), "%s: ses URL'si play'e gitti", label)
			}
		} else {
			assert.Contains(t, body, rw.themeSnd, "%s: display tema sesini almalı", label)
		}
		if !p.inQuestion {
			continue
		}
		q := rw.qs[p.cur]
		correct := rw.correctID(p.cur)
		if !p.revealed {
			// L2: revealed öncesi değer taraması.
			for _, banned := range append([]string{`"is_correct"`, `"correct_option_id"`, `"explanation"`, `"correct"`}, rw.secret[q.ID][:2]...) {
				assert.NotContains(t, body, banned, "%s: revealed öncesi %q", label, banned)
			}
			// Doğru şık kimliği yalnızca şık listesinde (ve play'de grubun kendi seçimi olarak) geçebilir;
			// başka alan ya da harita anahtarı olarak geçmesi yan kanaldır.
			var root any
			require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &root))
			var paths []string
			leafPaths(root, "", correct, &paths)
			for _, pth := range paths {
				assert.Contains(t, []string{".data.question.options[].id", ".data.my_answer.option_id"}, pth, "%s: doğru şık kimliği beklenmeyen yerde", label)
			}
			assert.Equal(t, len(paths), strings.Count(body, correct), "%s: doğru şık kimliği anahtar/ek alan olarak geçiyor", label)
		} else {
			// Pozitif kontrol: revealed'da doğru cevap ve açıklama görünür (test gerçekten anahtarı arıyor).
			var m struct {
				Data struct {
					Question *struct {
						Correct     string `json:"correct_option_id"`
						Explanation *struct {
							Text string `json:"text"`
						} `json:"explanation"`
					} `json:"question"`
				} `json:"data"`
			}
			require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &m))
			if aud == "play" && p.playList == "play_players_disabled" {
				assert.Nil(t, m.Data.Question, label)
				continue
			}
			require.NotNil(t, m.Data.Question, label)
			assert.Equal(t, correct, m.Data.Question.Correct, label)
			if aud == "play" {
				// K3: play açıklama ve hiçbir soru metni almaz (reveal sonrasında da).
				assert.Nil(t, m.Data.Question.Explanation, label)
				assert.Empty(t, containsAny(body, rw.secret[q.ID]), label)
				continue
			}
			require.NotNil(t, m.Data.Question.Explanation, label)
			assert.Equal(t, rw.secret[q.ID][0], m.Data.Question.Explanation.Text, label)
		}
		if aud == "display" {
			for _, u := range rw.audio[q.ID] {
				assert.Contains(t, body, u, "%s: display geçerli sorunun sesini almalı", label)
			}
		}
	}
	// Host: ses URL'si yok (S25), tema sesi yok.
	hb := host.Body.String()
	assert.NotContains(t, hb, "audio_url", p.name+" host")
	assert.NotContains(t, hb, rw.themeSnd, p.name+" host")
	for _, q := range rw.qs {
		assert.Empty(t, containsAny(hb, rw.audio[q.ID]), p.name+" host: ses URL'si")
	}
}

// runMainLeakFlow lobby → 3 soru (biri skip) → stage_results → finished akışını sürer; her
// anda check çağrılır (check nil olabilir: L7 yalnızca akışın loglarını tarar).
func runMainLeakFlow(t *testing.T, rw *rich, cl leakClients, check func(phase)) {
	t.Helper()
	if check == nil {
		check = func(phase) {}
	}
	if rw.lobby == nil {
		check(phase{name: "no_session", playKey: "no_session", playList: "play", dispKey: "no_session", cur: -1})
	}
	g := rw.session(cl.host)
	check(phase{name: "lobby", playKey: "lobby", playList: "play", dispKey: "lobby", cur: -1})

	g.act("show_question", nil)
	check(phase{name: "q1 question_shown", playKey: "question_shown", playList: "play", dispKey: "question_shown", cur: 0, inQuestion: true})
	st := g.act("start_timer", nil)
	sq := g.sqID(st)
	data(t, rw.answer(cl.players[0], sq, rw.correctID(0), uuid.NewString()), http.StatusCreated)
	data(t, rw.answer(cl.players[1], sq, rw.wrongID(0), uuid.NewString()), http.StatusCreated)
	check(phase{name: "q1 answering", playKey: "answering", playList: "play", dispKey: "answering", cur: 0, inQuestion: true})
	g.act("pause", nil)
	check(phase{name: "q1 paused", playKey: "paused", playList: "play", dispKey: "paused", cur: 0, inQuestion: true})
	g.act("resume", nil)
	g.act("close", nil)
	check(phase{name: "q1 locked", playKey: "locked", playList: "play", dispKey: "locked", cur: 0, inQuestion: true})
	g.act("reveal", nil)
	check(phase{name: "q1 revealed", playKey: "revealed", playList: "play", dispKey: "revealed", cur: 0, inQuestion: true, revealed: true})
	g.act("show_scoreboard", nil)
	check(phase{name: "q1 scoreboard", playKey: "scoreboard", playList: "play", dispKey: "scoreboard", cur: -1})

	// L4: q2 gösterilir ve skip edilir; sonraki scoreboard ve q3 question_shown'da q2 izi yok.
	g.act("show_question", nil)
	check(phase{name: "q2 question_shown", cur: 1, inQuestion: true})
	g.act("skip", nil)
	check(phase{name: "q2 skipped (scoreboard)", cur: -1})
	g.act("show_question", nil)
	check(phase{name: "q3 question_shown (q2 skip sonrası)", cur: 2, inQuestion: true})
	st = g.act("start_timer", nil)
	data(t, rw.answer(cl.players[0], g.sqID(st), rw.correctID(2), uuid.NewString()), http.StatusCreated)
	// İkisi de bilir: en zor soru süreye bağlı kalmadan q1'dir.
	data(t, rw.answer(cl.players[1], g.sqID(st), rw.correctID(2), uuid.NewString()), http.StatusCreated)
	check(phase{name: "q3 answering", cur: 2, inQuestion: true})
	g.act("close", nil)
	g.act("reveal", nil)
	check(phase{name: "q3 revealed", cur: 2, inQuestion: true, revealed: true})
	g.act("end_stage", nil)
	check(phase{name: "stage_results", playKey: "stage_results", playList: "play", dispKey: "stage_results", cur: -1})
	g.act("finalize", nil)
	check(phase{name: "finished", playKey: "finished", playList: "play", dispKey: "finished", cur: -1})
	// Özet bulguları: en zor soru (q1) yalnız kendi ekranında ve yalnız display'de görünür.
	g.act("set_final_view", obj{"view": "hardest"})
	check(phase{name: "finished hardest", playKey: "finished", playList: "play", dispKey: "finished_hardest", cur: -1, onDisplay: 1})
	g.act("set_final_view", obj{"view": "fastest"})
	check(phase{name: "finished fastest", playKey: "finished", playList: "play", dispKey: "finished_fastest", cur: -1})
	g.act("set_final_view", obj{"view": "podium"})
	check(phase{name: "finished podium", playKey: "finished", playList: "play", dispKey: "finished", cur: -1})
}

// runTiebreakLeakFlow eşitlik turu (PC §5.1 tie satırı, §5.3 L3 havuz, L3b): grup0 10, grup1 ve
// grup2 0 puanla 2. sırada eşit (1 slot). Play istemcisi grup0'dır, yani turda izleyicidir.
func runTiebreakLeakFlow(t *testing.T, rw *rich, cl leakClients, check func(phase)) {
	t.Helper()
	g := rw.session(cl.host)
	g.act("show_question", nil)
	st := g.act("start_timer", nil)
	sq := g.sqID(st)
	data(t, rw.answer(cl.players[0], sq, rw.correctID(0), uuid.NewString()), http.StatusCreated)
	data(t, rw.answer(cl.players[1], sq, rw.wrongID(0), uuid.NewString()), http.StatusCreated)
	g.act("reveal", nil)
	g.act("end_stage", nil)
	// L3: havuz soruları eşitlik beklenirken de görünmez (cur = -1 → w.qs[3], w.qs[4] yasak).
	check(phase{name: "stage_results (eşitlik)", playKey: "stage_results_tie", playList: "play", dispKey: "stage_results_tie", cur: -1})

	g.act("start_tiebreak", nil)
	check(phase{name: "tiebreak question_shown", playKey: "tiebreak_question_shown", playList: "play", dispKey: "tiebreak_question_shown", cur: 3, inQuestion: true})
	st = g.act("start_timer", nil)
	sq = g.sqID(st)
	// L3b + L6: eşit kümede olmayan grubun cevabı reddedilir; gövde soru bilgisi taşımaz.
	rec := rw.answer(cl.players[0], sq, rw.correctID(3), uuid.NewString())
	errCode(t, rec, http.StatusConflict, "not_in_tiebreak")
	assert.Empty(t, containsAny(rec.Body.String(), append([]string{`"is_correct"`, `"correct_option_id"`, `"explanation"`, rw.correctID(3)}, rw.secret[rw.qs[3].ID]...)),
		"not_in_tiebreak gövdesi")
	data(t, rw.answer(cl.players[1], sq, rw.correctID(3), uuid.NewString()), http.StatusCreated)
	data(t, rw.answer(cl.players[2], sq, rw.wrongID(3), uuid.NewString()), http.StatusCreated)
	check(phase{name: "tiebreak answering", playKey: "tiebreak_answering", playList: "play", dispKey: "tiebreak_answering", cur: 3, inQuestion: true})
	g.act("reveal", nil)
	check(phase{name: "tiebreak revealed", playKey: "tiebreak_revealed", playList: "play", dispKey: "tiebreak_revealed", cur: 3, inQuestion: true, revealed: true})
	g.act("end_stage", nil)
	check(phase{name: "stage_results (çözüldü)", playKey: "stage_results", playList: "play", dispKey: "stage_results", cur: -1})
}

// runPlayersOffFlow players_enabled=false (host modu) akışı ve abort.
func runPlayersOffFlow(t *testing.T, rw *rich, cl leakClients, check func(phase)) {
	t.Helper()
	g := rw.session(cl.host)
	g.act("set_players_enabled", obj{"enabled": false})
	check(phase{name: "players_off lobby", playKey: "lobby", playList: "play_players_disabled", dispKey: "lobby", cur: -1})
	g.act("show_question", nil)
	check(phase{name: "players_off question_shown", playKey: "question_shown", playList: "play_players_disabled", dispKey: "question_shown", cur: 0, inQuestion: true})
	st := g.act("start_timer", nil)
	// Oyuncu cevabı reddedilir (etkin mod host), host grup 1 adına girer.
	errCode(t, rw.answer(cl.players[0], g.sqID(st), rw.correctID(0), uuid.NewString()), http.StatusConflict, "answer_mode_forbids_players")
	data(t, g.hostAnswer(0, g.sqID(st), rw.correctID(0)), http.StatusCreated)
	check(phase{name: "players_off answering", playKey: "answering", playList: "play_players_disabled", dispKey: "answering", cur: 0, inQuestion: true})
	g.act("pause", nil)
	check(phase{name: "players_off paused", playKey: "paused", playList: "play_players_disabled", dispKey: "paused", cur: 0, inQuestion: true})
	g.act("resume", nil)
	g.act("close", nil)
	check(phase{name: "players_off locked", playKey: "locked", playList: "play_players_disabled", dispKey: "locked", cur: 0, inQuestion: true})
	g.act("reveal", nil)
	check(phase{name: "players_off revealed", playKey: "revealed", playList: "play_players_disabled", dispKey: "revealed", cur: 0, inQuestion: true, revealed: true})
	g.act("abort", obj{"confirm": "ABORT"})
	check(phase{name: "aborted", playKey: "aborted", playList: "play_players_disabled", dispKey: "aborted", cur: -1})
}

func TestLeakAllowlistAndValues(t *testing.T) {
	allow := loadAllowlist(t)
	newChecker := func(rw *rich, cl leakClients) *leakChecker {
		return &leakChecker{t: t, rw: rw, cl: cl, allow: allow, seenPlay: map[string]bool{}, seenDisp: map[string]bool{}, seenOff: map[string]bool{}}
	}

	rw := buildRich(t, worldCfg{})
	cl := rw.clients()
	lc := newChecker(rw, cl)
	runMainLeakFlow(t, rw, cl, lc.check)

	rw2 := buildRich(t, worldCfg{})
	cl2 := rw2.clients()
	lc2 := newChecker(rw2, cl2)
	runPlayersOffFlow(t, rw2, cl2, lc2.check)

	rw3 := buildRich(t, worldCfg{tiebreak: true})
	cl3 := rw3.clients()
	lc3 := newChecker(rw3, cl3)
	runTiebreakLeakFlow(t, rw3, cl3, lc3.check)
	for _, s := range []string{"stage_results_tie", "tiebreak_question_shown", "tiebreak_answering", "tiebreak_revealed"} {
		lc.seenPlay[s], lc.seenDisp[s] = lc3.seenPlay[s], lc3.seenDisp[s]
	}

	// PC §5.3 L1: her durum (ve players_enabled=false) gerçekten üretildi ve karşılaştırıldı.
	for _, s := range append([]string{"no_session"}, leakStates...) {
		assert.True(t, lc.seenPlay[s] || lc2.seenPlay[s] || (s == "aborted" && lc2.seenOff[s]), "play %s durumu L1'de üretilmedi", s)
		assert.True(t, lc.seenDisp[s] || lc2.seenDisp[s], "display %s durumu L1'de üretilmedi", s)
	}
	for _, s := range []string{"lobby", "question_shown", "answering", "paused", "locked", "revealed", "aborted"} {
		assert.True(t, lc2.seenOff[s], "players_disabled %s durumu L1'de üretilmedi", s)
	}
	// İzin listesinde kullanılmayan (bayat) durum anahtarı kalmamalı.
	for s := range allow.Play {
		assert.True(t, lc.seenPlay[s] || lc2.seenPlay[s] || (s == "aborted" && lc2.seenOff[s]), "izin listesinde kullanılmayan play.%s", s)
	}
	for s := range allow.Display {
		assert.True(t, lc.seenDisp[s] || lc2.seenDisp[s], "izin listesinde kullanılmayan display.%s", s)
	}
	for s := range allow.PlayPlayersOff {
		assert.True(t, lc2.seenOff[s], "izin listesinde kullanılmayan play_players_disabled.%s", s)
	}
}

// already_answered gövdesi yalnızca grubun kendi seçimini içerir; reveal sonrası da başka grubun
// seçimini ya da doğruluğu taşımaz (PC §5.2).
func TestLeakAlreadyAnsweredOwnChoiceOnly(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	cl := rw.clients()
	g := rw.startGame(cl.host)
	g.act("show_question", nil)
	st := g.act("start_timer", nil)
	sq := g.sqID(st)
	data(t, rw.answer(cl.players[0], sq, rw.wrongID(0), uuid.NewString()), http.StatusCreated)
	data(t, rw.answer(cl.players[1], sq, rw.correctID(0), uuid.NewString()), http.StatusCreated)

	rec := rw.answer(cl.players[0], sq, rw.correctID(0), uuid.NewString())
	errCode(t, rec, http.StatusConflict, "already_answered")
	var m map[string]any
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &m))
	keys := []string{}
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	assert.Equal(t, []string{"error", "option_id", "success"}, keys)
	assert.Equal(t, rw.wrongID(0), m["option_id"], "yalnızca grubun kendi seçimi")
	assert.NotContains(t, rec.Body.String(), rw.correctID(0), "başka grubun (doğru) seçimi ya da doğru şık sızmamalı")
	assert.Empty(t, containsAny(rec.Body.String(), rw.secret[rw.qs[0].ID]))
	assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"))
}

// L1–L4: aynı zengin içeriği yarışma açılışından geçirerek kopyalanan kimlikleri denetle.
func TestLeakCompetitionOpening(t *testing.T) {
	rw := buildRich(t, worldCfg{})
	cid := *rw.gm.CompetitionID
	require.NoError(t, testDB.Model(&rw.gm).Update("status", models.GameFinished).Error)
	rw.create(&models.CompetitionStage{CompetitionID: cid, QuizID: rw.quiz.ID})
	for _, q := range rw.qs {
		src := models.Question{QuizID: rw.quiz.ID, Position: q.Position, Text: q.Text, Passage: q.Passage, Explanation: q.Explanation, AudioAssetID: q.AudioAssetID, ImageAssetID: q.ImageAssetID}
		rw.create(&src)
		for _, o := range rw.opts[q.ID] {
			rw.create(&models.Option{QuestionID: src.ID, Position: o.Position, Text: o.Text, IsCorrect: o.IsCorrect, AudioAssetID: o.AudioAssetID})
		}
	}
	res := data(t, rw.call("POST", "/competitions/"+cid.String()+"/games", rw.adminToken(), obj{"request_id": uuid.NewString()}), 201)
	var game models.Game
	require.NoError(t, testDB.First(&game, "id = ?", res["game"].(obj)["id"]).Error)
	rw.gm = game
	var copied []models.GameQuestion
	require.NoError(t, testDB.Where("game_id = ?", game.ID).Order("position").Find(&copied).Error)
	require.Len(t, copied, len(rw.qs))
	for i, q := range copied {
		old := rw.qs[i].ID
		for _, values := range []map[uuid.UUID][]string{rw.secret, rw.urls, rw.audio, rw.texts} {
			values[q.ID] = values[old]
		}
		var opts []models.GameOption
		require.NoError(t, testDB.Where("game_question_id = ?", q.ID).Order("is_correct DESC, position").Find(&opts).Error)
		require.Len(t, opts, 3)
		rw.opts[q.ID] = opts
		for _, o := range opts {
			rw.optIDs[q.ID] = append(rw.optIDs[q.ID], o.ID.String())
		}
	}
	rw.qs = copied
	cl := rw.clients()
	rw.lobby = &gameCtx{w: rw.world, host: cl.host}
	rw.lobby.absorb(data(t, rw.call("GET", "/host/game/state", cl.host, nil), 200))
	checker := leakChecker{t: t, rw: rw, cl: cl, allow: loadAllowlist(t), seenPlay: map[string]bool{}, seenDisp: map[string]bool{}, seenOff: map[string]bool{}}
	runMainLeakFlow(t, rw, cl, checker.check)
}
