package services

import (
	"fmt"
	"strings"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/MSheker20/Sorla/backend/pkg/mediaproc"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func versusInput(n int) QuestionInput {
	in := QuestionInput{Type: questiontypes.Versus, Text: tx("Hangisi daha iyi", "Which is better")}
	for i := range n {
		in.Entries = append(in.Entries, EntryInput{Text: tx(fmt.Sprintf("Giriş %d", i), "")})
	}
	return in
}

func entryTexts(es []models.QuestionEntry) []string {
	out := make([]string, len(es))
	for i, e := range es {
		out[i] = e.Text["tr"]
	}
	return out
}

func TestVersusQuestionCRUD(t *testing.T) {
	se := newStudioEnv(t, 0, 0)
	for _, n := range []int{0, 1, 17} {
		_, err := se.studio.CreateQuestion(se.ctx, se.quiz, versusInput(n))
		require.ErrorIs(t, err, ErrEntryCount, n)
	}
	bad := map[string]func(*QuestionInput){
		"boş metin":        func(in *QuestionInput) { in.Entries[0].Text = tx(" ", "") },
		"uzun metin":       func(in *QuestionInput) { in.Entries[0].Text = tx(strings.Repeat("ğ", 81), "") },
		"süre 61":          func(in *QuestionInput) { in.TimeLimitSec = ptr(61) },
		"şık":              func(in *QuestionInput) { in.Options = mcq("x", 0, 2).Options },
		"açıklama":         func(in *QuestionInput) { in.Explanation = tx("a", "") },
		"video":            func(in *QuestionInput) { in.VideoURL = "dQw4w9WgXcQ" },
		"başkasının medya": func(in *QuestionInput) { in.Entries[0].ImageAssetID = ptr(uuid.New()) },
	}
	for name, mod := range bad {
		in := versusInput(4)
		mod(&in)
		_, err := se.studio.CreateQuestion(se.ctx, se.quiz, in)
		require.Error(t, err, name)
	}
	other := mcq("x", 0, 2)
	other.Entries = versusInput(2).Entries
	_, err := se.studio.CreateQuestion(se.ctx, se.quiz, other)
	require.ErrorIs(t, err, ErrValidation, "başka tipte giriş olmaz")

	in := versusInput(16)
	in.Points, in.LiveTally = ptr(500), true
	v, err := se.studio.CreateQuestion(se.ctx, se.quiz, in)
	require.NoError(t, err)
	require.EqualValues(t, defaultVoteSec, v.Question.TimeLimitSec)
	require.Equal(t, defaultQuestionPts, v.Question.Points, "puan yok sayılır")
	require.True(t, v.Question.LiveTally)
	require.Len(t, v.Question.Entries, 16)

	// Tam değiştirme: sıra ve sayı yeni listeden gelir.
	up := versusInput(3)
	up.Entries[0], up.Entries[2] = up.Entries[2], up.Entries[0]
	v, err = se.studio.UpdateQuestion(se.ctx, v.Question.ID, up)
	require.NoError(t, err)
	require.Equal(t, []string{"Giriş 2", "Giriş 1", "Giriş 0"}, entryTexts(v.Question.Entries))

	cp, err := se.studio.DuplicateQuestion(se.ctx, v.Question.ID)
	require.NoError(t, err)
	require.Equal(t, entryTexts(v.Question.Entries), entryTexts(cp.Question.Entries))
	require.NotEqual(t, v.Question.Entries[0].ID, cp.Question.Entries[0].ID)

	// Tip değişince girişler silinir.
	v, err = se.studio.UpdateQuestion(se.ctx, v.Question.ID, mcq("x", 0, 2))
	require.NoError(t, err)
	require.Empty(t, v.Question.Entries)

	// Değer tahmini kopyası doğru değeri taşır (CHECK yüzünden eskiden hata veriyordu).
	num, err := se.studio.CreateQuestion(se.ctx, se.quiz, QuestionInput{Type: questiontypes.Numeric, Text: tx("Kaç", ""), CorrectValue: ptr(3.5)})
	require.NoError(t, err)
	dup, err := se.studio.DuplicateQuestion(se.ctx, num.Question.ID)
	require.NoError(t, err)
	require.Equal(t, 3.5, *dup.Question.CorrectValue)
}

