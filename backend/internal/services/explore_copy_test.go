package services

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// asset hesabın diskte dosyası olan medyasını açar; etiket ve özgün ad kopyaya geçmemelidir.
func (e *exploreEnv) asset(owner uuid.UUID, kind, ext string, size int) models.MediaAsset {
	e.t.Helper()
	data := []byte(strings.Repeat(uuid.NewString(), size/36+1))[:size]
	label := "gizli etiket"
	a := models.MediaAsset{Kind: kind, Mime: kind + "/" + ext, SizeBytes: size, SHA256: strings.ReplaceAll(uuid.NewString()+uuid.NewString(), "-", ""),
		OriginalName: "gizli-ad." + ext, Label: &label, OwnerID: &owner}
	require.NoError(e.t, e.x.media.save(e.ctx, &a, ext, data))
	return a
}

// rich bütün soru tipleri, slaytlar, medya ve hem özel hem sistem temaları olan paylaşılmış bir quizdir.
func (e *exploreEnv) rich() (id uuid.UUID, system, private models.Theme, media []models.MediaAsset) {
	e.t.Helper()
	db := testStore.DB()
	theme := func(owner *uuid.UUID) models.Theme {
		th := models.Theme{OwnerID: owner, Name: newThemeName(), Colors: models.JSON(`{}`), FontFamily: "system"}
		require.NoError(e.t, db.Create(&th).Error)
		return th
	}
	system, private = theme(nil), theme(&e.owner)
	cover, img, snd, optSnd, entry, slide := e.asset(e.owner, "image", "png", 100), e.asset(e.owner, "image", "jpg", 200), e.asset(e.owner, "audio", "mp3", 300),
		e.asset(e.owner, "audio", "ogg", 400), e.asset(e.owner, "image", "png", 500), e.asset(e.owner, "image", "png", 600)
	media = []models.MediaAsset{cover, img, snd, optSnd, entry, slide}
	n, video, value, mode := 3, "dQw4w9WgXcQ", 12.5, models.ModeHost
	q := models.Quiz{OwnerID: e.owner, Title: tx("Kaynak", "Source"), Description: tx("Açıklama", "Desc"), ContentLocales: models.StringArray{"tr", "en"}, DefaultLocale: "en",
		AnswerMode: models.ModeBoth, PlayersEnabled: false, OptionsWithTimer: true, GrandFinal: false, ThemeID: &system.ID, CoverAssetID: &cover.ID}
	require.NoError(e.t, db.Create(&q).Error)
	qs := []models.Question{
		{QuizID: q.ID, Position: 0, Type: "multiple_choice", Text: tx("Bir", "One"), Passage: tx("Pasaj", "P"), Explanation: tx("Neden", "Why"), TimeLimitSec: 33, Points: 77,
			AnswerMode: &mode, ImageAssetID: &img.ID, AudioAssetID: &snd.ID, AudioStartSec: &n, AudioManual: true, ImageLayout: "below", TextSize: "huge", Font: "lora", ThemeID: &system.ID},
		{QuizID: q.ID, Position: 1, Type: "numeric", Text: tx("İki", "Two"), CorrectValue: &value, TimeLimitSec: 20, Points: 5, VideoID: &video, VideoStartSec: &n, VideoAutoplay: true, ThemeID: &private.ID},
		{QuizID: q.ID, Position: 2, Type: "versus", Text: tx("Üç", "Three"), TimeLimitSec: 10, Points: 10, ShuffleEntries: true, LiveTally: true},
	}
	require.NoError(e.t, db.Create(&qs).Error)
	require.NoError(e.t, db.Create(&[]models.Option{{QuestionID: qs[0].ID, Position: 0, Text: tx("A", "A"), AudioAssetID: &optSnd.ID, AudioEndSec: &n},
		{QuestionID: qs[0].ID, Position: 1, Text: tx("B", "B"), IsCorrect: true}}).Error)
	require.NoError(e.t, db.Create(&[]models.QuestionEntry{{QuestionID: qs[2].ID, EntryContent: models.EntryContent{Position: 0, Text: tx("Çay", "Tea"), ImageAssetID: &entry.ID}},
		{QuestionID: qs[2].ID, EntryContent: models.EntryContent{Position: 1, Text: tx("Kahve", "Coffee")}}}).Error)
	require.NoError(e.t, db.Create(&[]models.QuizSlide{{QuizID: q.ID, SlideContent: models.SlideContent{Title: tx("Giriş", "Intro"), ThemeID: &system.ID}},
		{QuizID: q.ID, AfterQuestionID: &qs[0].ID, Position: 0, SlideContent: models.SlideContent{ImageAssetID: &slide.ID}},
		{QuizID: q.ID, AfterQuestionID: &qs[0].ID, Position: 1, SlideContent: models.SlideContent{VideoID: &video, VideoEndSec: &n, ThemeID: &private.ID}}}).Error)
	e.share(q.ID)
	return q.ID, system, private, media
}

