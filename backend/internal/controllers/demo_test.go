package controllers_test

import (
	"net/http"
	"testing"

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
}
