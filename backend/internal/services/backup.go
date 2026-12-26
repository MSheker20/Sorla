package services

import (
	"archive/zip"
	"bytes"
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/pkg/mediaproc"
	"github.com/google/uuid"
)

// Bu dosya quiz yedeğidir (PC §8.12): quiz.json + media/ içeren zip. Yedek başka hesaba ya da
// kuruluma yüklenebilir. Oyunlar, sonuçlar, giriş kodları ve özgün dosya adları yedekte yoktur;
// tema yalnız adıyla anılır.

const (
	backupFormat  = "sorla-quiz"
	backupVersion = 3
	// BackupMaxBytes yedeğin (ve içindeki medyanın) üst sınırıdır; indirilen her yedek geri yüklenebilir.
	BackupMaxBytes    = 100 << 20
	backupManifestMax = 8 << 20
	// backupMaxFiles en çok 200 soru × 16 giriş görseli (şıklı soruda en çok 8 medya) + 100 slayt + kapak + quiz.json.
	backupMaxFiles = 5000
	// backupMaxDirectory zip dizininden okunacak bayt sınırıdır (5000 girdi ≈ 0,5 MiB): girdi sayısı ancak
	// bütün dizin belleğe alındıktan sonra bilinir.
	backupMaxDirectory = 2 << 20
	// backupMaxTokens quiz.json'daki JSON parça sayısı sınırıdır; sınırdaki bir quiz 90 binin altında kalır.
	// `{}` dizisi gibi küçük metin, Go yapılarına çevrilince yüz kat büyür.
	backupMaxTokens = 150_000
)

var backupMediaPath = regexp.MustCompile(`^media/[0-9a-f]{32}\.[a-z0-9]{2,5}$`)

type backupOption struct {
	Text          models.LocalizedText `json:"text"`
	IsCorrect     bool                 `json:"is_correct"`
	Audio         string               `json:"audio,omitempty"`
	AudioStartSec *int                 `json:"audio_start_sec,omitempty"`
	AudioEndSec   *int                 `json:"audio_end_sec,omitempty"`
}

type backupEntry struct {
	Text  models.LocalizedText `json:"text"`
	Image string               `json:"image,omitempty"`
}

type backupVideo struct {
	ID       string `json:"id"`
	StartSec *int   `json:"start_sec,omitempty"`
	EndSec   *int   `json:"end_sec,omitempty"`
	Autoplay bool   `json:"autoplay,omitempty"`
}

type backupQuestion struct {
	Type          string               `json:"type"`
	Text          models.LocalizedText `json:"text"`
	Passage       models.LocalizedText `json:"passage,omitempty"`
	Explanation   models.LocalizedText `json:"explanation,omitempty"`
	TimeLimitSec  int                  `json:"time_limit_sec"`
	Points        int                  `json:"points"`
	AnswerMode    *string              `json:"answer_mode,omitempty"`
	CorrectValue  *float64             `json:"correct_value,omitempty"`
	Image         string               `json:"image,omitempty"`
	Audio         string               `json:"audio,omitempty"`
	AudioStartSec *int                 `json:"audio_start_sec,omitempty"`
	AudioEndSec   *int                 `json:"audio_end_sec,omitempty"`
	AudioManual   bool                 `json:"audio_manual,omitempty"`
	ImageLayout   string               `json:"image_layout"`
	TextSize      string               `json:"text_size"`
	Font          string               `json:"font"`
	Theme         string               `json:"theme,omitempty"` // sorunun kendi teması (adıyla)
	Video         *backupVideo         `json:"video,omitempty"`
	Options       []backupOption       `json:"options"`
	// versus; alanlar isteğe bağlı olduğundan eski yedekler aynı sürümle açılır.
	Entries        []backupEntry `json:"entries,omitempty"`
	ShuffleEntries bool          `json:"shuffle_entries,omitempty"`
	LiveTally      bool          `json:"live_tally,omitempty"`
}