// contentOf quiz'in içeriğini kimlik ve zamandan arındırır; medya SHA ile, slaytın yeri soru sırasıyla gösterilir.
func (e *exploreEnv) contentOf(id uuid.UUID) (models.Quiz, []models.Question, [][]models.Option, []models.QuizSlide, []string) {
	e.t.Helper()
	r := testStore.Repo(e.ctx)
	c, err := loadQuizContent(r, id)
	require.NoError(e.t, err)
	slides, err := r.ListQuizSlides(id)
	require.NoError(e.t, err)
	var shas []string
	sha := func(p **uuid.UUID) {
		if *p == nil {
			shas = append(shas, "")
			return
		}
		a, err := r.FindMedia(**p)
		require.NoError(e.t, err)
		shas, *p = append(shas, a.SHA256), nil
	}
	q := e.quizRow(id)
	sha(&q.CoverAssetID)
	opts := make([][]models.Option, len(c.questions))
	order := map[uuid.UUID]int16{}
	for i := range c.questions {
		x := &c.questions[i]
		order[x.ID] = x.Position
		opts[i] = c.options[x.ID]
		for j := range opts[i] {
			sha(&opts[i][j].AudioAssetID)
			opts[i][j].ID, opts[i][j].QuestionID, opts[i][j].CreatedAt, opts[i][j].UpdatedAt = uuid.Nil, uuid.Nil, time.Time{}, time.Time{}
		}
		for j := range x.Entries {
			sha(&x.Entries[j].ImageAssetID)
			x.Entries[j].ID, x.Entries[j].QuestionID = uuid.Nil, uuid.Nil
		}
		sha(&x.ImageAssetID)
		sha(&x.AudioAssetID)
		x.ID, x.QuizID, x.CreatedAt, x.UpdatedAt = uuid.Nil, uuid.Nil, time.Time{}, time.Time{}
	}
	for i := range slides {
		sha(&slides[i].ImageAssetID)
		if a := slides[i].AfterQuestionID; a != nil {
			slides[i].Position += 100 * (order[*a] + 1)
		}
		slides[i].ID, slides[i].QuizID, slides[i].AfterQuestionID, slides[i].CreatedAt, slides[i].UpdatedAt = uuid.Nil, uuid.Nil, nil, time.Time{}, time.Time{}
	}
	q.ID, q.OwnerID, q.CreatedAt, q.UpdatedAt = uuid.Nil, uuid.Nil, time.Time{}, time.Time{}
	q.Visibility, q.Category, q.Audience, q.SharedAt = "", nil, nil, nil
	return q, c.questions, opts, slides, shas
}

func (e *exploreEnv) copyAll(account, id uuid.UUID) *models.QuizCopy {
	e.t.Helper()
	out, replay, err := e.x.Copy(e.ctx, account, id, CopyInput{RequestID: uuid.New()})
	require.NoError(e.t, err)
	require.False(e.t, replay)
	return out
}

func (e *exploreEnv) mediaOf(account uuid.UUID) (n int) {
	e.t.Helper()
	return e.countRows(`SELECT count(*) FROM media_assets WHERE owner_id = ?`, account)
}

