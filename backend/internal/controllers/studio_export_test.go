package controllers_test

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Dışa aktarma (PC §8.12): results/answers/score-events CSV, export.json, formül enjeksiyonu koruması.

type exportFixture struct {
	*studioEnv
	quiz, game, stage string
	sid               uuid.UUID
	teamIDs           []uuid.UUID // oyun grupları (evilNames sırasıyla)
	qIDs              []string    // oyun soruları
	sqIDs             []uuid.UUID
}

var (
	evilNames = []string{"=cmd|' /C calc'!A0", "@SUM(A1)", "-1+1", "+1"}
	csvName   = regexp.MustCompile(`^attachment; filename="sorla-[0-9a-f]{8}-(results|answers|score-events)\.csv"$`)
)

// newExportFixture: 4 hazır gruplu (adları kötü niyetli), 2 soruluk quiz'den açılmış oyun; tek etabın
// oturumu bitmiş. Grup 0 doğru, grup 1 yanlış cevaplar; grup 3 çekilmiş.
func newExportFixture(t *testing.T) *exportFixture {
	t.Helper()
	s := newStudioEnv(t)
	f := &exportFixture{studioEnv: s}
	f.quiz = s.newQuiz(nil)
	cid := s.ok("POST", "/competitions", quizBody(nil), 201)["id"].(string)
	var qtIDs []string
	for _, n := range evilNames {
		qtIDs = append(qtIDs, s.newTeam(cid, n, nil)["id"].(string))
	}
	for _, txt := range []string{"=1+1 kaçtır?", "İkinci soru"} {
		s.newQuestion(f.quiz, txt)
	}
	listData(t, s.do("PUT", "/competitions/"+cid+"/stages", obj{"stages": []obj{
		{"quiz_id": f.quiz, "title": obj{"tr": "=HYPERLINK(\"http://x\")"}, "question_count": 2}}}))
	res := s.ok("POST", "/competitions/"+cid+"/games", obj{"team_ids": qtIDs, "request_id": uuid.NewString()}, 201)
	f.game = res["game"].(obj)["id"].(string)
	var stage models.GameStage
	require.NoError(t, testDB.Where("game_id = ?", f.game).First(&stage).Error)
	f.stage = stage.ID.String()
	for _, qt := range qtIDs {
		var gt models.GameTeam
		require.NoError(t, testDB.Where("game_id = ? AND competition_team_id = ?", f.game, qt).First(&gt).Error)
		f.teamIDs = append(f.teamIDs, gt.ID)
	}
	var gqs []models.GameQuestion
	require.NoError(t, testDB.Where("game_id = ?", f.game).Order("position").Find(&gqs).Error)
	for _, q := range gqs {
		f.qIDs = append(f.qIDs, q.ID.String())
	}
	// Etap takımlarından birini çek.
	require.NoError(t, testDB.Model(&models.StageTeam{}).Where("stage_id = ? AND team_id = ?", f.stage, f.teamIDs[3]).
		Updates(map[string]any{"status": "withdrawn"}).Error)

	base := time.Date(2026, 1, 15, 21, 30, 45, 0, time.UTC) // Istanbul: 2026-01-16 00:30:45
	var sess models.GameSession
	require.NoError(t, testDB.Where("game_id = ?", f.game).First(&sess).Error)
	require.NoError(t, testDB.Model(&sess).Updates(map[string]any{"status": models.StatusFinished, "started_at": base, "ended_at": base}).Error)
	f.sid = sess.ID
	for i, q := range f.qIDs {
		var opts []models.GameOption
		require.NoError(t, testDB.Where("game_question_id = ?", q).Order("position").Find(&opts).Error)
		sq := models.SessionQuestion{SessionID: sess.ID, GameQuestionID: uuid.MustParse(q), Ordinal: int16(i + 1), Status: models.SQRevealed,
			AnswerMode: "players", Points: 10, CorrectOptionID: &opts[0].ID, ScoringRule: "fixed", ShownAt: base}
		require.NoError(t, testDB.Create(&sq).Error)
		f.sqIDs = append(f.sqIDs, sq.ID)
		ms := 1500 + i
		for g := 0; g < 2; g++ {
			opt := opts[0]
			if g == 1 {
				opt = opts[1]
			}
			a := models.Answer{SessionID: sess.ID, SQID: sq.ID, TeamID: f.teamIDs[g], OptionID: &opt.ID, Source: "player",
				AcceptedAt: base.Add(time.Duration(g) * time.Second), ResponseMS: &ms, RequestID: uuid.New()}
			if i == 1 && g == 1 {
				v := base.Add(time.Minute)
				a.VoidedAt = &v
			}
			require.NoError(t, testDB.Create(&a).Error)
		}
		if i == 0 { // yalnızca ilk soruda doğru cevap puanı
			f.scoreEvent(sess, sq.ID, 0, "answer", 10, nil, base.Add(2*time.Second))
		}
	}
	// El ile düzeltme (eksi puan; kötü niyetli gerekçe) ve onun geri alınması.
	reason := "=cmd|' /C calc'!A0"
	f.scoreEvent(sess, f.sqIDs[0], 1, "manual", -5, &reason, base.Add(5*time.Second))
	return f
}

