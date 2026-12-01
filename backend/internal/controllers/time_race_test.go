package controllers_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// HTTP düzeyinde yarış testleri (PC §4.4, §4.7, E2, E3, E6, E8). `go test -race` ile çalışır;
// iddialar her serileştirme sırasında doğru olan değişmezlerdir (kararsız değil).

type result struct {
	code int
	body map[string]any
}

// raw goroutine içinden güvenle çağrılabilir istek (require/t kullanmaz).
func (w *world) raw(method, path, token string, body any) result {
	b, _ := json.Marshal(body)
	req := httptest.NewRequest(method, "/api/v1"+path, bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	w.r.ServeHTTP(rec, req)
	var m map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &m)
	return result{code: rec.Code, body: m}
}

// together n işi bir engelden aynı anda başlatır ve sonuçları toplar.
func together(n int, f func(i int) result) []result {
	out := make([]result, n)
	var wg sync.WaitGroup
	start := make(chan struct{})
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			<-start
			out[i] = f(i)
		}(i)
	}
	close(start)
	wg.Wait()
	return out
}

func errOf(r result) string {
	s, _ := r.body["error"].(string)
	return s
}

func dataOf(r result) obj {
	d, _ := r.body["data"].(obj)
	return d
}

func (w *world) validAnswers(sq string, team uuid.UUID) int64 {
	w.t.Helper()
	var n int64
	q := testDB.Model(&models.Answer{}).Where("sq_id = ? AND voided_at IS NULL", sq)
	if team != uuid.Nil {
		q = q.Where("team_id = ?", team)
	}
	require.NoError(w.t, q.Count(&n).Error)
	return n
}

// E2/E3: aynı grubun 5 cihazından eşzamanlı 20 gönderim tek kayıt üretir; kaybedenler
// already_answered + kazananın option_id'sini alır. Aynı request_id'li eşzamanlı tekrarlar 201 + 200.
func TestRaceSameTeamConcurrentAnswers(t *testing.T) {
	rw := buildRich(t, worldCfg{timeLimit: 60})
	host := rw.hostLogin()
	var dev0, dev1 []string
	for i := 0; i < 5; i++ {
		dev0 = append(dev0, rw.join(0))
	}
	for i := 0; i < 3; i++ {
		dev1 = append(dev1, rw.join(1))
	}
	g := rw.startGame(host)
	g.act("show_question", nil)
	st := g.act("start_timer", nil)
	sq := g.sqID(st)
	rev0 := sessionOf(g.hostState())["rev"].(float64)

	opts := []string{rw.correctID(0), rw.wrongID(0), rw.opts[rw.qs[0].ID][2].ID.String()}
	res := together(20, func(i int) result {
		return rw.raw(http.MethodPost, "/play/answers", dev0[i%5], obj{"sq_id": sq, "option_id": opts[i%3], "request_id": uuid.NewString()})
	})
	created, winner := 0, ""
	for _, r := range res {
		if r.code == http.StatusCreated {
			created++
			winner, _ = dataOf(r)["option_id"].(string)
		}
	}
	require.Equal(t, 1, created, "tam bir gönderim kabul edilmeli: %+v", res)
	for _, r := range res {
		if r.code == http.StatusCreated {
			continue
		}
		assert.Equal(t, http.StatusConflict, r.code, "%+v", r.body)
		assert.Equal(t, "already_answered", errOf(r))
		assert.Equal(t, winner, r.body["option_id"], "kaybeden kazananın (grubun) seçimini görür")
	}
	assert.EqualValues(t, 1, rw.validAnswers(sq, rw.teams[0].ID))

	// Aynı request_id ile 12 eşzamanlı tekrar (ağ yeniden denemesi, iki cihaz): 1×201 + 11×200, tek satır.
	rid := uuid.NewString()
	res = together(12, func(i int) result {
		return rw.raw(http.MethodPost, "/play/answers", dev1[i%3], obj{"sq_id": sq, "option_id": rw.wrongID(0), "request_id": rid})
	})
	counts := map[int]int{}
	for _, r := range res {
		counts[r.code]++
		if r.code < 300 {
			assert.Equal(t, rw.wrongID(0), dataOf(r)["option_id"])
		}
	}
	assert.Equal(t, map[int]int{http.StatusCreated: 1, http.StatusOK: 11}, counts)
	assert.EqualValues(t, 1, rw.validAnswers(sq, rw.teams[1].ID))
	// rev yalnızca kabul edilen iki yeni cevap için artar; version değişmez.
	hs := sessionOf(g.hostState())
	assert.Equal(t, rev0+2, hs["rev"].(float64))
	assert.Equal(t, g.version, hs["version"].(float64))
}