func gameEntries(t *testing.T, game uuid.UUID) []models.GameEntry {
	t.Helper()
	var out []models.GameEntry
	require.NoError(t, testStore.DB().Joins("JOIN game_questions q ON q.id = game_entries.game_question_id").
		Where("q.game_id = ?", game).Order("q.position, game_entries.position").Find(&out).Error)
	return out
}

func TestVersusOpenGameCopiesAndShuffles(t *testing.T) {
	se := newStudioEnv(t, 0, 0)
	in := versusInput(16)
	in.ShuffleEntries = true
	src, err := se.studio.CreateQuestion(se.ctx, se.quiz, in)
	require.NoError(t, err)
	res := se.quick()
	got := gameEntries(t, res.Game.ID)
	require.Len(t, got, 16)
	texts, ids := map[string]bool{}, map[uuid.UUID]bool{}
	order := make([]string, 16)
	for i, e := range got {
		require.EqualValues(t, i, e.Position)
		texts[e.Text["tr"]], ids[e.ID], order[i] = true, true, e.Text["tr"]
	}
	require.Len(t, texts, 16, "karıştırma giriş kaybetmez")
	require.NotEqual(t, entryTexts(src.Question.Entries), order, "16! içinde aynı sıra pratikte olmaz")
	for _, e := range src.Question.Entries {
		require.False(t, ids[e.ID], "stüdyo kimliği oyuna taşınmaz")
	}

	plain := newStudioEnv(t, 0, 0)
	src, err = plain.studio.CreateQuestion(plain.ctx, plain.quiz, versusInput(5))
	require.NoError(t, err)
	for i, e := range gameEntries(t, plain.quick().Game.ID) {
		require.Equal(t, src.Question.Entries[i].Text, e.Text)
	}
}

// TestVersusCompetition: girişler yarışma açılışında da kopyalanır ve oyun dillerine çözülür; eşitlik havuzuna girmez.
func TestVersusCompetition(t *testing.T) {
	se := newStudioEnv(t, 1, 2)
	_, err := se.studio.CreateQuestion(se.ctx, se.quiz, versusInput(3))
	require.NoError(t, err)
	_, err = se.studio.ReplaceCompetitionStages(se.ctx, se.competition, []CompetitionStageInput{{QuizID: se.quiz}})
	require.NoError(t, err)
	_, err = se.studio.PatchCompetition(se.ctx, se.competition, CompetitionInput{TiebreakQuizID: Opt[*uuid.UUID]{Set: true, Val: &se.quiz}})
	require.NoError(t, err)
	res, err := se.studio.OpenGame(se.ctx, se.competition, OpenGameInput{Competition: true, RequestID: uuid.New()}, Client{})
	require.NoError(t, err)
	got := gameEntries(t, res.Game.ID)
	require.Len(t, got, 3)
	require.Equal(t, "Giriş 0", got[0].Text["en"], "eksik çeviri varsayılan dilden dolar")
	var pool []string
	require.NoError(t, testStore.DB().Model(&models.GameQuestion{}).Where("game_id = ? AND stage_id IS NULL", res.Game.ID).Pluck("type", &pool).Error)
	require.Equal(t, []string{questiontypes.MultipleChoice}, pool)
}

func TestVersusMediaInUse(t *testing.T) {
	se := newStudioEnv(t, 0, 0)
	st, err := mediaproc.NewStorage(t.TempDir())
	require.NoError(t, err)
	media := NewMedia(MediaOptions{Store: testStore, Storage: st, Clock: se.clock})
	img, err := media.Upload(se.ctx, UploadInput{Data: pngBytes(t, 70, 70), OriginalName: "g.png", OwnerID: testOwner})
	require.NoError(t, err)
	in := versusInput(2)
	in.Entries[1].ImageAssetID = &img.Asset.ID
	_, err = se.studio.CreateQuestion(se.ctx, se.quiz, in)
	require.NoError(t, err)
	require.ErrorIs(t, media.DeleteMedia(se.ctx, img.Asset.ID), ErrMediaInUse)
}
