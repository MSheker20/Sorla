package services

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"slices"
	"strings"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/MSheker20/Sorla/backend/pkg/mediaproc"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func zipOf(t *testing.T, files map[string][]byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for name, data := range files {
		w, err := zw.Create(name)
		require.NoError(t, err)
		_, err = w.Write(data)
		require.NoError(t, err)
	}
	require.NoError(t, zw.Close())
	return buf.Bytes()
}

func unzip(t *testing.T, data []byte) map[string][]byte {
	t.Helper()
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	require.NoError(t, err)
	out := map[string][]byte{}
	for _, f := range zr.File {
		rc, err := f.Open()
		require.NoError(t, err)
		out[f.Name], err = io.ReadAll(rc)
		require.NoError(t, err)
		require.NoError(t, rc.Close())
	}
	return out
}

// TestBackupRoundTrip: yedek başka hesapta bütün soru tipleri, slaytlar ve medyayla geri açılır.
func TestBackupRoundTrip(t *testing.T) {
	se := newStudioEnv(t, 0, 0)
	ctx := se.ctx
	st, err := mediaproc.NewStorage(t.TempDir())
	require.NoError(t, err)
	media := NewMedia(MediaOptions{Store: testStore, Storage: st, Clock: se.clock})
	img, err := media.Upload(ctx, UploadInput{Data: pngBytes(t, 64, 64), OriginalName: "gizli-ad.png", Label: "Harita", OwnerID: testOwner})
	require.NoError(t, err)
	lone, err := media.Upload(ctx, UploadInput{Data: pngBytes(t, 80, 80), OriginalName: "x.png", OwnerID: testOwner})
	require.NoError(t, err)

	entryImg, err := media.Upload(ctx, UploadInput{Data: pngBytes(t, 90, 90), OriginalName: "y.png", Label: "Giriş", OwnerID: testOwner})
	require.NoError(t, err)

	opts := []OptionInput{{Text: models.LocalizedText{"tr": "**A**"}, IsCorrect: true}, {Text: models.LocalizedText{"tr": "B"}}}
	start, value := 5, 42.5
	q1, err := se.studio.CreateQuestion(ctx, se.quiz, QuestionInput{Text: models.LocalizedText{"tr": "Görselli"}, ImageAssetID: &img.Asset.ID,
		ImageLayout: "media", TextSize: "huge", Font: "lora", Options: opts})
	require.NoError(t, err)
	sys := models.Theme{Name: newThemeName(), Colors: models.JSON(`{}`), FontFamily: "system"} // sistem teması: her hesapta adıyla bulunur
	require.NoError(t, testStore.DB().Create(&sys).Error)
	require.NoError(t, se.setThemes([]uuid.UUID{q1.Question.ID}, &sys.ID))
	_, err = se.studio.CreateQuestion(ctx, se.quiz, QuestionInput{Type: "numeric", Text: models.LocalizedText{"tr": "Kaç?"}, CorrectValue: &value, AudioManual: true})
	require.NoError(t, err)
	_, err = se.studio.CreateQuestion(ctx, se.quiz, QuestionInput{Text: models.LocalizedText{"tr": "Videolu"}, VideoURL: "dQw4w9WgXcQ",
		VideoStartSec: &start, VideoAutoplay: true, Options: opts})
	require.NoError(t, err)
	_, err = se.studio.CreateQuestion(ctx, se.quiz, QuestionInput{Type: "versus", Text: models.LocalizedText{"tr": "Hangisi"}, ShuffleEntries: true, LiveTally: true,
		Entries: []EntryInput{{Text: models.LocalizedText{"tr": "Çay"}, ImageAssetID: &entryImg.Asset.ID}, {Text: models.LocalizedText{"tr": "Kahve"}}}})
	require.NoError(t, err)
	for _, in := range []SlideInput{{Title: models.LocalizedText{"tr": "Giriş"}, ThemeID: &sys.ID}, {AfterQuestionID: &q1.Question.ID, Title: models.LocalizedText{"tr": "Bir"}},
		{AfterQuestionID: &q1.Question.ID, Title: models.LocalizedText{"tr": "İki"}}, {AfterQuestionID: &q1.Question.ID, ImageAssetID: &lone.Asset.ID}} {
		_, err := se.studio.CreateSlide(ctx, se.quiz, in)
		require.NoError(t, err)
	}

	// Sorular yazıldıktan sonra quiz'in dilleri değişti: EN'deki metinler kapalı, TR başlık ana dilde eksik kalır.
	require.NoError(t, testStore.DB().Model(&models.Question{}).Where("id = ?", q1.Question.ID).
		Update("text", models.LocalizedText{"tr": "Görselli", "en": "With image"}).Error)
	require.NoError(t, testStore.DB().Model(&models.Quiz{}).Where("id = ?", se.quiz).
		Updates(map[string]any{"content_locales": models.StringArray{"en"}, "default_locale": "en", "title": models.LocalizedText{"tr": "Yalnız TR"}, "options_with_timer": true}).Error)

	write := func(quiz uuid.UUID) []byte {
		b, err := se.studio.PrepareBackup(ctx, quiz)
		require.NoError(t, err)
		var buf bytes.Buffer
		require.NoError(t, b.Write(ctx, st, &buf))
		return buf.Bytes()
	}
	raw := write(se.quiz)
	files := unzip(t, raw)
	require.Len(t, files, 4)
	require.NotContains(t, string(files["quiz.json"]), "gizli-ad", "özgün dosya adı yedeğe girmez")

	other := models.User{Email: "backup-" + randHex(6) + "@x.test", Name: "b", PasswordHash: "x", TokenVersion: 1}
	require.NoError(t, testStore.DB().Create(&other).Error)
	restore := func(owner uuid.UUID, data []byte) (*RestoreResult, error) {
		return se.studio.RestoreBackup(ctx, media, owner, bytes.NewReader(data), int64(len(data)))
	}
	countMedia := func(owner uuid.UUID) (n int64) {
		require.NoError(t, testStore.DB().Model(&models.MediaAsset{}).Where("owner_id = ?", owner).Count(&n).Error)
		return n
	}
	res, err := restore(other.ID, raw)
	require.NoError(t, err)
	require.Equal(t, other.ID, res.Quiz.Row.OwnerID)
	require.Zero(t, res.MissingMedia)
	require.EqualValues(t, 3, countMedia(other.ID))
	require.True(t, res.Quiz.Row.OptionsWithTimer)

	// Yeni yedek eskisiyle aynı içeriği taşır (medya yolları ve tarih dışında).
	norm := func(data []byte) backupManifest {
		var m backupManifest
		require.NoError(t, json.Unmarshal(unzip(t, data)["quiz.json"], &m))
		m.ExportedAt = m.ExportedAt.Truncate(0)
		for i := range m.Questions {
			if m.Questions[i].Image != "" {
				m.Questions[i].Image = m.Labels[m.Questions[i].Image]
			}
			for j, e := range m.Questions[i].Entries {
				m.Questions[i].Entries[j].Image = m.Labels[e.Image]
			}
		}
		for i := range m.Slides {
			if m.Slides[i].Image != "" {
				m.Slides[i].Image = "x"
			}
		}
		m.Labels, m.Quiz.Theme = nil, ""
		return m
	}
	require.Equal(t, norm(raw), norm(write(res.Quiz.Row.ID)))
	require.Equal(t, sys.Name, norm(raw).Questions[0].Theme)
	require.Equal(t, []backupEntry{{Text: models.LocalizedText{"tr": "Çay"}, Image: "Giriş"}, {Text: models.LocalizedText{"tr": "Kahve"}}}, norm(raw).Questions[3].Entries)

	// Aynı hesaba ikinci yükleme medyayı çoğaltmaz.
	_, err = restore(other.ID, write(res.Quiz.Row.ID))
	require.NoError(t, err)
	require.EqualValues(t, 3, countMedia(other.ID))

	// Dosyası olmayan medya bildirilir; yalnız o görselden oluşan slayt atlanır.
	bare, err := restore(other.ID, zipOf(t, map[string][]byte{"quiz.json": files["quiz.json"]}))
	require.NoError(t, err)
	require.Equal(t, 3, bare.MissingMedia)
	slides, err := se.studio.ListSlides(ctx, bare.Quiz.Row.ID)
	require.NoError(t, err)
	require.Len(t, slides, 3)
	require.True(t, slices.ContainsFunc(slides, func(s models.QuizSlide) bool { return s.ThemeID != nil && *s.ThemeID == sys.ID }), "slayt teması adıyla döner")
}