func TestCopyWholeQuiz(t *testing.T) {
	e := newExploreEnv(t)
	src, system, private, media := e.rich()
	b := e.account("Kopyalayan")
	// Aynı adlı özel temaya bağlanmamalıdır.
	require.NoError(t, testStore.DB().Create(&models.Theme{OwnerID: &b, Name: private.Name, Colors: models.JSON(`{}`), FontFamily: "system"}).Error)

	req := CopyInput{RequestID: uuid.New()}
	out, _, err := e.x.Copy(e.ctx, b, src, req)
	require.NoError(t, err)
	assert.Equal(t, []any{3, 0, true}, []any{out.QuestionCount, out.MissingMedia, out.ThemeReset})
	row := e.quizRow(out.ResultQuizID)
	assert.Equal(t, []any{b, "private"}, []any{row.OwnerID, row.Visibility})
	assert.Nil(t, row.Category)
	assert.Nil(t, row.SharedAt)

	wq, wqs, wo, ws, wm := e.contentOf(src)
	require.Equal(t, private.ID, *wqs[1].ThemeID)
	wqs[1].ThemeID = nil
	for i := range ws {
		if ws[i].ThemeID != nil && *ws[i].ThemeID == private.ID {
			ws[i].ThemeID = nil
		}
	}
	gq, gqs, gopts, gs, gm := e.contentOf(out.ResultQuizID)
	assert.Equal(t, wq, gq)
	assert.Equal(t, wqs, gqs)
	assert.Equal(t, wo, gopts)
	assert.ElementsMatch(t, ws, gs)
	assert.ElementsMatch(t, wm, gm)
	assert.Equal(t, system.ID, *gqs[0].ThemeID)

	// Dosyalar bayt bayt aynı, adları yeni; özgün ad ve etiket yok.
	st := e.x.media.storage
	for _, m := range media {
		c, err := testStore.Repo(e.ctx).FindMediaBySHA(b, m.Kind, m.SHA256)
		require.NoError(t, err)
		assert.NotEqual(t, m.StorageKey, c.StorageKey)
		assert.Equal(t, filepath.Ext(m.StorageKey), filepath.Ext(c.StorageKey))
		assert.Nil(t, c.Label)
		assert.Equal(t, "upload", c.OriginalName)
		read := func(key string) []byte {
			f, err := st.Open(key)
			require.NoError(t, err)
			defer f.Close()
			b, err := os.ReadFile(f.Name())
			require.NoError(t, err)
			return b
		}
		assert.Equal(t, read(m.StorageKey), read(c.StorageKey))
	}

	// İkinci kopya medyayı çoğaltmaz; aynı istek yeni kopya açmaz, quiz kaldırılmış olsa da ilk yanıtı verir.
	assert.Equal(t, 6, e.mediaOf(b))
	e.copyAll(b, src)
	assert.Equal(t, 6, e.mediaOf(b))
	require.NoError(t, e.x.Remove(e.ctx, e.mod, src, Removal{Reason: "spam"}))
	again, replay, err := e.x.Copy(e.ctx, b, src, req)
	require.NoError(t, err)
	assert.True(t, replay)
	assert.Equal(t, out.ResultQuizID, again.ResultQuizID)
	assert.Equal(t, []any{3, 0, true}, []any{again.QuestionCount, again.MissingMedia, again.ThemeReset})
	assert.Equal(t, 2, e.countRows(`SELECT count(*) FROM quizzes WHERE owner_id = ?`, b))
	_, _, err = e.x.Copy(e.ctx, b, src, CopyInput{RequestID: uuid.New()})
	assert.ErrorIs(t, err, ErrNotFound)

	// Kaynak tamamen silinince kopya medyasıyla kalır ve oynanır.
	require.NoError(t, e.x.Delete(e.ctx, e.mod, src, "Source", Removal{Reason: "spam"}))
	_, _, _, _, after := e.contentOf(out.ResultQuizID)
	assert.ElementsMatch(t, gm, after)
	_, err = e.studio.OpenGame(e.ctx, out.ResultQuizID, OpenGameInput{RequestID: uuid.New()}, Client{})
	assert.NoError(t, err)
}