func (f *exportFixture) scoreEvent(sess models.GameSession, sq uuid.UUID, team int, kind string, delta int, reason *string, at time.Time) models.ScoreEvent {
	f.t.Helper()
	e := models.ScoreEvent{SessionID: sess.ID, StageID: sess.StageID, TeamID: f.teamIDs[team], SQID: &sq, Kind: kind, Delta: delta,
		IdempotencyKey: "t-" + uuid.NewString(), Reason: reason, ActorType: "host", CreatedAt: at}
	require.NoError(f.t, testDB.Create(&e).Error)
	return e
}

func (f *exportFixture) csvOf(rec *httptest.ResponseRecorder, wantName string) [][]string {
	f.t.Helper()
	require.Equal(f.t, http.StatusOK, rec.Code, rec.Body.String())
	assert.Equal(f.t, "text/csv; charset=utf-8", rec.Header().Get("Content-Type"))
	cd := rec.Header().Get("Content-Disposition")
	assert.Regexp(f.t, csvName, cd)
	assert.Contains(f.t, cd, wantName)
	assert.Equal(f.t, "no-store", rec.Header().Get("Cache-Control"))
	body := rec.Body.Bytes()
	require.True(f.t, bytes.HasPrefix(body, []byte("\xEF\xBB\xBF")), "UTF-8 BOM")
	rows, err := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(body, []byte("\xEF\xBB\xBF")))).ReadAll()
	require.NoError(f.t, err)
	return rows
}

func TestExportResultsJSONAndCSV(t *testing.T) {
	f := newExportFixture(t)
	d := data(t, f.do(http.MethodGet, "/games/"+f.game+"/results", nil), http.StatusOK)
	stages := d["stages"].([]any)
	require.Len(t, stages, 1)
	st := stages[0].(obj)
	assert.Equal(t, f.stage, st["stage_id"])
	rk := st["ranking"].([]any)
	require.Len(t, rk, 4)
	want := []struct {
		team           int
		total, correct float64
		rank           any
		status         string
	}{{0, 10, 2, float64(1), "active"}, {2, 0, 0, float64(2), "active"}, {1, -5, 0, float64(3), "active"}, {3, 0, 0, nil, "withdrawn"}}
	for i, w := range want {
		r := rk[i].(obj)
		assert.Equal(t, f.teamIDs[w.team].String(), r["team_id"], i)
		assert.Equal(t, w.total, r["total"], i)
		assert.Equal(t, w.correct, r["correct_count"], i)
		assert.Equal(t, w.rank, r["rank"], i)
		assert.Equal(t, w.status, r["status"], i)
		assert.Equal(t, evilNames[w.team], r["name"].(obj)["tr"], "JSON ham metindir (kaçırma yalnızca CSV'de)")
	}

	rows := f.csvOf(f.do(http.MethodGet, "/games/"+f.game+"/results.csv", nil), "results.csv")
	require.Len(t, rows, 5)
	assert.Equal(t, []string{"stage_position", "stage_title", "rank", "team_name", "total", "correct_count", "tiebreak_points", "status"}, rows[0])
	title := "'=HYPERLINK(\"http://x\")"
	assert.Equal(t, []string{"1", title, "1", "'=cmd|' /C calc'!A0", "10", "2", "0", "active"}, rows[1])
	assert.Equal(t, []string{"1", title, "2", "'-1+1", "0", "0", "0", "active"}, rows[2])
	// Negatif puan gerçek sayıdır: kaçırılmaz.
	assert.Equal(t, []string{"1", title, "3", "'@SUM(A1)", "-5", "0", "0", "active"}, rows[3])
	assert.Equal(t, []string{"1", title, "", "'+1", "0", "0", "0", "withdrawn"}, rows[4])
}