// TestRestoreRejectsBadBackups: bozuk ya da kötü niyetli zip hiçbir kayıt ve dosya bırakmaz.
func TestRestoreRejectsBadBackups(t *testing.T) {
	se := newStudioEnv(t, 0, 0)
	st, err := mediaproc.NewStorage(t.TempDir())
	require.NoError(t, err)
	media := NewMedia(MediaOptions{Store: testStore, Storage: st, Clock: se.clock})
	owner := models.User{Email: "bad-" + randHex(6) + "@x.test", Name: "b", PasswordHash: "x", TokenVersion: 1}
	require.NoError(t, testStore.DB().Create(&owner).Error)
	const key = "media/00000000000000000000000000000001.png"
	const key2 = "media/00000000000000000000000000000002.png"
	manifest := func(mod func(m *backupManifest)) []byte {
		m := backupManifest{Format: backupFormat, Version: backupVersion, Quiz: backupQuiz{Title: models.LocalizedText{"tr": "Q"},
			ContentLocales: []string{"tr"}, DefaultLocale: "tr", AnswerMode: "players", Cover: key}}
		mod(&m)
		b, err := json.Marshal(m)
		require.NoError(t, err)
		return b
	}
	same := func(*backupManifest) {}
	manyFiles := map[string][]byte{"quiz.json": manifest(same)}
	for i := range backupMaxDirectory / 1000 {
		manyFiles[fmt.Sprintf("%01000d", i)] = nil
	}
	cases := []struct {
		name string
		data []byte
		want error
	}{
		{"zip değil", []byte("düz metin"), ErrBackupInvalid},
		{"quiz.json yok", zipOf(t, map[string][]byte{"a.txt": {1}}), ErrBackupInvalid},
		{"başka json", zipOf(t, map[string][]byte{"quiz.json": []byte(`{}`)}), ErrBackupInvalid},
		{"yeni sürüm", zipOf(t, map[string][]byte{"quiz.json": manifest(func(m *backupManifest) { m.Version = 99 })}), ErrBackupVersion},
		{"yol gezinmesi", zipOf(t, map[string][]byte{"quiz.json": manifest(func(m *backupManifest) { m.Quiz.Cover = "media/../../etc/passwd" })}), ErrBackupInvalid},
		{"geçersiz soru", zipOf(t, map[string][]byte{"quiz.json": manifest(func(m *backupManifest) { m.Questions = []backupQuestion{{Type: "x"}} })}), ErrBackupInvalid},
		{"slayt yeri yok", zipOf(t, map[string][]byte{"quiz.json": manifest(func(m *backupManifest) {
			m.Slides = []backupSlide{{AfterQuestion: 4, Title: models.LocalizedText{"tr": "S"}}}
		})}), ErrBackupInvalid},
		{"görsel değil", zipOf(t, map[string][]byte{"quiz.json": manifest(same), key: []byte("<script>")}), ErrUnsupportedMediaType},
		{"şişen dosya", zipOf(t, map[string][]byte{"quiz.json": manifest(same), key: make([]byte, mediaproc.MaxUploadBytes+1)}), ErrBackupTooLarge},
		{"çok parçalı json", zipOf(t, map[string][]byte{"quiz.json": []byte(`{"questions":[` + strings.Repeat("{},", backupMaxTokens/2) + `{}]}`)}), ErrBackupInvalid},
		{"şişkin zip dizini", zipOf(t, manyFiles), ErrBackupInvalid},
		{"ikinci görsel bozuk", zipOf(t, map[string][]byte{"quiz.json": manifest(func(m *backupManifest) {
			m.Slides = []backupSlide{{Image: key2}}
		}), key: pngBytes(t, 64, 64), key2: []byte("x")}), ErrUnsupportedMediaType},
	}
	// Birinci görsel kotaya sığar, ikincisi sığmaz: birincisi de geri alınır.
	small := NewMedia(MediaOptions{Store: testStore, Storage: st, Clock: se.clock, QuotaBytes: int64(len(pngBytes(t, 64, 64))) * 3 / 2})
	full := zipOf(t, map[string][]byte{"quiz.json": manifest(func(m *backupManifest) {
		m.Slides = []backupSlide{{Image: key2}}
	}), key: pngBytes(t, 64, 64), key2: pngBytes(t, 65, 65)})
	_, err = se.studio.RestoreBackup(context.Background(), small, owner.ID, bytes.NewReader(full), int64(len(full)))
	require.ErrorIs(t, err, ErrStorageQuota)
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := se.studio.RestoreBackup(context.Background(), media, owner.ID, bytes.NewReader(tc.data), int64(len(tc.data)))
			require.ErrorIs(t, err, tc.want)
			var quizzes, assets int64
			require.NoError(t, testStore.DB().Model(&models.Quiz{}).Where("owner_id = ?", owner.ID).Count(&quizzes).Error)
			require.NoError(t, testStore.DB().Model(&models.MediaAsset{}).Where("owner_id = ?", owner.ID).Count(&assets).Error)
			require.Zero(t, quizzes)
			require.Zero(t, assets)
		})
	}
}