// backupSlide: AfterQuestion 0 ilk sorudan önce, n n'inci sorudan sonradır; grup içi sıra dosya sırasıdır.
type backupSlide struct {
	AfterQuestion int                  `json:"after_question"`
	Title         models.LocalizedText `json:"title,omitempty"`
	Image         string               `json:"image,omitempty"`
	Theme         string               `json:"theme,omitempty"` // slaydın kendi teması (adıyla)
	Video         *backupVideo         `json:"video,omitempty"`
}

type backupQuiz struct {
	Title            models.LocalizedText `json:"title"`
	Description      models.LocalizedText `json:"description,omitempty"`
	ContentLocales   []string             `json:"content_locales"`
	DefaultLocale    string               `json:"default_locale"`
	AnswerMode       string               `json:"answer_mode"`
	PlayersEnabled   bool                 `json:"players_enabled"`
	OptionsWithTimer bool                 `json:"options_with_timer,omitempty"`
	GrandFinal       *bool                `json:"grand_final,omitempty"` // eski yedekte yok: açık
	Theme            string               `json:"theme,omitempty"`
	Cover            string               `json:"cover,omitempty"`
}

type backupManifest struct {
	Format     string            `json:"format"`
	Version    int               `json:"version"`
	ExportedAt time.Time         `json:"exported_at"`
	Quiz       backupQuiz        `json:"quiz"`
	Questions  []backupQuestion  `json:"questions"`
	Slides     []backupSlide     `json:"slides"`
	Labels     map[string]string `json:"media_labels,omitempty"` // dosya yolu → kütüphane etiketi
}

// mediaRefs yedekteki medya yolları ve türleridir (yinelenenler tek).
func (m *backupManifest) mediaRefs() map[string]string {
	out := map[string]string{}
	add := func(path, kind string) {
		if path != "" {
			out[path] = kind
		}
	}
	add(m.Quiz.Cover, "image")
	for _, q := range m.Questions {
		add(q.Image, "image")
		add(q.Audio, "audio")
		for _, o := range q.Options {
			add(o.Audio, "audio")
		}
		for _, e := range q.Entries {
			add(e.Image, "image")
		}
	}
	for _, sl := range m.Slides {
		add(sl.Image, "image")
	}
	return out
}

// ---- indirme

// Backup yazılmaya hazır yedektir.
type Backup struct {
	manifest backupManifest
	keys     []string
}