func TestCopySelectedQuestions(t *testing.T) {
	e := newExploreEnv(t)
	src, _, _, _ := e.rich()
	b := e.account("Kopyalayan")
	var ids []uuid.UUID
	require.NoError(t, testStore.DB().Raw(`SELECT id FROM questions WHERE quiz_id = ? ORDER BY position`, src).Scan(&ids).Error)
	do := func(in CopyInput) (*models.QuizCopy, error) {
		in.RequestID = uuid.New()
		out, _, err := e.x.Copy(e.ctx, b, src, in)
		return out, err
	}
	for name, in := range map[string]CopyInput{"boş": {QuestionIDs: &[]uuid.UUID{}}, "yinelenen": {QuestionIDs: &[]uuid.UUID{ids[0], ids[0]}},
		"yabancı": {QuestionIDs: &[]uuid.UUID{ids[0], uuid.New()}}, "sorusuz hedef": {TargetQuizID: &src}} {
		_, err := do(in)
		assert.ErrorIs(t, err, ErrValidation, name)
	}
	_, _, err := e.x.Copy(e.ctx, b, src, CopyInput{})
	assert.ErrorIs(t, err, ErrValidation, "request_id yok")
	_, _, err = e.x.Copy(e.ctx, e.owner, src, CopyInput{RequestID: uuid.New()})
	assert.ErrorIs(t, err, ErrOwnQuiz)

	// Yeni quiz: sıra kaynaktakidir, slayt gelmez, yalnız gereken medya kopyalanır (kapak dahil).
	out, err := do(CopyInput{QuestionIDs: &[]uuid.UUID{ids[2], ids[0]}})
	require.NoError(t, err)
	q, qs, _, slides, _ := e.contentOf(out.ResultQuizID)
	assert.Equal(t, tx("Kaynak", "Source"), q.Title)
	assert.Empty(t, slides)
	assert.Equal(t, []string{"multiple_choice", "versus"}, []string{qs[0].Type, qs[1].Type})
	assert.False(t, out.ThemeReset, "özel temalı soru seçilmedi")
	assert.Equal(t, 5, e.mediaOf(b))

	// Ad: yalnız seçilen sorulardan yeni quizde; kaynağın varsayılan dilinde (en) ve quiz adı kuralıyla. Bildirim kaynağın adını taşır.
	pick := &[]uuid.UUID{ids[0]}
	for name, in := range map[string]CopyInput{"tam kopya": {Title: ptrTo("Ad")}, "hedefli": {Title: ptrTo("Ad"), QuestionIDs: pick, TargetQuizID: &src},
		"uzun": {Title: ptrTo(strings.Repeat("ş", ruleTitle.max+1)), QuestionIDs: pick}} {
		_, err := do(in)
		assert.ErrorIs(t, err, ErrValidation, name)
	}
	_, err = do(CopyInput{Title: ptrTo("  "), QuestionIDs: pick})
	assert.ErrorIs(t, err, ErrMissingDefaultLocale)
	out, err = do(CopyInput{Title: ptrTo(" Seçtiklerim "), QuestionIDs: pick})
	require.NoError(t, err)
	assert.Equal(t, models.LocalizedText{"en": "Seçtiklerim"}, e.quizRow(out.ResultQuizID).Title)
	assert.Zero(t, e.countRows(`SELECT count(*) FROM account_notifications WHERE user_id = ? AND data::text LIKE '%Seçtiklerim%'`, e.owner))

	// Hedef: kişinin kendi quizi, sona eklenir. Başkasının ve olmayanın yanıtı aynıdır.
	mine, err := e.studio.CreateQuiz(e.ctx, b, QuizInput{Title: tx("Benim", "Mine"), ContentLocales: []string{"tr", "en"}, DefaultLocale: "tr"})
	require.NoError(t, err)
	_, err = e.studio.CreateQuestion(e.ctx, mine.Row.ID, mcq("İlk", 0, 3))
	require.NoError(t, err)
	out, err = do(CopyInput{QuestionIDs: &[]uuid.UUID{ids[1]}, TargetQuizID: &mine.Row.ID})
	require.NoError(t, err)
	assert.Equal(t, mine.Row.ID, out.ResultQuizID)
	assert.True(t, out.ThemeReset)
	q, qs, _, _, _ = e.contentOf(mine.Row.ID)
	assert.Equal(t, "Benim", q.Title["tr"])
	assert.Equal(t, []string{"multiple_choice", "numeric"}, []string{qs[0].Type, qs[1].Type})
	assert.EqualValues(t, 1, qs[1].Position)
	other := e.newQuiz()
	for _, target := range []uuid.UUID{other, uuid.New()} {
		_, err = do(CopyInput{QuestionIDs: &[]uuid.UUID{ids[1]}, TargetQuizID: &target})
		assert.ErrorIs(t, err, ErrNotFound)
	}
	require.NoError(t, testStore.DB().Exec(`INSERT INTO questions (quiz_id, position, type, text) SELECT ?, g, 'multiple_choice', '{"tr":"x"}' FROM generate_series(2, 198) g`, mine.Row.ID).Error)
	_, err = do(CopyInput{QuestionIDs: &[]uuid.UUID{ids[0], ids[1]}, TargetQuizID: &mine.Row.ID})
	assert.ErrorIs(t, err, ErrQuestionLimit)
	assert.Equal(t, 199, e.countRows(`SELECT count(*) FROM questions WHERE quiz_id = ?`, mine.Row.ID))
	_, err = do(CopyInput{QuestionIDs: &[]uuid.UUID{ids[1]}, TargetQuizID: &mine.Row.ID})
	assert.NoError(t, err, "200. soru sığar")
}