// TestBackupTokenLimitFitsLargestQuiz: en dolu quiz'in yedeği sınıra takılmaz.
func TestBackupTokenLimitFitsLargestQuiz(t *testing.T) {
	text := models.LocalizedText{"tr": "a", "en": "b"}
	n, mode, value := 1, "both", 1.0
	video := &backupVideo{ID: "x", StartSec: &n, EndSec: &n, Autoplay: true}
	m := backupManifest{Labels: map[string]string{}}
	for i := range maxQuestionsPerQuiz {
		q := backupQuestion{Text: text, Passage: text, Explanation: text, AnswerMode: &mode, CorrectValue: &value, Image: "i", Audio: "a",
			Theme: "t", Video: video, ShuffleEntries: true, LiveTally: true}
		for j := range importMaxOptions {
			q.Options = append(q.Options, backupOption{Text: text, Audio: "a", AudioStartSec: &n, AudioEndSec: &n})
			m.Labels[fmt.Sprintf("o%d-%d", i, j)] = "x"
		}
		for j := range questiontypes.MaxEntries {
			q.Entries = append(q.Entries, backupEntry{Text: text, Image: "i"})
			m.Labels[fmt.Sprintf("e%d-%d", i, j)] = "x"
		}
		m.Questions = append(m.Questions, q)
	}
	for range maxSlidesPerQuiz {
		m.Slides = append(m.Slides, backupSlide{Title: text, Image: "i", Video: video})
	}
	data, err := json.Marshal(m)
	require.NoError(t, err)
	require.True(t, withinTokenLimit(data))
}
