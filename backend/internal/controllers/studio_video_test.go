package controllers_test

import (
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
)

// Soruya YouTube videosu: adres sunucuda kimliğe çevrilir; geçersiz adres, görselle birlikte
// kullanım ve geçersiz aralık reddedilir; PUT tam değiştirme videoyu kaldırır.
func TestQuestionVideoHTTP(t *testing.T) {
	s := newStudioEnv(t)
	qid := s.newQuiz(nil)
	withVideo := func(extra obj) obj {
		b := qBody("Videolu soru", 0, 2)
		b["video_url"] = "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s"
		for k, v := range extra {
			b[k] = v
		}
		return b
	}
	q := s.ok(http.MethodPost, "/quizzes/"+qid+"/questions", withVideo(obj{"video_start_sec": 10, "video_end_sec": 40, "video_autoplay": true}), http.StatusCreated)
	assert.Equal(t, "dQw4w9WgXcQ", q["video_id"])
	assert.EqualValues(t, 10, q["video_start_sec"])
	assert.EqualValues(t, 40, q["video_end_sec"])
	assert.Equal(t, true, q["video_autoplay"])

	path := "/quizzes/" + qid + "/questions"
	s.fail(http.MethodPost, path, withVideo(obj{"video_url": "https://vimeo.com/123"}), http.StatusBadRequest, "invalid_video_url")
	s.fail(http.MethodPost, path, withVideo(obj{"image_asset_id": uuid.NewString()}), http.StatusBadRequest, "video_with_image")
	s.fail(http.MethodPost, path, withVideo(obj{"video_start_sec": 30, "video_end_sec": 20}), http.StatusBadRequest, "validation_failed")

	upd := s.ok(http.MethodPut, "/questions/"+q["id"].(string), qBody("Videosuz", 0, 2), http.StatusOK)
	assert.Nil(t, upd["video_id"])
	assert.Equal(t, false, upd["video_autoplay"])
}
