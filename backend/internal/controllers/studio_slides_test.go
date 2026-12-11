package controllers_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Ara slayt: oluşturma, sıralama, boş slayt reddi; soru silinince slayt önceki soruya kayar.
func TestQuizSlidesHTTP(t *testing.T) {
	s := newStudioEnv(t)
	qid := s.newQuiz(nil)
	q1 := s.ok(http.MethodPost, "/quizzes/"+qid+"/questions", qBody("Bir", 0, 2), http.StatusCreated)["id"].(string)
	q2 := s.ok(http.MethodPost, "/quizzes/"+qid+"/questions", qBody("İki", 0, 2), http.StatusCreated)["id"].(string)
	path := "/quizzes/" + qid + "/slides"

	s.fail(http.MethodPost, path, obj{}, http.StatusBadRequest, "slide_empty")
	a := s.ok(http.MethodPost, path, obj{"after_question_id": q2, "title": obj{"tr": "A"}}, http.StatusCreated)
	b := s.ok(http.MethodPost, path, obj{"after_question_id": q2, "title": obj{"tr": "B"}, "position": 0,
		"video_url": "https://youtu.be/dQw4w9WgXcQ"}, http.StatusCreated)
	assert.Equal(t, "dQw4w9WgXcQ", b["video_id"])
	s.ok(http.MethodPost, path, obj{"after_question_id": q1, "title": obj{"tr": "C"}}, http.StatusCreated)

	list := listData(t, s.do(http.MethodGet, path, nil))
	require.Len(t, list, 3)

	// q2 silinince A ve B, q1'in arkasındaki C'nin ardına, kendi sıralarıyla (B, A) eklenir.
	s.ok(http.MethodDelete, "/questions/"+q2, nil, http.StatusOK)
	order := map[string]float64{}
	for _, it := range listData(t, s.do(http.MethodGet, path, nil)) {
		m := it.(map[string]any)
		assert.Equal(t, q1, m["after_question_id"])
		order[m["title"].(map[string]any)["tr"].(string)] = m["position"].(float64)
	}
	assert.Equal(t, map[string]float64{"C": 0, "B": 1, "A": 2}, order)

	upd := s.ok(http.MethodPut, "/slides/"+a["id"].(string), obj{"title": obj{"tr": "A2"}}, http.StatusOK)
	assert.Nil(t, upd["after_question_id"], "PUT tam değiştirir: bağ kalkınca en başa gider")
	s.ok(http.MethodDelete, "/slides/"+a["id"].(string), nil, http.StatusOK)
}
