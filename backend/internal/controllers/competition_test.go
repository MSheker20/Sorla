package controllers_test

import (
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCompetitionCRUD(t *testing.T) {
	s := newStudioEnv(t)
	s.fail("POST", "/competitions", quizBody(obj{"theme_id": uuid.NewString()}), 400, "validation_failed")
	s.fail("POST", "/competitions", quizBody(obj{"default_locale": "de"}), 400, "unsupported_locale")
	name := uuid.NewString()
	newComp := func(suffix string) string {
		return s.ok("POST", "/competitions", quizBody(obj{"title": obj{"tr": name + suffix}, "players_enabled": false}), 201)["id"].(string)
	}
	a, b := newComp("a"), newComp("b")
	url := "/competitions?q=" + name + "&limit=1"
	page := s.ok("GET", url, nil, 200)
	first := ids(page["items"], "id")
	require.Len(t, first, 1)
	next := s.ok("GET", url+"&cursor="+page["next_cursor"].(string), nil, 200)
	assert.ElementsMatch(t, []string{a, b}, append(first, ids(next["items"], "id")...))
	assert.Nil(t, next["next_cursor"])
	path := "/competitions/" + a
	assert.Equal(t, false, s.ok("GET", path, nil, 200)["players_enabled"])
	updated := s.ok("PATCH", path, obj{"title": obj{"tr": "Final"}, "answer_mode": "both"}, 200)
	assert.Equal(t, "both", updated["answer_mode"])
	assert.Equal(t, false, updated["players_enabled"])
	s.fail("DELETE", path, obj{"confirm_title": "wrong"}, 400, "confirmation_mismatch")
	s.ok("DELETE", path, obj{"confirm_title": "Final"}, 200)
	s.fail("GET", path, nil, 404, "not_found")

	id := uuid.MustParse(b)
	game := models.Game{CompetitionID: &id, JoinMode: models.JoinTeams, Status: models.GameOpen, Title: s.quiz.Title,
		ContentLocales: s.quiz.ContentLocales, DefaultLocale: "tr", AnswerMode: models.ModePlayers, StartedAt: time.Now().UTC()}
	s.create(&game)
	rec := s.do("DELETE", "/competitions/"+b, obj{"confirm_title": name + "b"})
	errCode(t, rec, 409, "game_open")
	assert.Equal(t, game.ID.String(), decode(t, rec)["game_id"])
}

func TestCompetitionStages(t *testing.T) {
	s := newStudioEnv(t)
	s.fastLimit = true
	a, b, empty := s.newQuiz(nil), s.newQuiz(nil), s.newQuiz(nil)
	s.newQuestion(a, "A1")
	s.newQuestion(a, "A2")
	s.newQuestion(b, "B1")
	id := s.ok("POST", "/competitions", quizBody(nil), 201)["id"].(string)
	path := "/competitions/" + id + "/stages"
	put := func(stages []obj) []any { return listData(t, s.do("PUT", path, obj{"stages": stages})) }
	rows := put([]obj{{"quiz_id": a, "title": obj{"tr": "Ön eleme"}, "question_count": 1, "advance_count": 2, "carry_points": true}, {"quiz_id": b}, {"quiz_id": a, "carry_points": true}})
	require.Len(t, rows, 3)
	assert.Equal(t, []string{a, b, a}, ids(rows, "quiz_id"))
	assert.Equal(t, true, rows[0].(obj)["carry_points"])
	assert.Equal(t, false, rows[2].(obj)["carry_points"])
	assert.EqualValues(t, 2, rows[2].(obj)["position"])
	assert.Equal(t, "fixed", rows[2].(obj)["scoring_rule"])
	assert.Nil(t, rows[2].(obj)["question_count"])
	// Kart kapağı: etap adları sırayla, adı boş olanda quiz başlığı.
	card := s.ok("GET", "/competitions?limit=1", nil, 200)["items"].([]any)[0].(obj)
	require.Equal(t, id, card["id"])
	names := card["stage_names"].([]any)
	require.Len(t, names, 3)
	assert.Equal(t, obj{"tr": "Ön eleme"}, names[0])
	assert.Equal(t, s.ok("GET", "/quizzes/"+b, nil, 200)["title"], names[1])
	for _, tc := range []struct {
		name   string
		stages []obj
		code   string
	}{
		{"limit", make([]obj, 11), "stage_limit"},
		{"last", []obj{{"quiz_id": a, "advance_count": 1}}, "advance_without_next_stage"},
		{"advance", []obj{{"quiz_id": a, "advance_count": 0}, {"quiz_id": b}}, "validation_failed"},
		{"zero", []obj{{"quiz_id": a, "question_count": 0}}, "validation_failed"},
		{"negative", []obj{{"quiz_id": a, "question_count": -1}}, "validation_failed"},
		{"empty", []obj{{"quiz_id": empty}}, "validation_failed"},
		{"missing", []obj{{"quiz_id": uuid.NewString()}}, "validation_failed"},
		{"overflow", []obj{{"quiz_id": a, "question_count": 1}, {"quiz_id": b}, {"quiz_id": a, "question_count": 2}}, "validation_failed"},
		{"exhausted", []obj{{"quiz_id": a}, {"quiz_id": a}}, "validation_failed"},
		{"rule", []obj{{"quiz_id": a, "scoring_rule": "unknown"}}, "validation_failed"},
		{"mode", []obj{{"quiz_id": a, "answer_mode": "unknown"}}, "validation_failed"},
	} {
		t.Run(tc.name, func(t *testing.T) { errCode(t, s.do("PUT", path, obj{"stages": tc.stages}), 400, tc.code) })
	}
	assert.Equal(t, rows, listData(t, s.do("GET", path, nil)))
	assert.Empty(t, put([]obj{}))
	assert.Empty(t, listData(t, s.do("GET", path, nil)))
}

func TestQuizInCompetition(t *testing.T) {
	s := newStudioEnv(t)
	q := s.newQuiz(nil)
	s.newQuestion(q, "Q")
	id := s.ok("POST", "/competitions", quizBody(obj{"tiebreak_quiz_id": q}), 201)["id"].(string)
	path := "/competitions/" + id
	quiz := "/quizzes/" + q
	confirm := obj{"confirm_title": "Bilgi Yarışması"}
	check := func() {
		rec := s.do("DELETE", quiz, confirm)
		errCode(t, rec, 409, "quiz_in_competition")
		assert.Equal(t, []any{obj{"id": id, "title": quizBody(nil)["title"]}}, decode(t, rec)["competitions"])
	}
	s.fail("DELETE", quiz, obj{"confirm_title": "x"}, 400, "confirmation_mismatch")
	check()
	listData(t, s.do("PUT", path+"/stages", obj{"stages": []obj{{"quiz_id": q}}}))
	check()
	s.ok("PATCH", path, obj{"tiebreak_quiz_id": nil}, 200)
	check()
	s.ok("DELETE", path, confirm, 200)
	s.ok("DELETE", quiz, confirm, 200)
}

func TestCompetitionForeignQuiz(t *testing.T) {
	e := newTenantEnv(t)
	list := data(t, e.do("GET", "/competitions", e.tokB, nil), 200)
	assert.Empty(t, list["items"])
	errCode(t, e.do("POST", "/competitions", e.tokB, quizBody(obj{"tiebreak_quiz_id": e.quiz.ID})), 404, "not_found")
	b := data(t, e.do("POST", "/quizzes", e.tokB, quizBody(nil)), 201)["id"].(string)
	data(t, e.do("POST", "/quizzes/"+b+"/questions", e.tokB, qBody("B", 0, 3)), 201)
	foreign := "/competitions/" + e.ids[repository.OwnedCompetition].String()
	errCode(t, e.do("POST", foreign+"/games", e.tokB, obj{"request_id": uuid.NewString()}), 404, "not_found")
	path := foreign + "/stages"
	errCode(t, e.do("PUT", path, e.tokA, obj{"stages": []obj{{"quiz_id": b}}}), 400, "validation_failed")
}

func TestQuickGameContract(t *testing.T) {
	s := newStudioEnv(t)
	q := s.newQuiz(nil)
	s.newQuestion(q, "A")
	path := "/quizzes/" + q
	for _, key := range []string{"join_mode", "stages", "team_ids"} {
		s.fail("POST", path+"/games", obj{"request_id": uuid.NewString(), key: nil}, 400, "validation_failed")
	}
	assert.True(t, s.ok("GET", path+"/readiness", nil, 200)["ready"].(bool))
	res := s.openGame(q, obj{"host_label": "PC"})
	g := res["game"].(obj)
	assert.Equal(t, "open", g["join_mode"])
	assert.Nil(t, g["competition_id"])
	assert.Len(t, s.ok("GET", "/games/"+g["id"].(string), nil, 200)["stages"], 1)
	for _, item := range s.ok("GET", "/quizzes", nil, 200)["items"].([]any) {
		assert.NotContains(t, item, "team_count")
	}
}

func TestCompetitionReadinessAndOpen(t *testing.T) {
	s := newStudioEnv(t)
	s.fastLimit = true
	cid := s.ok("POST", "/competitions", quizBody(obj{"answer_mode": "both", "players_enabled": false}), 201)["id"].(string)
	path := "/competitions/" + cid
	ready := func() obj { return s.ok("GET", path+"/readiness", nil, 200) }
	assert.ElementsMatch(t, []string{"no_stages", "not_enough_teams"}, ids(ready()["problems"], "code"))
	s.fail("POST", path+"/games", obj{"request_id": uuid.NewString()}, 422, "competition_not_ready")
	for _, name := range []string{"A", "B"} {
		s.newTeam(cid, name, nil)
	}
	a := s.newQuiz(obj{"title": obj{"tr": "İlk"}, "content_locales": []string{"tr"}})
	b := s.newQuiz(obj{"title": obj{"en": "Second"}, "content_locales": []string{"en"}, "default_locale": "en"})
	qa := s.newQuestion(a, "Bir")["id"].(string)
	qb := models.Question{QuizID: uuid.MustParse(b), Text: models.LocalizedText{"en": "Two"}}
	s.create(&qb)
	for i, v := range []string{"Yes", "No"} {
		s.create(&models.Option{QuestionID: qb.ID, Position: int16(i), Text: models.LocalizedText{"en": v}, IsCorrect: i == 0})
	}
	s.create(&models.QuizSlide{QuizID: qb.QuizID, SlideContent: models.SlideContent{Title: models.LocalizedText{"en": "Intro"}}})
	s.create(&models.QuizSlide{QuizID: qb.QuizID, AfterQuestionID: &qb.ID, SlideContent: models.SlideContent{Title: models.LocalizedText{"en": "Outro"}}})
	stages := listData(t, s.do("PUT", path+"/stages", obj{"stages": []obj{{"quiz_id": a}, {"quiz_id": b}}}))
	report := ready()
	require.Equal(t, true, report["ready"], report)
	warnings := report["warnings"].([]any)
	require.Len(t, warnings, 2)
	assert.Equal(t, "missing_translation", warnings[0].(obj)["code"])
	assert.Equal(t, stages[0].(obj)["id"], warnings[0].(obj)["ref_id"])
	assert.Equal(t, "en", warnings[0].(obj)["locale"])
	require.NoError(t, testDB.Model(&models.Question{}).Where("id = ?", qa).Update("text", models.LocalizedText{"en": "missing"}).Error)
	assert.Contains(t, ids(ready()["problems"], "code"), "missing_default_text")
	require.NoError(t, testDB.Model(&models.Question{}).Where("id = ?", qa).Update("text", models.LocalizedText{"tr": "Bir"}).Error)
	game := s.ok("POST", path+"/games", obj{"request_id": uuid.NewString()}, 201)["game"].(obj)
	assert.Nil(t, game["quiz_id"])
	assert.Equal(t, cid, game["competition_id"])
	assert.Equal(t, "both", game["answer_mode"])
	assert.Equal(t, false, game["players_enabled"])
	gid := game["id"].(string)
	detail := s.ok("GET", "/games/"+gid, nil, 200)
	assert.Equal(t, cid, detail["competition_id"])
	require.Len(t, detail["stages"], 2)
	for i, expect := range []string{"Bir", "Two"} {
		stage := detail["stages"].([]any)[i].(obj)
		assert.Equal(t, []string{"İlk", "Second"}[i], stage["title"].(obj)["tr"])
		var q models.GameQuestion
		require.NoError(t, testDB.Where("stage_id = ?", stage["id"]).First(&q).Error)
		assert.Equal(t, models.LocalizedText{"tr": expect, "en": expect}, q.Text)
		var opt models.GameOption
		require.NoError(t, testDB.Where("game_question_id = ?", q.ID).First(&opt).Error)
		assert.Equal(t, opt.Text["tr"], opt.Text["en"])
	}
	var slides []models.GameSlide
	require.NoError(t, testDB.Where("game_id = ?", gid).Find(&slides).Error)
	require.Len(t, slides, 2)
	for _, slide := range slides {
		assert.Equal(t, detail["stages"].([]any)[1].(obj)["id"], slide.StageID.String())
		assert.Equal(t, slide.Title["en"], slide.Title["tr"])
	}
	s.ok("DELETE", "/questions/"+qa, nil, 200)
	assert.Contains(t, ids(ready()["problems"], "code"), "stage_empty")
	assert.Empty(t, listData(t, s.do("GET", "/quizzes/"+a+"/games", nil)))
}
