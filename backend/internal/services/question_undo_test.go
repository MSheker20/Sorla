package services

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestSetQuestionValues(t *testing.T) {
	se := newStudioEnv(t, 3, 0)
	n := func(v int) *int { return &v }
	a, b := se.qs[0].Question.ID, se.qs[1].Question.ID
	got, err := se.studio.SetQuestionValues(se.ctx, se.quiz, []QuestionValues{{ID: a, TimeLimitSec: n(3600)}, {ID: b, TimeLimitSec: n(5), Points: n(10000)}})
	require.NoError(t, err)
	assert.EqualValues(t, 3600, got[0].Question.TimeLimitSec)
	assert.Equal(t, se.qs[0].Question.Points, got[0].Question.Points, "gönderilmeyen değer değişmez")
	assert.EqualValues(t, 5, got[1].Question.TimeLimitSec)
	assert.Equal(t, 10000, got[1].Question.Points)

	for name, v := range map[string]QuestionValues{
		"süre kısa": {TimeLimitSec: n(4)}, "süre uzun": {TimeLimitSec: n(3601)}, "puan 0": {Points: n(0)}, "puan çok": {Points: n(10001)}, "boş": {},
	} {
		v.ID = b
		_, err := se.studio.SetQuestionValues(se.ctx, se.quiz, []QuestionValues{{ID: a, Points: n(77)}, v})
		require.ErrorIs(t, err, ErrValidation, name)
	}
	vs, err := se.studio.ListQuestions(se.ctx, se.quiz)
	require.NoError(t, err)
	assert.NotEqual(t, 77, vs[0].Question.Points, "ya hepsi ya hiçbiri")
}

func TestRestoreQuestion(t *testing.T) {
	se := newStudioEnv(t, 3, 0)
	th := se.newTheme()
	ids := []uuid.UUID{se.qs[0].Question.ID, se.qs[1].Question.ID, se.qs[2].Question.ID}
	require.NoError(t, se.setThemes(ids[1:2], &th))
	slide := func(after uuid.UUID) uuid.UUID {
		sl, err := se.studio.CreateSlide(se.ctx, se.quiz, SlideInput{AfterQuestionID: &after, Title: tx("Slayt", "Slide")})
		require.NoError(t, err)
		return sl.ID
	}
	first, mine := slide(ids[0]), slide(ids[1])
	before, err := se.studio.ListQuestions(se.ctx, se.quiz)
	require.NoError(t, err)

	require.NoError(t, se.studio.DeleteQuestion(se.ctx, ids[1]))
	_, err = se.studio.RestoreQuestion(se.ctx, uuid.New(), ids[1])
	require.ErrorIs(t, err, ErrNotFound, "başka quiz üzerinden geri alınamaz")
	after, err := se.studio.RestoreQuestion(se.ctx, se.quiz, ids[1])
	require.NoError(t, err)
	require.Len(t, after, 3)
	for i := range before {
		assert.Equal(t, before[i].Question.ID, after[i].Question.ID)
		assert.Equal(t, before[i].Question.Position, after[i].Question.Position)
	}
	assert.Equal(t, before[1].Options, after[1].Options)
	assert.Equal(t, &th, after[1].Question.ThemeID)
	slides, err := se.studio.ListSlides(se.ctx, se.quiz)
	require.NoError(t, err)
	anchors := map[uuid.UUID]uuid.UUID{}
	for _, sl := range slides {
		anchors[sl.ID] = *sl.AfterQuestionID
	}
	assert.Equal(t, map[uuid.UUID]uuid.UUID{first: ids[0], mine: ids[1]}, anchors)

	_, err = se.studio.RestoreQuestion(se.ctx, se.quiz, ids[1])
	require.ErrorIs(t, err, ErrNotFound, "ikinci geri alma")
	require.NoError(t, se.studio.DeleteQuestion(se.ctx, ids[0]))
	se.clock.Advance(undoTTL + time.Second)
	_, err = se.studio.RestoreQuestion(se.ctx, se.quiz, ids[0])
	require.ErrorIs(t, err, ErrNotFound, "süresi geçti")
}