// E3/PC §4.4: host çift tıklaması (aynı request_id) eşzamanlı gelse de durum bir kez ilerler;
// farklı request_id'li aynı eylem (iki host cihazı) tek kez uygulanır, diğerleri applied=false.
func TestRaceHostDoubleClickConcurrent(t *testing.T) {
	rw := buildRich(t, worldCfg{timeLimit: 60})
	g := rw.startGame(rw.hostLogin())
	v := g.version
	rid := uuid.NewString()
	res := together(8, func(int) result {
		return rw.raw(http.MethodPost, "/host/game/"+g.sid+"/actions/show_question", g.host, obj{"from_version": v, "request_id": rid})
	})
	for _, r := range res {
		require.Equal(t, http.StatusOK, r.code, "%+v", r.body)
		assert.Equal(t, true, dataOf(r)["applied"])
	}
	g.absorb(g.hostState())
	assert.Equal(t, v+1, g.version, "durum bir kez ilerlemeli")
	var n int64
	require.NoError(t, testDB.Model(&models.SessionQuestion{}).Where("session_id = ?", g.sid).Count(&n).Error)
	assert.EqualValues(t, 1, n, "tek soru açılmalı")
	require.NoError(t, testDB.Model(&models.SessionTransition{}).Where("session_id = ? AND request_id = ?", g.sid, rid).Count(&n).Error)
	assert.EqualValues(t, 1, n)

	v = g.version
	res = together(8, func(int) result {
		return rw.raw(http.MethodPost, "/host/game/"+g.sid+"/actions/start_timer", g.host, obj{"from_version": v, "request_id": uuid.NewString()})
	})
	applied := 0
	for _, r := range res {
		require.Equal(t, http.StatusOK, r.code, "%+v", r.body)
		if dataOf(r)["applied"] == true {
			applied++
		}
	}
	assert.Equal(t, 1, applied, "farklı request_id'li aynı eylem tek kez uygulanır")
	g.absorb(g.hostState())
	assert.Equal(t, v+1, g.version)
	assert.EqualValues(t, 1, rw.countTransitions(g.sid, "start_timer"))
}

// E6: reveal ile son anda gelen cevaplar yarışır. Her cevap ya kabul edilip puanlanır ya da
// answer_window_closed alır; kabul edilen ama puanlanmayan (ya da tersi) cevap olmaz.
func TestRaceRevealVsAnswers(t *testing.T) {
	for world := 0; world < 2; world++ {
		rw := buildRich(t, worldCfg{timeLimit: 60})
		host := rw.hostLogin()
		players := []string{rw.join(0), rw.join(1), rw.join(2)}
		g := rw.startGame(host)
		for q := 0; q < 3; q++ {
			g.act("show_question", nil)
			st := g.act("start_timer", nil)
			sq, v := g.sqID(st), g.version
			correct := rw.correctID(q)
			res := together(4, func(i int) result {
				if i == 3 {
					return rw.raw(http.MethodPost, "/host/game/"+g.sid+"/actions/reveal", host, obj{"from_version": v, "request_id": uuid.NewString()})
				}
				return rw.raw(http.MethodPost, "/play/answers", players[i], obj{"sq_id": sq, "option_id": correct, "request_id": uuid.NewString()})
			})
			require.Equal(t, http.StatusOK, res[3].code, "reveal: %+v", res[3].body)
			require.Equal(t, true, dataOf(res[3])["applied"])
			accepted := map[string]bool{}
			for i := 0; i < 3; i++ {
				switch res[i].code {
				case http.StatusCreated:
					accepted[rw.teams[i].ID.String()] = true
				case http.StatusConflict:
					assert.Equal(t, "answer_window_closed", errOf(res[i]))
				default:
					t.Fatalf("beklenmeyen cevap durumu %d: %+v", res[i].code, res[i].body)
				}
			}
			assert.EqualValues(t, len(accepted), rw.validAnswers(sq, uuid.Nil))
			hs := g.hostState()
			g.absorb(hs)
			require.Equal(t, "revealed", sessionOf(hs)["status"])
			for _, tm := range hs["teams"].([]any) {
				m := tm.(obj)
				id := m["id"].(string)
				if accepted[id] {
					assert.NotNil(t, m["answer"], "kabul edilen cevap host'ta görünmeli")
					assert.EqualValues(t, 10, m["question_delta"], "kabul edilen doğru cevap puanlanmalı")
				} else {
					assert.Nil(t, m["answer"])
					assert.EqualValues(t, 0, m["question_delta"])
				}
			}
			var events int64
			require.NoError(t, testDB.Model(&models.ScoreEvent{}).Where("sq_id = ?", sq).Count(&events).Error)
			assert.EqualValues(t, len(accepted), events)
			g.act("show_scoreboard", nil)
		}
	}
}