func TestExportResultsEmptyStageAndUnknownGame(t *testing.T) {
	s := newStudioEnv(t)
	quiz := s.newQuiz(nil)
	s.newQuestion(quiz, "S")
	game := s.openGame(quiz, obj{})["game"].(obj)["id"].(string)
	d := data(t, s.do(http.MethodGet, "/games/"+game+"/results", nil), http.StatusOK)
	st := d["stages"].([]any)[0].(obj)
	assert.Empty(t, st["ranking"])
	assert.Nil(t, st["tie_resolution"])
	rec := s.do(http.MethodGet, "/games/"+game+"/results.csv", nil)
	rows, err := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(rec.Body.Bytes(), []byte("\xEF\xBB\xBF")))).ReadAll()
	require.NoError(t, err)
	assert.Len(t, rows, 1, "yalnızca başlık")

	// Bilinmeyen kaynakta hata zarflı JSON'dur (CSV değil).
	for _, p := range []string{"/games/%s/results", "/games/%s/results.csv", "/quizzes/%s/export.json", "/sessions/%s/answers.csv", "/sessions/%s/score-events.csv"} {
		rec := s.do(http.MethodGet, fmt.Sprintf(p, uuid.NewString()), nil)
		errCode(t, rec, http.StatusNotFound, "not_found")
		assert.Contains(t, rec.Header().Get("Content-Type"), "application/json")
		assert.Empty(t, rec.Header().Get("Content-Disposition"))
		errCode(t, s.do(http.MethodGet, fmt.Sprintf(p, "zzz"), nil), http.StatusNotFound, "not_found")
	}
}

func TestExportAnswersCSV(t *testing.T) {
	f := newExportFixture(t)
	rows := f.csvOf(f.do(http.MethodGet, "/sessions/"+f.sid.String()+"/answers.csv", nil), "answers.csv")
	require.Len(t, rows, 5)
	assert.Equal(t, []string{"ordinal", "question_text", "team_name", "option_label", "correct", "source", "accepted_at", "response_ms", "voided"}, rows[0])
	// Sıra: soru sırası, sonra kabul zamanı. Saatler Europe/Istanbul (UTC+3): 21:30:45Z → 00:30:45.
	assert.Equal(t, []string{"1", "'=1+1 kaçtır?", "'=cmd|' /C calc'!A0", "A", "true", "player", "2026-01-16 00:30:45", "1500", "false"}, rows[1])
	assert.Equal(t, []string{"1", "'=1+1 kaçtır?", "'@SUM(A1)", "B", "false", "player", "2026-01-16 00:30:46", "1500", "false"}, rows[2])
	assert.Equal(t, []string{"2", "İkinci soru", "'=cmd|' /C calc'!A0", "A", "true", "player", "2026-01-16 00:30:45", "1501", "false"}, rows[3])
	assert.Equal(t, []string{"2", "İkinci soru", "'@SUM(A1)", "B", "false", "player", "2026-01-16 00:30:46", "1501", "true"}, rows[4])
}

