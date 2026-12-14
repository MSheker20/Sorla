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
	rows := put([]obj{{"quiz_id": a, "question_count": 1, "advance_count": 2, "carry_points": true}, {"quiz_id": b}, {"quiz_id": a, "carry_points": true}})
	require.Len(t, rows, 3)
	assert.Equal(t, []string{a, b, a}, ids(rows, "quiz_id"))
	assert.Equal(t, true, rows[0].(obj)["carry_points"])
	assert.Equal(t, false, rows[2].(obj)["carry_points"])
	assert.EqualValues(t, 2, rows[2].(obj)["position"])
	assert.Equal(t, "fixed", rows[2].(obj)["scoring_rule"])
	assert.Nil(t, rows[2].(obj)["question_count"])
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
	path := "/competitions/" + e.ids[repository.OwnedCompetition].String() + "/stages"
	errCode(t, e.do("PUT", path, e.tokA, obj{"stages": []obj{{"quiz_id": b}}}), 400, "validation_failed")
}