// E8: iki host cihazı aynı sürümle farklı eylem (reveal / skip) gönderir: biri uygulanır, diğeri
// 409 version_conflict. Aynı eylemde ikincisi 200 applied=false.
func TestRaceTwoHostsDifferentActions(t *testing.T) {
	rw := buildRich(t, worldCfg{timeLimit: 60})
	hostA, hostB := rw.hostLogin(), rw.hostLogin()
	g := rw.startGame(hostA)
	for q := 0; q < 2; q++ { // 3. soru aynı-eylem bölümüne kalır
		g.act("show_question", nil)
		g.act("start_timer", nil)
		v := g.version
		res := together(2, func(i int) result {
			if i == 0 {
				return rw.raw(http.MethodPost, "/host/game/"+g.sid+"/actions/reveal", hostA, obj{"from_version": v, "request_id": uuid.NewString()})
			}
			return rw.raw(http.MethodPost, "/host/game/"+g.sid+"/actions/skip", hostB, obj{"from_version": v, "request_id": uuid.NewString()})
		})
		ok, conflict, winner := 0, 0, ""
		for i, r := range res {
			switch {
			case r.code == http.StatusOK && dataOf(r)["applied"] == true:
				ok++
				winner = []string{"revealed", "scoreboard"}[i]
			case r.code == http.StatusConflict && errOf(r) == "version_conflict":
				conflict++
			default:
				t.Fatalf("beklenmeyen sonuç %d: %+v", r.code, r.body)
			}
		}
		require.Equal(t, 1, ok)
		require.Equal(t, 1, conflict)
		hs := g.hostState()
		g.absorb(hs)
		assert.Equal(t, winner, sessionOf(hs)["status"])
		// answering'den reveal örtük close geçişini de yazar (+2); skip +1. Kaybeden hiçbir şey yazmaz.
		assert.Greater(t, g.version, v)
		assert.LessOrEqual(t, g.version, v+2)
		if winner == "revealed" {
			g.act("show_scoreboard", nil)
		}
	}
	// Aynı eylem iki cihazdan: biri uygulanır, diğeri applied=false (hata değil).
	g.act("show_question", nil)
	g.act("start_timer", nil)
	v := g.version
	res := together(2, func(i int) result {
		tok := []string{hostA, hostB}[i]
		return rw.raw(http.MethodPost, "/host/game/"+g.sid+"/actions/close", tok, obj{"from_version": v, "request_id": uuid.NewString()})
	})
	applied := 0
	for _, r := range res {
		require.Equal(t, http.StatusOK, r.code, "%+v", r.body)
		if dataOf(r)["applied"] == true {
			applied++
		}
	}
	assert.Equal(t, 1, applied)
}

// PC §4.7 afterAnswer: cevaplar akarken host'un elindeki version eskimez; close/pause/add_time
// version_conflict almaz.
func TestRaceAnswersDoNotConflictHostActions(t *testing.T) {
	rw := buildRich(t, worldCfg{timeLimit: 60})
	host := rw.hostLogin()
	var players []string
	for team := 0; team < 3; team++ {
		for d := 0; d < 3; d++ {
			players = append(players, rw.join(team))
		}
	}
	g := rw.startGame(host)
	actions := []struct {
		name  string
		extra obj
		late  string // pencere kapandıysa cevabın alacağı kod
	}{
		{"add_time", obj{"seconds": 10}, ""},
		{"pause", nil, "game_paused"},
		{"close", nil, "answer_window_closed"},
	}
	for q, a := range actions {
		g.act("show_question", nil)
		st := g.act("start_timer", nil)
		sq, v := g.sqID(st), g.version
		res := together(len(players)+1, func(i int) result {
			if i == len(players) {
				body := obj{"from_version": v, "request_id": uuid.NewString()}
				for k, val := range a.extra {
					body[k] = val
				}
				return rw.raw(http.MethodPost, "/host/game/"+g.sid+"/actions/"+a.name, host, body)
			}
			return rw.raw(http.MethodPost, "/play/answers", players[i], obj{"sq_id": sq, "option_id": rw.correctID(q), "request_id": uuid.NewString()})
		})
		hr := res[len(players)]
		require.Equal(t, http.StatusOK, hr.code, "%s: %+v", a.name, hr.body)
		assert.Equal(t, true, dataOf(hr)["applied"], a.name)
		created := 0
		for _, r := range res[:len(players)] {
			switch {
			case r.code == http.StatusCreated:
				created++
			case r.code == http.StatusConflict && (errOf(r) == "already_answered" || (a.late != "" && errOf(r) == a.late)):
			default:
				t.Fatalf("%s: beklenmeyen cevap sonucu %d: %+v", a.name, r.code, r.body)
			}
		}
		assert.LessOrEqual(t, created, 3, "grup başına en fazla bir cevap")
		assert.EqualValues(t, created, rw.validAnswers(sq, uuid.Nil))
		g.absorb(g.hostState())
		if g.hostState()["session"].(obj)["status"] == "paused" {
			g.act("resume", nil)
		}
		g.act("reveal", nil)
		g.act("show_scoreboard", nil)
	}
}