func TestExportScoreEventsCSV(t *testing.T) {
	f := newExportFixture(t)
	base := time.Date(2026, 7, 1, 20, 59, 59, 0, time.UTC) // yaz: yine UTC+3 → 23:59:59
	var sess models.GameSession
	require.NoError(t, testDB.First(&sess, "id = ?", f.sid).Error)
	var manual models.ScoreEvent
	require.NoError(t, testDB.Where("session_id = ? AND kind = 'manual'", f.sid).First(&manual).Error)
	revReason := "Geri alma"
	rev := models.ScoreEvent{SessionID: sess.ID, Reason: &revReason, StageID: sess.StageID, TeamID: f.teamIDs[1], SQID: &f.sqIDs[0], Kind: "reversal", Delta: 5,
		ReversesEventID: &manual.ID, IdempotencyKey: "t-" + uuid.NewString(), ActorType: "host", CreatedAt: base}
	require.NoError(t, testDB.Create(&rev).Error)
	tab := "\tTAB başlangıçlı"
	cr := "\rCR başlangıçlı"
	f.scoreEvent(sess, f.sqIDs[1], 2, "manual", 1, &tab, base.Add(time.Second))
	f.scoreEvent(sess, f.sqIDs[1], 2, "manual", 1, &cr, base.Add(2*time.Second))
	minus := "-1+1"
	f.scoreEvent(sess, f.sqIDs[1], 2, "manual", -1, &minus, base.Add(3*time.Second))

	rows := f.csvOf(f.do(http.MethodGet, "/sessions/"+f.sid.String()+"/score-events.csv", nil), "score-events.csv")
	require.Len(t, rows, 1+2+1+3)
	assert.Equal(t, []string{"seq", "created_at", "team_name", "kind", "delta", "question_ordinal", "reason", "actor_type", "reverses_seq"}, rows[0])
	assert.Equal(t, []string{fmt.Sprint(rows[1][0]), "2026-01-16 00:30:47", "'=cmd|' /C calc'!A0", "answer", "10", "1", "", "host", ""}, rows[1])
	assert.Equal(t, []string{fmt.Sprint(manual.Seq), "2026-01-16 00:30:50", "'@SUM(A1)", "manual", "-5", "1", "'=cmd|' /C calc'!A0", "host", ""}, rows[2])
	assert.Equal(t, []string{rows[3][0], "2026-07-01 23:59:59", "'@SUM(A1)", "reversal", "5", "1", "Geri alma", "host", fmt.Sprint(manual.Seq)}, rows[3])
	assert.Equal(t, "'\tTAB başlangıçlı", rows[4][6])
	// csv.Writer(UseCRLF) tek başına CR'yi atar; baştaki `'` yine de eklenmiştir.
	assert.Equal(t, "'CR başlangıçlı", rows[5][6])
	assert.Equal(t, "'-1+1", rows[6][6])
	assert.Equal(t, "-1", rows[6][4], "negatif delta sayı kalır")
	assert.Equal(t, "'-1+1", rows[6][2], "grup adı da kaçırılır")
	prev := int64(0)
	for _, r := range rows[1:] {
		var seq int64
		_, err := fmt.Sscan(r[0], &seq)
		require.NoError(t, err)
		assert.Greater(t, seq, prev, "seq artan sırada")
		prev = seq
	}
}

func TestExportCSVHasNoUnescapedFormulaCell(t *testing.T) {
	f := newExportFixture(t)
	for _, p := range []string{"/games/" + f.game + "/results.csv", "/sessions/" + f.sid.String() + "/answers.csv", "/sessions/" + f.sid.String() + "/score-events.csv"} {
		rows := f.csvOf(f.do(http.MethodGet, p, nil), "")
		for ri, row := range rows {
			if ri == 0 {
				continue
			}
			for ci, cell := range row {
				if cell == "" {
					continue
				}
				switch cell[0] {
				case '=', '@', '+', '\t', '\r':
					t.Errorf("%s satır %d sütun %d kaçırılmamış: %q", p, ri, ci, cell)
				case '-':
					// Yalnızca gerçek negatif sayı (delta/total) serbesttir.
					assert.Regexp(t, `^-[0-9]+$`, cell, "%s satır %d sütun %d", p, ri, ci)
				}
			}
		}
	}
}