// Kota dolunca ne quiz ne yeni medya kalır; eksik dosya kopyayı durdurmaz.
func TestCopyQuotaAndMissingMedia(t *testing.T) {
	e := newExploreEnv(t)
	src, _, _, media := e.rich()
	b := e.account("Kopyalayan")
	files := func() (n int) {
		require.NoError(t, filepath.WalkDir(e.x.media.storage.Root(), func(_ string, d os.DirEntry, err error) error {
			if err == nil && !d.IsDir() {
				n++
			}
			return err
		}))
		return n
	}
	before := files()
	require.NoError(t, e.accounts.SetOverride(e.ctx, testOwner, b, OverrideInput{Capability: models.CapMediaQuotaMB, Value: ptrTo(1)}))
	e.asset(b, "image", "png", 1<<20-1000) // altı dosyanın yalnız birkaçı sığar
	_, _, err := e.x.Copy(e.ctx, b, src, CopyInput{RequestID: uuid.New()})
	require.ErrorIs(t, err, ErrStorageQuota)
	assert.Equal(t, 1, e.mediaOf(b))
	assert.Equal(t, before+1, files())
	assert.Zero(t, e.countRows(`SELECT count(*) FROM quizzes WHERE owner_id = ?`, b))
	assert.Zero(t, e.countRows(`SELECT count(*) FROM quiz_copies WHERE source_quiz_id = ?`, src))
	assert.Zero(t, e.countRows(`SELECT count(*) FROM account_notifications WHERE user_id = ? AND kind = 'quiz_copied'`, e.owner))

	c := e.account("Üçüncü")
	require.NoError(t, e.x.media.storage.Remove(media[1].StorageKey))
	require.NoError(t, e.x.media.storage.Remove(media[5].StorageKey)) // yalnız görselden oluşan slayt
	out := e.copyAll(c, src)
	assert.Equal(t, 2, out.MissingMedia)
	_, qs, _, slides, _ := e.contentOf(out.ResultQuizID)
	assert.Len(t, qs, 3)
	assert.Len(t, slides, 2)
}

