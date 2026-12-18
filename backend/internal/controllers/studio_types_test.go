package controllers_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Soru tipleri: doğru/yanlışta şık metinlerini sunucu yazar ve tam 2 şık + tek doğru ister;
// çoktan seçmelide birden çok doğru şık kabul edilir.
func TestQuestionTypesHTTP(t *testing.T) {
	s := newStudioEnv(t)
	qid := s.newQuiz(nil) // içerik dilleri tr, en
	path := "/quizzes/" + qid + "/questions"

	tf := qBody("Dünya düzdür.", 1, 2)
	tf["type"] = "true_false"
	q := s.ok(http.MethodPost, path, tf, http.StatusCreated)
	assert.Equal(t, "true_false", q["type"])
	opts := q["options"].([]any)
	require.Len(t, opts, 2)
	assert.Equal(t, obj{"tr": "Doğru", "en": "True"}, obj(opts[0].(map[string]any)["text"].(map[string]any)))
	assert.Equal(t, true, opts[1].(map[string]any)["is_correct"])

	bad := qBody("x", 0, 3)
	bad["type"] = "true_false"
	s.fail(http.MethodPost, path, bad, http.StatusBadRequest, "option_count")
	bad = qBody("x", 0, 2)
	bad["type"] = "true_false"
	bad["options"].([]obj)[1]["is_correct"] = true
	s.fail(http.MethodPost, path, bad, http.StatusBadRequest, "correct_option_required")

	multi := qBody("İki doğru", 0, 3)
	multi["options"].([]obj)[2]["is_correct"] = true
	q = s.ok(http.MethodPost, path, multi, http.StatusCreated)
	n := 0
	for _, o := range q["options"].([]any) {
		if o.(map[string]any)["is_correct"] == true {
			n++
		}
	}
	assert.Equal(t, 2, n)

	num := obj{"type": "numeric", "text": obj{"tr": "Kaç?"}, "options": []obj{}}
	s.fail(http.MethodPost, path, num, http.StatusBadRequest, "validation_failed")
	num["correct_value"] = 3.75
	q = s.ok(http.MethodPost, path, num, http.StatusCreated)
	assert.Equal(t, "numeric", q["type"])
	assert.Equal(t, 3.75, q["correct_value"])
	num["options"] = []obj{{"text": obj{"tr": "A"}, "is_correct": true}}
	s.fail(http.MethodPost, path, num, http.StatusBadRequest, "option_count")

	vs := obj{"type": "versus", "text": obj{"tr": "Hangisi?"}, "entries": []obj{{"text": obj{"tr": "Çay"}}}}
	s.fail(http.MethodPost, path, vs, http.StatusBadRequest, "invalid_entry_count")
	vs["entries"] = []obj{{"text": obj{"tr": "Çay"}}, {"text": obj{"tr": "Kahve"}}}
	vs["shuffle_entries"] = true
	q = s.ok(http.MethodPost, path, vs, http.StatusCreated)
	assert.Equal(t, true, q["shuffle_entries"])
	assert.Equal(t, false, q["live_tally"])
	assert.EqualValues(t, 10, q["time_limit_sec"])
	assert.Equal(t, obj{"tr": "Kahve"}, obj(q["entries"].([]any)[1].(map[string]any)["text"].(map[string]any)))
}

// Yazı tipi soruda ve temada izin listesinden seçilir; boş bırakılan soru temayı izler, kopya korur (PC §3.4, §3.8).
func TestQuestionFontValidation(t *testing.T) {
	s := newStudioEnv(t)
	qid := s.newQuiz(nil)
	path := "/quizzes/" + qid + "/questions"
	assert.Equal(t, "theme", s.ok(http.MethodPost, path, qBody("Bir", 0, 2), http.StatusCreated)["font"])
	b := qBody("İki", 0, 2)
	b["font"] = "lora"
	q := s.ok(http.MethodPost, path, b, http.StatusCreated)
	assert.Equal(t, "lora", q["font"])
	assert.Equal(t, "lora", s.ok(http.MethodPost, "/questions/"+q["id"].(string)+"/duplicate", nil, http.StatusCreated)["font"])
	b["font"] = "comic_sans"
	s.fail(http.MethodPost, path, b, http.StatusBadRequest, "validation_failed")
	s.ok(http.MethodPost, "/themes", themeBody(obj{"font_family": "lexend"}), http.StatusCreated)
}
