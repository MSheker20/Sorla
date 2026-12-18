package controllers_test

import (
	"bytes"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/xuri/excelize/v2"
)

// Sonuç dosyası (PC §8.12): dört sayfa, formül olarak çalışmayan metinler.

type exportFixture struct {
	*studioEnv
	quiz, game, stage string
	sid               uuid.UUID
	teamIDs           []uuid.UUID // oyun grupları (evilNames sırasıyla)
	qIDs              []string    // oyun soruları
	sqIDs             []uuid.UUID
}

var evilNames = []string{"=cmd|' /C calc'!A0", "@SUM(A1)", "-1+1", "+1"}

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

func (f *exportFixture) workbook(query string) *excelize.File {
	f.t.Helper()
	rec := f.do(http.MethodGet, "/games/"+f.game+"/results.xlsx"+query, nil)
	require.Equal(f.t, http.StatusOK, rec.Code, rec.Body.String())
	assert.Equal(f.t, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", rec.Header().Get("Content-Type"))
	assert.Regexp(f.t, `^attachment; filename="sorla-[0-9a-f]{8}-results\.xlsx"$`, rec.Header().Get("Content-Disposition"))
	assert.Equal(f.t, "no-store", rec.Header().Get("Cache-Control"))
	x, err := excelize.OpenReader(bytes.NewReader(rec.Body.Bytes()))
	require.NoError(f.t, err)
	return x
}

func sheetRows(t *testing.T, x *excelize.File, sheet string) [][]string {
	t.Helper()
	rows, err := x.GetRows(sheet)
	require.NoError(t, err)
	return rows
}

func TestExportResultsJSON(t *testing.T) {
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
		assert.Equal(t, evilNames[w.team], r["name"].(obj)["tr"])
	}
}

func TestExportResultsWorkbook(t *testing.T) {
	f := newExportFixture(t)
	x := f.workbook("?lang=tr")
	assert.Equal(t, []string{"Sıralama", "Soru analizi", "Cevaplar", "Puan hareketleri"}, x.GetSheetList())
	title := "=HYPERLINK(\"http://x\")"
	assert.Equal(t, [][]string{
		{"Etap", "Sıra", "Grup", "Puan", "Doğru", "Eşitlik puanı", "Durum"},
		{title, "1", evilNames[0], "10", "2", "0"},
		{title, "2", evilNames[2], "0", "0", "0"},
		{title, "3", evilNames[1], "-5", "0", "0"},
		{title, "", evilNames[3], "0", "0", "0", "Çekildi"},
	}, trimRows(sheetRows(t, x, "Sıralama")))

	an := sheetRows(t, x, "Soru analizi")
	require.Len(t, an, 3)
	assert.Equal(t, []string{title, "1", "=1+1 kaçtır?", "A", "2", "1", "50%", "1.5", "", "1", "1", "0", "0", "0", "0"}, an[1])
	assert.Equal(t, []string{title, "2", "İkinci soru", "A", "1", "1", "100%", "1.5", "", "1", "0", "0", "0", "0", "0"}, an[2], "iptal edilen cevap sayılmaz")

	assert.Equal(t, [][]string{
		{"Etap", "Grup", "S1", "S2", "Doğru", "Puan"},
		{title, evilNames[0], "A ✓", "A ✓", "2", "10"},
		{title, evilNames[2], "–", "–", "0", "0"},
		{title, evilNames[1], "B ✗", "–", "0", "-5"},
		{title, evilNames[3], "–", "–", "0", "0"},
	}, sheetRows(t, x, "Cevaplar"))

	ev := sheetRows(t, x, "Puan hareketleri")
	require.Len(t, ev, 3)
	// Saatler Europe/Istanbul (UTC+3): 21:30:47Z → 00:30:47.
	assert.Equal(t, []string{"2026-01-16 00:30:47", title, evilNames[0], "Cevap", "10", "1", "", "Sunucu"}, trimRows(ev)[1][1:])
	assert.Equal(t, []string{"2026-01-16 00:30:50", title, evilNames[1], "Elle", "-5", "1", "=cmd|' /C calc'!A0", "Sunucu"}, trimRows(ev)[2][1:])

	// "=" ile başlayan adlar metindir: hiçbir hücrede formül yoktur.
	for _, sheet := range x.GetSheetList() {
		for r, row := range sheetRows(t, x, sheet) {
			for c := range row {
				cell, err := excelize.CoordinatesToCellName(c+1, r+1)
				require.NoError(t, err)
				formula, err := x.GetCellFormula(sheet, cell)
				require.NoError(t, err)
				assert.Empty(t, formula, sheet+"!"+cell)
			}
		}
	}
	assert.Equal(t, []string{"Ranking", "Question analysis", "Answers", "Score changes"}, f.workbook("?lang=en").GetSheetList())
	assert.Equal(t, "Sıralama", f.workbook("").GetSheetList()[0], "dil verilmezse oyunun varsayılan dili")
}