func TestCopyNotification(t *testing.T) {
	e := newExploreEnv(t)
	id := e.shared()
	type row struct {
		ID    int64
		Count int
		Title string
		Read  bool
	}
	list := func() (out []row) {
		require.NoError(t, testStore.DB().Raw(`SELECT id, (data->>'count')::int AS count, data->'quiz_title'->>'tr' AS title, read_at IS NOT NULL AS read
FROM account_notifications WHERE user_id = ? AND kind = 'quiz_copied' ORDER BY id`, e.owner).Scan(&out).Error)
		return out
	}
	a, b, c := e.account("A"), e.account("B"), e.account("C")
	var fns []func() error
	for _, u := range []uuid.UUID{a, b, c} {
		fns = append(fns, func() error {
			_, _, err := e.x.Copy(e.ctx, u, id, CopyInput{RequestID: uuid.New()})
			return err
		})
	}
	for _, err := range concurrently(fns...) {
		require.NoError(t, err)
	}
	first := list()
	require.Len(t, first, 1)
	assert.Equal(t, 3, first[0].Count)
	e.copyAll(a, id)
	assert.Equal(t, first, list(), "aynı hesabın ikinci kopyası saymaz")
	n, err := testStore.Repo(e.ctx).FindVisibleQuiz(id, e.x.now())
	require.NoError(t, err)
	assert.Equal(t, 3, n.CopyCount)

	// Yeni kopya satıra yeni kimlik verir: eski kimlikle gelen "okundu" onu yutmaz. Başlık tazelenir.
	require.NoError(t, testStore.DB().Exec(`UPDATE quizzes SET title = '{"tr":"Yeni ad","en":"New"}' WHERE id = ?`, id).Error)
	e.copyAll(e.account("D"), id)
	second := list()
	require.Len(t, second, 1)
	assert.Greater(t, second[0].ID, first[0].ID)
	require.NoError(t, e.accounts.ReadNotifications(e.ctx, e.owner, first[0].ID))
	assert.Equal(t, []row{{second[0].ID, 4, "Yeni ad", false}}, list())
	require.NoError(t, e.accounts.ReadNotifications(e.ctx, e.owner, second[0].ID))
	e.copyAll(e.account("E"), id)
	last := list()
	require.Len(t, last, 2)
	assert.Equal(t, []any{1, false}, []any{last[1].Count, last[1].Read}, "okunduktan sonra 1'den başlar")
}

// Karşılıklı kopyalar kilitlenmez; aynı istek yarışsa da tek kopya açılır; silinen kaynak iz bırakmaz.
func TestCopyRaces(t *testing.T) {
	e := newExploreEnv(t)
	b := e.account("B")
	mine := e.shared()
	res, err := e.studio.CreateQuiz(e.ctx, b, QuizInput{Title: tx("B", "B"), ContentLocales: []string{"tr", "en"}, DefaultLocale: "tr"})
	require.NoError(t, err)
	theirs := res.Row.ID
	_, err = e.studio.CreateQuestion(e.ctx, theirs, mcq("S", 0, 3))
	require.NoError(t, err)
	e.share(theirs)
	question := func(quiz uuid.UUID) *[]uuid.UUID {
		var ids []uuid.UUID
		require.NoError(t, testStore.DB().Raw(`SELECT id FROM questions WHERE quiz_id = ? ORDER BY position LIMIT 1`, quiz).Scan(&ids).Error)
		return &ids
	}
	qa, qb := question(mine), question(theirs)
	var fns []func() error
	for range 6 {
		fns = append(fns, func() error {
			_, _, err := e.x.Copy(e.ctx, b, mine, CopyInput{RequestID: uuid.New(), QuestionIDs: qa, TargetQuizID: &theirs})
			return err
		}, func() error {
			_, _, err := e.x.Copy(e.ctx, e.owner, theirs, CopyInput{RequestID: uuid.New(), QuestionIDs: qb, TargetQuizID: &mine})
			return err
		})
	}
	for _, err := range concurrently(fns...) {
		require.NoError(t, err)
	}
	assert.Equal(t, 7, e.countRows(`SELECT count(*) FROM questions WHERE quiz_id = ?`, mine))
	assert.Equal(t, 7, e.countRows(`SELECT count(DISTINCT position) FROM questions WHERE quiz_id = ?`, theirs))

	src, _, _, _ := e.rich()
	c := e.account("C")
	in := CopyInput{RequestID: uuid.New()}
	same := func() error { _, _, err := e.x.Copy(e.ctx, c, src, in); return err }
	for _, err := range concurrently(same, same, same) {
		require.NoError(t, err)
	}
	assert.Equal(t, 1, e.countRows(`SELECT count(*) FROM quizzes WHERE owner_id = ?`, c))

	for range 4 {
		src, _, _, _ := e.rich()
		d := e.account("D")
		errs := concurrently(func() error { _, _, err := e.x.Copy(e.ctx, d, src, CopyInput{RequestID: uuid.New()}); return err },
			func() error { return e.x.Delete(e.ctx, e.mod, src, "Source", Removal{Reason: "spam"}) })
		require.NoError(t, errs[1])
		quizzes := e.countRows(`SELECT count(*) FROM quizzes WHERE owner_id = ?`, d)
		if errs[0] != nil {
			require.ErrorIs(t, errs[0], ErrNotFound)
			assert.Zero(t, quizzes)
			assert.Zero(t, e.mediaOf(d), "iz kalmaz")
		} else {
			assert.Equal(t, 1, quizzes)
		}
	}
}

