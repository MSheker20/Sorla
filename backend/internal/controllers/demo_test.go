package controllers_test

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// POST /demo host token'ıyla oynanabilir bir oyun açar; DELETE sonrası o token geçersizdir.
func TestDemoHTTP(t *testing.T) {
	s := newStudioEnv(t)
	errCode(t, s.call(http.MethodPost, "/demo", "", nil), http.StatusUnauthorized, "unauthorized")
	res := s.ok(http.MethodPost, "/demo", nil, http.StatusCreated)
	game, token := res["game"].(obj)["id"].(string), res["host_token"].(string)
	require.NotEmpty(t, token)
	require.Equal(t, http.StatusOK, s.call(http.MethodGet, "/host/game/state", token, nil).Code)
	assert.NotContains(t, s.do(http.MethodGet, "/games", nil).Body.String(), game)

	s.ok(http.MethodDelete, "/demo", nil, http.StatusOK)
	assert.Equal(t, http.StatusUnauthorized, s.call(http.MethodGet, "/host/game/state", token, nil).Code)
	s.fail(http.MethodGet, "/games/"+game, nil, http.StatusNotFound, "not_found")
	s.ok(http.MethodDelete, "/demo", nil, http.StatusOK)

	for query, want := range map[string]string{"?lang=en": "en", "?lang=de": "tr"} {
		token := s.ok(http.MethodPost, "/demo"+query, nil, http.StatusCreated)["host_token"].(string)
		body := s.call(http.MethodGet, "/host/game/state", token, nil).Body.String()
		assert.Contains(t, body, `"content_locale":"`+want+`"`, query)
	}
	s.ok(http.MethodDelete, "/demo", nil, http.StatusOK)

	assert.Equal(t, []any{}, res["bots"])
	quiz := s.newQuiz(nil)
	s.newQuestion(quiz, "Soru")
	own := s.ok(http.MethodPost, "/demo", obj{"quiz_id": quiz}, http.StatusCreated)
	assert.Equal(t, []any{}, own["bots"])
	s.fail(http.MethodPost, "/demo", obj{"quiz_id": uuid.NewString()}, http.StatusNotFound, "not_found")
	s.fail(http.MethodPost, "/demo", obj{"quiz_id": quiz, "competition_id": quiz}, http.StatusBadRequest, "validation_failed")
	s.fail(http.MethodPost, "/demo", obj{"quiz_id": "x"}, http.StatusBadRequest, "validation_failed")
	s.ok(http.MethodDelete, "/demo", nil, http.StatusOK)
	s.ok(http.MethodGet, "/quizzes/"+quiz, nil, http.StatusOK)

	cid := s.ok(http.MethodPost, "/competitions", quizBody(nil), http.StatusCreated)["id"].(string)
	s.newTeam(cid, "A", nil)
	s.newTeam(cid, "B", nil)
	listData(t, s.do(http.MethodPut, "/competitions/"+cid+"/stages", obj{"stages": []obj{{"quiz_id": quiz}}}))
	bots := s.ok(http.MethodPost, "/demo", obj{"competition_id": cid}, http.StatusCreated)["bots"].([]any)
	require.Len(t, bots, 2)
	for _, b := range bots {
		require.NotEmpty(t, b.(obj)["team_id"])
		assert.Equal(t, http.StatusOK, s.call(http.MethodGet, "/play/state", b.(obj)["token"].(string), nil).Code)
	}
	s.ok(http.MethodDelete, "/demo", nil, http.StatusOK)
}