func TestExportAnswersStreamsLargeSession(t *testing.T) {
	f := newExportFixture(t)
	var sq models.SessionQuestion
	require.NoError(t, testDB.First(&sq, "id = ?", f.sqIDs[0]).Error)
	var opt models.GameOption
	require.NoError(t, testDB.Where("game_question_id = ?", f.qIDs[0]).Order("position").First(&opt).Error)
	const extra = 1200
	rows := make([]models.Answer, extra)
	base := time.Date(2026, 1, 15, 22, 0, 0, 0, time.UTC)
	for i := range rows {
		rows[i] = models.Answer{SessionID: f.sid, SQID: sq.ID, TeamID: f.teamIDs[2], OptionID: &opt.ID, Source: "host",
			AcceptedAt: base.Add(time.Duration(i) * time.Millisecond), RequestID: uuid.New(), VoidedAt: &base}
	}
	require.NoError(t, testDB.CreateInBatches(rows, 300).Error)
	got := f.csvOf(f.do(http.MethodGet, "/sessions/"+f.sid.String()+"/answers.csv", nil), "answers.csv")
	assert.Len(t, got, 1+4+extra)
	hostRows := 0
	for _, r := range got[1:] {
		if r[5] == "host" {
			hostRows++
			assert.Equal(t, "", r[7], "response_ms boş")
			assert.Equal(t, "true", r[8])
		}
	}
	assert.Equal(t, extra, hostRows)
}