// Önizlemedeki bayt, kopyanın hesaba gerçekten eklediğidir: seçilen sorularda ve tam kopyada.
func TestPreviewMediaBytesMatchCopy(t *testing.T) {
	e := newExploreEnv(t)
	src, system, _, media := e.rich()
	b, c := e.account("Tam"), e.account("Seçen")
	var ids []uuid.UUID
	require.NoError(t, testStore.DB().Raw(`SELECT id FROM questions WHERE quiz_id = ? ORDER BY position`, src).Scan(&ids).Error)
	// Aynı içerik iki soruda ve farklı kayıtla geçse de bir kez sayılır; diskte olmayan sayılmaz.
	img := media[1]
	twin := models.MediaAsset{Kind: img.Kind, Mime: img.Mime, SizeBytes: img.SizeBytes, SHA256: img.SHA256, OriginalName: "x", OwnerID: &e.owner}
	require.NoError(t, e.x.media.save(e.ctx, &twin, "jpg", []byte(strings.Repeat("x", img.SizeBytes))))
	require.NoError(t, testStore.DB().Exec(`UPDATE question_entries SET image_asset_id = ? WHERE question_id = ? AND image_asset_id IS NULL`, twin.ID, ids[2]).Error)
	require.NoError(t, e.x.media.storage.Remove(media[5].StorageKey))
	preview := func(account uuid.UUID) *ExplorePreview {
		row, err := e.x.Visible(e.ctx, src)
		require.NoError(t, err)
		p, err := e.x.Preview(e.ctx, account, *row)
		require.NoError(t, err)
		return p
	}
	cost := func(p *ExplorePreview, counts func(AddedMedia) bool) (n int) {
		for _, m := range p.AddedMedia {
			if counts(m) {
				n += m.Bytes
			}
		}
		return n
	}
	all := func(AddedMedia) bool { return true }
	stored := func(account uuid.UUID) int {
		return e.countRows(`SELECT COALESCE(sum(size_bytes), 0) FROM media_assets WHERE owner_id = ?`, account)
	}

	p := preview(b)
	assert.True(t, p.HasCustomTheme)
	assert.Equal(t, 1500, cost(p, all))
	e.copyAll(b, src)
	assert.Equal(t, 1500, stored(b))
	assert.Empty(t, preview(b).AddedMedia, "hesapta hepsi var")

	picked := []uuid.UUID{ids[1], ids[2]}
	want := cost(preview(c), func(m AddedMedia) bool {
		return m.Cover || slices.ContainsFunc(m.QuestionIDs, func(id uuid.UUID) bool { return slices.Contains(picked, id) })
	})
	assert.Equal(t, 100+200+500, want)
	_, _, err := e.x.Copy(e.ctx, c, src, CopyInput{RequestID: uuid.New(), QuestionIDs: &picked})
	require.NoError(t, err)
	assert.Equal(t, want, stored(c))
	assert.Equal(t, 1500-want, cost(preview(c), all))

	for _, table := range []string{"questions", "quiz_slides"} {
		require.NoError(t, testStore.DB().Exec(`UPDATE `+table+` SET theme_id = ? WHERE quiz_id = ?`, system.ID, src).Error)
	}
	assert.False(t, preview(c).HasCustomTheme)
}