// trimRows satır sonundaki boş hücreleri atar.
func trimRows(rows [][]string) [][]string {
	for i, r := range rows {
		for len(r) > 0 && r[len(r)-1] == "" {
			r = r[:len(r)-1]
		}
		rows[i] = r
	}
	return rows
}

func TestGameSummaryHTTP(t *testing.T) {
	f := newExportFixture(t)
	path := "/games/" + f.game + "/summary"
	assert.Nil(t, data(t, f.do(http.MethodGet, path, nil), http.StatusOK)["summary"], "son etap bitmeden özet yok")

	// Fikstür geçmiş tarihlidir; gruplar sorulardan önce katılmış olmalı.
	require.NoError(t, testDB.Model(&models.StageTeam{}).Where("stage_id = ?", f.stage).
		Update("created_at", time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)).Error)
	require.NoError(t, testDB.Model(&models.StageTeam{}).Where("stage_id = ? AND status = 'withdrawn'", f.stage).
		Update("withdrawn_at", time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC)).Error)
	require.NoError(t, testDB.Model(&models.GameStage{}).Where("id = ?", f.stage).Update("status", models.StageCompleted).Error)
	sum := data(t, f.do(http.MethodGet, path, nil), http.StatusOK)["summary"].(obj)
	assert.Equal(t, 3.0, sum["team_count"])
	assert.Equal(t, 2.0, sum["correct"])
	assert.Equal(t, 6.0, sum["possible"])
	hard := sum["hardest"].(obj)
	assert.Equal(t, 2.0, hard["ordinal"])
	assert.Equal(t, "A", hard["correct_letters"])
	assert.Nil(t, hard["top_wrong"], "iptal edilen cevap sayılmaz")
	assert.Equal(t, obj{"option": "B", "count": 1.0}, sum["easiest"].(obj)["top_wrong"])
	assert.Equal(t, obj{"team_id": f.teamIDs[0].String(), "avg_ms": 1500.0}, sum["fastest"])
	assert.Equal(t, obj{"team_ids": []any{f.teamIDs[0].String()}, "length": 2.0}, sum["streak"])
	teams := sum["teams"].([]any)
	require.Len(t, teams, 4)
	assert.Equal(t, true, teams[0].(obj)["knew_hardest"])
	assert.Equal(t, 2.0, teams[0].(obj)["questions"])
	assert.Nil(t, teams[3].(obj)["rank"])
	assert.NotEmpty(t, teams[0].(obj)["color"])
	assert.NotEmpty(t, teams[0].(obj)["shape"])
	full := data(t, f.do(http.MethodGet, path, nil), http.StatusOK)
	assert.NotEmpty(t, full["title"])
	assert.Contains(t, full, "theme")
	errCode(t, f.do(http.MethodGet, "/games/"+uuid.NewString()+"/summary", nil), http.StatusNotFound, "not_found")
}

func TestExportEmptyGameAndUnknownIDs(t *testing.T) {
	s := newStudioEnv(t)
	quiz := s.newQuiz(nil)
	s.newQuestion(quiz, "S")
	game := s.openGame(quiz, obj{})["game"].(obj)["id"].(string)
	d := data(t, s.do(http.MethodGet, "/games/"+game+"/results", nil), http.StatusOK)
	st := d["stages"].([]any)[0].(obj)
	assert.Empty(t, st["ranking"])
	assert.Nil(t, st["tie_resolution"])
	x := (&exportFixture{studioEnv: s, game: game}).workbook("")
	assert.Len(t, sheetRows(t, x, "Sıralama"), 1, "yalnızca başlık")

	// Bilinmeyen kaynakta hata zarflı JSON'dur.
	for _, p := range []string{"/games/%s/results", "/games/%s/results.xlsx", "/quizzes/%s/import-template.xlsx"} {
		rec := s.do(http.MethodGet, fmt.Sprintf(p, uuid.NewString()), nil)
		errCode(t, rec, http.StatusNotFound, "not_found")
		assert.Contains(t, rec.Header().Get("Content-Type"), "application/json")
		assert.Empty(t, rec.Header().Get("Content-Disposition"))
		errCode(t, s.do(http.MethodGet, fmt.Sprintf(p, "zzz"), nil), http.StatusNotFound, "not_found")
	}
}