func TestExportJSON(t *testing.T) {
	f := newExportFixture(t)
	s := f.studioEnv
	aud, _ := s.world.newMedia("audio", "gizli-dosya-adi.mp3")
	var m models.MediaAsset
	require.NoError(t, testDB.First(&m, "id = ?", aud).Error)
	require.NoError(t, testDB.Model(&models.Question{}).Where("quiz_id = ? AND position = 0", f.quiz).Update("audio_asset_id", aud).Error)

	rec := s.do(http.MethodGet, "/quizzes/"+f.quiz+"/export.json", nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Contains(t, rec.Header().Get("Content-Disposition"), `attachment; filename="sorla-`)
	raw := rec.Body.String()
	d := data(t, rec, http.StatusOK)
	assert.EqualValues(t, 2, d["version"])
	assert.NotEmpty(t, d["exported_at"])
	assert.Equal(t, "Bilgi Yarışması", d["quiz"].(obj)["title"].(obj)["tr"])
	teams := d["teams"].([]any)
	require.Empty(t, teams)
	qs := d["questions"].([]any)
	require.Len(t, qs, 2)
	q0 := qs[0].(obj)
	assert.Equal(t, "=1+1 kaçtır?", q0["text"].(obj)["tr"], "JSON'da kaçırma yok")
	assert.Equal(t, m.StorageKey, q0["audio_storage_key"])
	opts := q0["options"].([]any)
	require.Len(t, opts, 3)
	assert.Equal(t, true, opts[0].(obj)["is_correct"], "admin yüzeyi: doğru şık görünür")
	assert.NotContains(t, d, "games", "oyunlar dışa aktarılmaz")
	// Kod, PIN ve özgün dosya adı sızmaz.
	var qts []models.CompetitionTeam
	require.NoError(t, testDB.Where("competition_id = (SELECT competition_id FROM games WHERE id = ?)", f.game).Find(&qts).Error)
	for _, team := range qts {
		assert.NotContains(t, raw, team.JoinCode)
	}
	assert.NotContains(t, raw, "join_code")
	assert.NotContains(t, raw, `"pin"`)
	assert.NotContains(t, raw, "gizli-dosya-adi")
	assert.NotContains(t, raw, "original_name")
}

func TestExportRoleMatrix(t *testing.T) {
	f := newExportFixture(t)
	w := f.world
	host, player := w.hostLogin(), w.join(0)
	display := w.displayKey(host)
	paths := []string{"/games/" + f.game + "/results", "/games/" + f.game + "/results.csv", "/quizzes/" + f.quiz + "/export.json",
		"/sessions/" + f.sid.String() + "/answers.csv", "/sessions/" + f.sid.String() + "/score-events.csv"}
	for _, p := range paths {
		for _, tok := range []string{host, player, display} {
			rec := w.call(http.MethodGet, p, tok, nil)
			errCode(t, rec, http.StatusForbidden, "forbidden")
			assert.Empty(t, rec.Header().Get("Content-Disposition"))
		}
		errCode(t, w.call(http.MethodGet, p, "", nil), http.StatusUnauthorized, "unauthorized")
		assert.Equal(t, http.StatusOK, f.do(http.MethodGet, p, nil).Code, p)
	}
	got := map[string]string{}
	for _, ri := range w.routes {
		got[ri.Method+" "+ri.Path] = ri.Auth
	}
	for _, k := range []string{"GET /api/v1/games/:id/results", "GET /api/v1/games/:id/results.csv", "GET /api/v1/quizzes/:id/export.json",
		"GET /api/v1/sessions/:id/answers.csv", "GET /api/v1/sessions/:id/score-events.csv"} {
		assert.Equal(t, "admin", got[k], k)
	}
	assert.False(t, strings.Contains(fmt.Sprint(got), "/play/sessions"))
}

// TR Excel `;` ile böler: tırnaksız `ok;=HYPERLINK(...)` iki hücreye ayrılıp ikincisi formül olurdu.
// Metin hücreleri her zaman tırnaklıdır ve ayırıcı sonrası tetikleyici de kaçırılır; sayılar tırnaksızdır.
func TestExportCSVSubfieldInjection(t *testing.T) {
	f := newExportFixture(t)
	evil := `ok;=HYPERLINK("http://x","tıkla")`
	safe := `ok;'=HYPERLINK("http://x","tıkla")`
	require.NoError(t, testDB.Model(&models.GameTeam{}).Where("id = ?", f.teamIDs[0]).
		Update("name", models.LocalizedText{"tr": evil}).Error)
	require.NoError(t, testDB.Model(&models.GameQuestion{}).Where("id = ?", f.qIDs[1]).
		Update("text", models.LocalizedText{"tr": "Soru,@SUM(A1)"}).Error)
	var sess models.GameSession
	require.NoError(t, testDB.First(&sess, "id = ?", f.sid).Error)
	crlf := "satır\r\n=1+1"
	f.scoreEvent(sess, f.sqIDs[1], 2, "manual", -3, &crlf, time.Date(2026, 1, 15, 21, 40, 0, 0, time.UTC))

	rec := f.do(http.MethodGet, "/games/"+f.game+"/results.csv", nil)
	raw := rec.Body.String()
	assert.Contains(t, raw, `1,"'=HYPERLINK(""http://x"")",1,"`+strings.ReplaceAll(safe, `"`, `""`)+`",10,2,0,"active"`+"\r\n",
		"metin tırnaklı, sayılar tırnaksız")
	assert.Contains(t, raw, `,-5,0,0,"active"`, "negatif puan tırnaksız sayı")
	rows := f.csvOf(rec, "results.csv")
	assert.Equal(t, safe, rows[1][3])

	ans := f.csvOf(f.do(http.MethodGet, "/sessions/"+f.sid.String()+"/answers.csv", nil), "answers.csv")
	assert.Equal(t, safe, ans[1][2])
	assert.Equal(t, "Soru,'@SUM(A1)", ans[3][1])

	evRec := f.do(http.MethodGet, "/sessions/"+f.sid.String()+"/score-events.csv", nil)
	ev := f.csvOf(evRec, "score-events.csv")
	last := ev[len(ev)-1]
	assert.Equal(t, "satır\n'=1+1", last[6], "CRLF sonrası satır başı da kaçırılır")
	assert.Equal(t, "-3", last[4])
	assert.Contains(t, evRec.Body.String(), "\"satır\r\n'=1+1\"")

	// Satırları tırnağa bakmadan `;`/`,`/satır sonuyla bölen saf okuyucu da formül görmez.
	for _, p := range []string{"/games/" + f.game + "/results.csv", "/sessions/" + f.sid.String() + "/answers.csv", "/sessions/" + f.sid.String() + "/score-events.csv"} {
		body := strings.TrimPrefix(f.do(http.MethodGet, p, nil).Body.String(), "\xEF\xBB\xBF")
		for _, part := range strings.FieldsFunc(body, func(r rune) bool { return r == ';' || r == ',' || r == '\r' || r == '\n' || r == '\t' }) {
			if strings.ContainsRune("=+@", rune(part[0])) {
				t.Errorf("%s: kaçırılmamış alt alan %q", p, part)
			}
		}
	}
}