// PrepareBackup yedeğin içeriğini toplar ve boyutunu denetler; yazım Backup.Write iledir.
func (s *Studio) PrepareBackup(ctx context.Context, quizID uuid.UUID) (*Backup, error) {
	r := s.store.Repo(ctx)
	q, err := r.FindQuiz(quizID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	c, err := loadQuizContent(r, quizID)
	if err != nil {
		return nil, err
	}
	slides, err := r.ListQuizSlides(quizID)
	if err != nil {
		return nil, err
	}
	var ids []uuid.UUID
	add := func(id *uuid.UUID) {
		if id != nil {
			ids = append(ids, *id)
		}
	}
	add(q.CoverAssetID)
	for _, qq := range c.questions {
		add(qq.AudioAssetID)
		add(qq.ImageAssetID)
		for _, o := range c.options[qq.ID] {
			add(o.AudioAssetID)
		}
		for _, e := range qq.Entries {
			add(e.ImageAssetID)
		}
	}
	for _, sl := range slides {
		add(sl.ImageAssetID)
	}
	assets, err := r.ListMediaAssets(ids)
	if err != nil {
		return nil, err
	}
	b := &Backup{}
	m := &b.manifest
	m.Labels = map[string]string{}
	paths := make(map[uuid.UUID]string, len(assets))
	total := 0
	for _, a := range assets {
		paths[a.ID] = "media/" + a.StorageKey
		b.keys = append(b.keys, a.StorageKey)
		total += a.SizeBytes
		if a.Label != nil {
			m.Labels[paths[a.ID]] = *a.Label
		}
	}
	if total > BackupMaxBytes-backupManifestMax {
		return nil, ErrBackupTooLarge
	}
	path := func(id *uuid.UUID) string {
		if id == nil {
			return ""
		}
		return paths[*id]
	}
	video := func(id *string, start, end *int, auto bool) *backupVideo {
		if id == nil {
			return nil
		}
		return &backupVideo{ID: *id, StartSec: start, EndSec: end, Autoplay: auto}
	}

	m.Format, m.Version, m.ExportedAt = backupFormat, backupVersion, s.clock.Now().UTC()
	m.Quiz = backupQuiz{Title: q.Title, Description: q.Description, ContentLocales: []string(q.ContentLocales), DefaultLocale: q.DefaultLocale,
		AnswerMode: q.AnswerMode, PlayersEnabled: q.PlayersEnabled, OptionsWithTimer: q.OptionsWithTimer, GrandFinal: &q.GrandFinal, Cover: path(q.CoverAssetID)}
	if q.ThemeID != nil {
		if m.Quiz.Theme, err = r.ThemeName(*q.ThemeID); err != nil {
			return nil, err
		}
	}
	order := map[uuid.UUID]int{}
	m.Questions = make([]backupQuestion, 0, len(c.questions))
	for i, qq := range c.questions {
		order[qq.ID] = i + 1
		bq := backupQuestion{Type: qq.Type, Text: qq.Text, Passage: qq.Passage, Explanation: qq.Explanation, TimeLimitSec: int(qq.TimeLimitSec),
			Points: qq.Points, AnswerMode: qq.AnswerMode, CorrectValue: qq.CorrectValue, Image: path(qq.ImageAssetID), Audio: path(qq.AudioAssetID),
			AudioStartSec: qq.AudioStartSec, AudioEndSec: qq.AudioEndSec, AudioManual: qq.AudioManual,
			ImageLayout: qq.ImageLayout, TextSize: qq.TextSize, Font: qq.Font,
			Video: video(qq.VideoID, qq.VideoStartSec, qq.VideoEndSec, qq.VideoAutoplay), Options: []backupOption{},
			ShuffleEntries: qq.ShuffleEntries, LiveTally: qq.LiveTally}
		if qq.ThemeID != nil {
			if bq.Theme, err = r.ThemeName(*qq.ThemeID); err != nil {
				return nil, err
			}
		}
		for _, o := range c.options[qq.ID] {
			bq.Options = append(bq.Options, backupOption{Text: o.Text, IsCorrect: o.IsCorrect, Audio: path(o.AudioAssetID),
				AudioStartSec: o.AudioStartSec, AudioEndSec: o.AudioEndSec})
		}
		for _, e := range qq.Entries {
			bq.Entries = append(bq.Entries, backupEntry{Text: e.Text, Image: path(e.ImageAssetID)})
		}
		m.Questions = append(m.Questions, bq)
	}
	m.Slides = make([]backupSlide, 0, len(slides))
	for _, sl := range slides {
		after := 0
		if sl.AfterQuestionID != nil {
			after = order[*sl.AfterQuestionID]
		}
		bs := backupSlide{AfterQuestion: after, Title: sl.Title, Image: path(sl.ImageAssetID),
			Video: video(sl.VideoID, sl.VideoStartSec, sl.VideoEndSec, sl.VideoAutoplay)}
		if sl.ThemeID != nil {
			if bs.Theme, err = r.ThemeName(*sl.ThemeID); err != nil {
				return nil, err
			}
		}
		m.Slides = append(m.Slides, bs)
	}
	slices.SortStableFunc(m.Slides, func(a, b backupSlide) int { return a.AfterQuestion - b.AfterQuestion })
	return b, nil
}

// Write zip'i w'ye akıtır. Diskte olmayan medya atlanır; geri yükleme onu eksik sayar ve bildirir.
func (b *Backup) Write(ctx context.Context, st *mediaproc.Storage, w io.Writer) error {
	zw := zip.NewWriter(w)
	mw, err := zw.Create("quiz.json")
	if err != nil {
		return fmt.Errorf("backup manifest: %w", err)
	}
	enc := json.NewEncoder(mw)
	enc.SetIndent("", "  ")
	if err := enc.Encode(b.manifest); err != nil {
		return fmt.Errorf("backup manifest: %w", err)
	}
	for _, key := range b.keys {
		if err := copyMedia(zw, st, key); errors.Is(err, fs.ErrNotExist) {
			slog.WarnContext(ctx, "backup: media file missing on disk")
		} else if err != nil {
			return err
		}
	}
	if err := zw.Close(); err != nil {
		return fmt.Errorf("close backup: %w", err)
	}
	return nil
}

func copyMedia(zw *zip.Writer, st *mediaproc.Storage, key string) error {
	f, err := st.Open(key)
	if err != nil {
		return fmt.Errorf("open media: %w", err)
	}
	defer f.Close()
	// Medya zaten sıkıştırılmıştır: Store.
	mw, err := zw.CreateHeader(&zip.FileHeader{Name: "media/" + key, Method: zip.Store})
	if err != nil {
		return fmt.Errorf("backup media: %w", err)
	}
	if _, err := io.Copy(mw, f); err != nil {
		return fmt.Errorf("backup media: %w", err)
	}
	return nil
}

// ---- geri yükleme

// RestoreResult yeni quiz ve tam taşınamayan parçalardır.
type RestoreResult struct {
	Quiz         *QuizResult
	MissingMedia int    // yedekte dosyası olmayan medya sayısı
	MissingTheme string // bu hesapta bulunmayan tema adı; quiz varsayılan temayla açılır
}

// RestoreBackup yedekten yeni bir quiz açar. Zip güvenilmez girdidir: yalnız quiz.json'un andığı ve
// biçimi denetlenmiş yollar okunur, diske zip adıyla yazılmaz, her dosya normal yükleme denetiminden geçer.
func (s *Studio) RestoreBackup(ctx context.Context, media *Media, owner uuid.UUID, src io.ReaderAt, size int64) (*RestoreResult, error) {
	dir := &directoryReader{src: src, left: backupMaxDirectory}
	zr, err := zip.NewReader(dir, size)
	if err != nil || len(zr.File) > backupMaxFiles {
		return nil, ErrBackupInvalid
	}
	dir.opened = true
	files := make(map[string]*zip.File, len(zr.File))
	for _, f := range zr.File {
		files[f.Name] = f
	}
	release, err := media.AcquireSlot(ctx)
	if err != nil {
		return nil, err
	}
	m, err := readManifest(files["quiz.json"])
	release()
	if err != nil {
		return nil, err
	}
	// Medya yazılmadan önce içerik doğrulanır: bozuk yedek kütüphaneye dosya bırakmasın.
	quiz, err := s.checkManifest(ctx, owner, m)
	if err != nil {
		return nil, err
	}

	res := &RestoreResult{}
	assets := map[string]*uuid.UUID{}
	var created []uuid.UUID
	done := false
	defer func() {
		if done {
			return
		}
		for _, id := range created { // istemci bağlantıyı kesse de temizlik tamamlanır
			if err := media.DeleteMedia(context.WithoutCancel(ctx), id); err != nil {
				slog.WarnContext(ctx, "restore cleanup", "err", err)
			}
		}
	}()
	left := int64(BackupMaxBytes)
	for path, kind := range m.mediaRefs() {
		f := files[path]
		if f == nil {
			res.MissingMedia++
			continue
		}
		id, isNew, n, err := restoreMedia(ctx, s.store.Repo(ctx), media, owner, f, min(left, mediaproc.MaxUploadBytes), kind, path, m.Labels[path])
		left -= n
		if isNew {
			created = append(created, id)
		}
		if err != nil {
			return nil, err
		}
		assets[path] = &id
	}

	err = s.store.InTx(ctx, func(r *repository.Repo) error {
		themes, err := themesByName(r, owner)
		if err != nil {
			return err
		}
		res.MissingTheme = ""
		find := func(name string) *uuid.UUID {
			if id, ok := themes[name]; ok {
				return &id
			}
			res.MissingTheme = cmp.Or(res.MissingTheme, name)
			return nil
		}
		theme := find(m.Quiz.Theme)
		quiz.ThemeID, quiz.CoverAssetID = theme, assets[m.Quiz.Cover]
		if err := insertQuiz(r, quiz); err != nil {
			return err
		}
		if err := s.restoreContent(r, quiz, m, assets, find); err != nil {
			return err
		}
		res.Quiz, err = loadQuizResult(r, quiz.ID, s.clock.Now())
		return err
	})
	if err != nil {
		return nil, err
	}
	done = true
	return res, nil
}

func readManifest(f *zip.File) (*backupManifest, error) {
	if f == nil {
		return nil, ErrBackupInvalid
	}
	data, err := readZipFile(f, backupManifestMax)
	if err != nil {
		return nil, ErrBackupInvalid
	}
	if !withinTokenLimit(data) {
		return nil, ErrBackupInvalid
	}
	var m backupManifest
	if err := json.Unmarshal(data, &m); err != nil || m.Format != backupFormat {
		return nil, ErrBackupInvalid
	}
	if m.Version != backupVersion {
		return nil, ErrBackupVersion
	}
	if len(m.Questions) > maxQuestionsPerQuiz || len(m.Slides) > maxSlidesPerQuiz {
		return nil, ErrBackupInvalid
	}
	for path := range m.mediaRefs() {
		if !backupMediaPath.MatchString(path) {
			return nil, ErrBackupInvalid
		}
	}
	return &m, nil
}

// directoryReader zip dizini okunurken toplam baytı sınırlar; dizin açıldıktan sonra saydam geçer.
type directoryReader struct {
	src    io.ReaderAt
	left   int64
	opened bool
}

func (d *directoryReader) ReadAt(p []byte, off int64) (int, error) {
	if !d.opened {
		if d.left -= int64(len(p)); d.left < 0 {
			return 0, ErrBackupInvalid
		}
	}
	return d.src.ReadAt(p, off)
}

// withinTokenLimit bellekte yapı kurmadan JSON parçalarını sayar.
func withinTokenLimit(data []byte) bool {
	dec := json.NewDecoder(bytes.NewReader(data))
	for range backupMaxTokens {
		if _, err := dec.Token(); err != nil {
			return errors.Is(err, io.EOF)
		}
	}
	return false
}

// readZipFile en çok limit bayt açar; başlıktaki boyuta güvenilmez (zip bombası).
func readZipFile(f *zip.File, limit int64) ([]byte, error) {
	rc, err := f.Open()
	if err != nil {
		return nil, ErrBackupInvalid
	}
	defer rc.Close()
	data, err := io.ReadAll(io.LimitReader(rc, limit+1))
	if err != nil {
		return nil, ErrBackupInvalid
	}
	if int64(len(data)) > limit {
		return nil, ErrBackupTooLarge
	}
	return data, nil
}

// restoreMedia hesapta aynı içerik varsa onu kullanır, yoksa normal yüklemeyle ekler; açılan bayt sayısını da
// döner. Yuva dosya başına alınır: uzun bir geri yükleme diğer yüklemeleri baştan sona bekletmez.
func restoreMedia(ctx context.Context, r *repository.Repo, media *Media, owner uuid.UUID, f *zip.File, limit int64, kind, path, label string) (uuid.UUID, bool, int64, error) {
	release, err := media.AcquireSlot(ctx)
	if err != nil {
		return uuid.Nil, false, 0, err
	}
	defer release()
	data, err := readZipFile(f, limit)
	if err != nil {
		return uuid.Nil, false, 0, err
	}
	n := int64(len(data))
	sum := sha256.Sum256(data)
	same, err := r.FindMediaBySHA(owner, kind, hex.EncodeToString(sum[:]))
	if err == nil {
		return same.ID, false, n, nil
	}
	if !errors.Is(err, repository.ErrNotFound) {
		return uuid.Nil, false, n, err
	}
	item, err := media.Upload(ctx, UploadInput{Data: data, OriginalName: strings.TrimPrefix(path, "media/"), Label: label, Kind: kind, OwnerID: owner})
	if err != nil {
		return uuid.Nil, false, n, err
	}
	return item.Asset.ID, true, n, nil
}

// anyLocale build'i önce quiz'in diliyle, olmazsa diğer dille dener: quiz'in dilleri sonradan değişmişse
// eski metinler kapatılan dilde kalır ya da yeni ana dilde eksiktir; stüdyonun sakladığı bu hâl de geri yüklenir.
func anyLocale(quiz *models.Quiz, build func(view *models.Quiz) error) error {
	view := *quiz
	view.ContentLocales = models.SupportedLocales
	first := build(&view)
	if first == nil || errors.Is(first, ErrSlideEmpty) {
		return first
	}
	for _, l := range models.SupportedLocales {
		view.DefaultLocale = l
		if build(&view) == nil {
			return nil
		}
	}
	return first
}

func (m *backupManifest) quiz(owner uuid.UUID, now time.Time) (*models.Quiz, error) {
	locales, err := validateLocales(m.Quiz.ContentLocales, m.Quiz.DefaultLocale)
	if err != nil {
		return nil, err
	}
	var q *models.Quiz
	err = anyLocale(&models.Quiz{DefaultLocale: m.Quiz.DefaultLocale}, func(view *models.Quiz) (err error) {
		q, err = buildQuiz(owner, QuizInput{Title: m.Quiz.Title, Description: m.Quiz.Description, ContentLocales: view.ContentLocales,
			DefaultLocale: view.DefaultLocale, AnswerMode: m.Quiz.AnswerMode, PlayersEnabled: &m.Quiz.PlayersEnabled, OptionsWithTimer: m.Quiz.OptionsWithTimer, GrandFinal: m.Quiz.GrandFinal}, now)
		return err
	})
	if err != nil {
		return nil, err
	}
	q.ContentLocales, q.DefaultLocale = locales, m.Quiz.DefaultLocale
	return q, nil
}

func (v *backupVideo) input() (url string, start, end *int, auto bool) {
	if v == nil {
		return "", nil, nil, false
	}
	return v.ID, v.StartSec, v.EndSec, v.Autoplay
}

func (q *backupQuestion) input(assets map[string]*uuid.UUID) QuestionInput {
	in := QuestionInput{Type: q.Type, Text: q.Text, Passage: q.Passage, Explanation: q.Explanation, TimeLimitSec: &q.TimeLimitSec, Points: &q.Points,
		AnswerMode: q.AnswerMode, CorrectValue: q.CorrectValue, AudioAssetID: assets[q.Audio], AudioStartSec: q.AudioStartSec, AudioEndSec: q.AudioEndSec, AudioManual: q.AudioManual,
		ImageAssetID: assets[q.Image],
		ImageLayout:  q.ImageLayout, TextSize: q.TextSize, Font: q.Font,
		ShuffleEntries: q.ShuffleEntries, LiveTally: q.LiveTally}
	in.VideoURL, in.VideoStartSec, in.VideoEndSec, in.VideoAutoplay = q.Video.input()
	for _, o := range q.Options {
		in.Options = append(in.Options, OptionInput{Text: o.Text, IsCorrect: o.IsCorrect, AudioAssetID: assets[o.Audio],
			AudioStartSec: o.AudioStartSec, AudioEndSec: o.AudioEndSec})
	}
	for _, e := range q.Entries {
		in.Entries = append(in.Entries, EntryInput{Text: e.Text, ImageAssetID: assets[e.Image]})
	}
	return in
}

func (q *backupQuestion) build(r *repository.Repo, quiz *models.Quiz, assets map[string]*uuid.UUID) (b *builtQuestion, err error) {
	err = anyLocale(quiz, func(view *models.Quiz) (err error) {
		b, err = buildQuestion(r, view, q.input(assets), nil)
		return err
	})
	return b, err
}

func (sl *backupSlide) build(r *repository.Repo, quiz *models.Quiz, assets map[string]*uuid.UUID) (c models.SlideContent, err error) {
	err = anyLocale(quiz, func(view *models.Quiz) (err error) {
		c, err = buildSlideContent(r, view, sl.input(assets))
		return err
	})
	return c, err
}

func (sl *backupSlide) input(assets map[string]*uuid.UUID) SlideInput {
	in := SlideInput{Title: sl.Title, ImageAssetID: assets[sl.Image]}
	in.VideoURL, in.VideoStartSec, in.VideoEndSec, in.VideoAutoplay = sl.Video.input()
	return in
}

// checkManifest metin ve alan kurallarını medyasız denetler ve yazılacak quiz satırını döner.
func (s *Studio) checkManifest(ctx context.Context, owner uuid.UUID, m *backupManifest) (*models.Quiz, error) {
	quiz, err := m.quiz(owner, s.clock.Now())
	if err != nil {
		return nil, ErrBackupInvalid
	}
	r := s.store.Repo(ctx)
	for i := range m.Questions {
		if _, err := m.Questions[i].build(r, quiz, nil); err != nil {
			slog.InfoContext(ctx, "backup rejected", "question", i+1, "err", err)
			return nil, ErrBackupInvalid
		}
	}
	for i := range m.Slides {
		sl := &m.Slides[i]
		if sl.AfterQuestion < 0 || sl.AfterQuestion > len(m.Questions) {
			return nil, ErrBackupInvalid
		}
		if _, err := sl.build(r, quiz, nil); err != nil && (!errors.Is(err, ErrSlideEmpty) || sl.Image == "") {
			slog.InfoContext(ctx, "backup rejected", "slide", i+1, "err", err)
			return nil, ErrBackupInvalid
		}
	}
	return quiz, nil
}

func (s *Studio) restoreContent(r *repository.Repo, quiz *models.Quiz, m *backupManifest, assets map[string]*uuid.UUID, theme func(name string) *uuid.UUID) error {
	now := s.clock.Now()
	ids := make([]uuid.UUID, len(m.Questions))
	for i := range m.Questions {
		b, err := m.Questions[i].build(r, quiz, assets)
		if err != nil {
			return err
		}
		q := questionFromFields(quiz.ID, int16(i), b.fields)
		q.ThemeID = theme(m.Questions[i].Theme)
		if err := r.CreateQuestion(&q); err != nil {
			return fmt.Errorf("create question: %w", err)
		}
		if err := writeQuestionParts(r, q.ID, b, nil, now); err != nil {
			return err
		}
		ids[i] = q.ID
	}
	next := map[int]int16{}
	for i := range m.Slides {
		sl := &m.Slides[i]
		content, err := sl.build(r, quiz, assets)
		if errors.Is(err, ErrSlideEmpty) {
			continue // yalnız görselden oluşan slaytın dosyası yedekte yoktu (MissingMedia'da sayıldı)
		}
		if err != nil {
			return err
		}
		content.ThemeID = theme(sl.Theme)
		row := models.QuizSlide{ID: uuid.New(), QuizID: quiz.ID, Position: next[sl.AfterQuestion], SlideContent: content, CreatedAt: now, UpdatedAt: now}
		if sl.AfterQuestion > 0 {
			row.AfterQuestionID = &ids[sl.AfterQuestion-1]
		}
		next[sl.AfterQuestion]++
		if err := r.CreateQuizSlide(&row); err != nil {
			return fmt.Errorf("create slide: %w", err)
		}
	}
	return nil
}

// themesByName hesabın görebildiği temaları adıyla döner (aynı adda listedeki ilki).
func themesByName(r *repository.Repo, owner uuid.UUID) (map[string]uuid.UUID, error) {
	themes, err := r.ListThemes(owner, 1000)
	if err != nil {
		return nil, err
	}
	out := make(map[string]uuid.UUID, len(themes))
	for _, t := range themes {
		if _, dup := out[t.Name]; !dup {
			out[t.Name] = t.ID
		}
	}
	return out, nil
}
