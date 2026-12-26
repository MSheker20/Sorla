package services

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/google/uuid"
)

// Bu dosya Keşfet'tir: quiz paylaşma, görünen quiz'lerin listesi ve önizlemesi, kaldırma, kilit açma ve tamamen silme.
// Görünürlük kuralı repository.exploreVisible'dadır. Quiz metni, not ve arama sözcüğü loglanmaz.

var (
	ErrCapabilityDisabled = newErr("capability_disabled")
	ErrQuizShareLocked    = newErr("quiz_share_locked")
	ErrAccountNameEmail   = newErr("account_name_email")
)

const (
	maxExploreSearchRunes = 100
	maxRemovalNoteRunes   = 300
	mediaBatch            = 200 // ListMediaAssets bir çağrıda en çok bu kadar döner

	ExploreSortRecent    = "recent"
	ExploreSortMostAdded = "most_added"
)

// Explore Keşfet servisidir; stüdyo, hesap ve medya servislerinin parçalarını birleştirir.
type Explore struct {
	studio   *Studio
	accounts *Accounts
	media    *Media // nil olabilir: medya dosyaları o zaman yoktur
}

// NewExplore Explore üretir.
func NewExplore(studio *Studio, accounts *Accounts, media *Media) *Explore {
	return &Explore{studio: studio, accounts: accounts, media: media}
}

func (x *Explore) repo(ctx context.Context) *repository.Repo { return x.studio.store.Repo(ctx) }
func (x *Explore) now() time.Time                            { return x.accounts.clock.Now().UTC() }

// CanExplore hesabın Keşfet'i görme yetkisini denetler.
func (x *Explore) CanExplore(ctx context.Context, account uuid.UUID) error {
	r := x.repo(ctx)
	u, err := r.FindUserByID(account)
	if err != nil {
		return mapRepoErr(err)
	}
	c, err := loadCapabilities(r, u, x.now(), 0) // medya kotası burada kullanılmaz
	if err != nil {
		return err
	}
	if !c.Explore {
		return ErrCapabilityDisabled
	}
	return nil
}

// ---- paylaşma

// SharingInput PUT /quizzes/:id/sharing gövdesidir. Category ve Audience yalnız paylaşırken kullanılır.
type SharingInput struct {
	Visibility string  `json:"visibility"`
	Category   *string `json:"category"`
	Audience   *string `json:"audience"`
}

// SetSharing quiz'i Keşfet'e açar, kategori ve kitlesini değiştirir ya da özel yapar. Denetim ve yazım quiz satırı
// kilitliyken yapılır: kaldırmayla yarışamaz.
func (x *Explore) SetSharing(ctx context.Context, id uuid.UUID, in SharingInput) (*QuizResult, error) {
	public := in.Visibility == models.VisibilityPublic
	valid := in.Visibility == models.VisibilityPrivate || (public && in.Category != nil && in.Audience != nil &&
		slices.Contains(models.QuizCategories, *in.Category) && slices.Contains(models.QuizAudiences, *in.Audience))
	var out *QuizResult
	err := x.studio.store.InTx(ctx, func(r *repository.Repo) error {
		q, err := r.LockQuiz(id)
		if err != nil {
			return mapRepoErr(err)
		}
		if q.IsDemo {
			return ErrNotFound
		}
		if !valid {
			return ErrValidation
		}
		fields := map[string]any{"visibility": in.Visibility}
		if public {
			if err := x.checkShare(r, q); err != nil {
				return err
			}
			fields["category"], fields["audience"] = *in.Category, *in.Audience
			if q.SharedAt == nil { // ilk paylaşım anı değişmez: kapatıp açmak "en yeni"de öne çıkarmaz
				fields["shared_at"] = x.now()
			}
		}
		if err := r.UpdateQuizSharing(id, fields); err != nil {
			return err
		}
		out, err = loadQuizResult(r, id, x.now())
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

func (x *Explore) checkShare(r *repository.Repo, q *models.Quiz) error {
	if q.RemovedAt != nil {
		return ErrQuizShareLocked
	}
	u, err := r.FindUserByID(q.OwnerID)
	if err != nil {
		return mapRepoErr(err)
	}
	c, err := loadCapabilities(r, u, x.now(), 0) // medya kotası burada kullanılmaz
	if err != nil {
		return err
	}
	if !c.Share {
		return ErrCapabilityDisabled
	}
	if emailLikeName(u.Name) {
		return ErrAccountNameEmail
	}
	if q.Visibility == models.VisibilityPublic { // yalnız kategori/kitle değişiyor
		return nil
	}
	content, err := loadQuizContent(r, q.ID)
	if err != nil {
		return err
	}
	if !readiness(q, content).Ready {
		return ErrQuizNotReady
	}
	return nil
}

// ---- liste ve önizleme

// ExploreCard Keşfet kartıdır. Tema kimlikleri yalnız sistem temasıdır; sahibin özel teması nil olur.
type ExploreCard struct {
	repository.ExploreRow
	First    *CardQuestion
	CoverURL *string
}

// ExploreQuery GET /explore/quizzes sorgusudur.
type ExploreQuery struct {
	Search, Category, Audience, Locale, Sort, Cursor string
	Limit                                            int
}

// ExplorePage liste sayfasıdır; NextCursor boşsa son sayfadır.
type ExplorePage struct {
	Items      []ExploreCard
	NextCursor string
}

// List görünen quiz'leri döner.
func (x *Explore) List(ctx context.Context, in ExploreQuery) (*ExplorePage, error) {
	search := strings.TrimSpace(in.Search)
	if in.Sort == "" {
		in.Sort = ExploreSortRecent
	}
	limit, err := pageLimit(in.Limit)
	if err != nil {
		return nil, err
	}
	if !utf8.ValidString(search) || strings.ContainsRune(search, 0) || utf8.RuneCountInString(search) > maxExploreSearchRunes ||
		(in.Category != "" && !slices.Contains(models.QuizCategories, in.Category)) ||
		(in.Audience != "" && !slices.Contains(models.QuizAudiences, in.Audience)) ||
		(in.Locale != "" && !models.IsSupportedLocale(in.Locale)) ||
		(in.Sort != ExploreSortRecent && in.Sort != ExploreSortMostAdded) {
		return nil, ErrValidation
	}
	after, err := decodeExploreCursor(in.Sort, in.Cursor)
	if err != nil {
		return nil, err
	}
	r := x.repo(ctx)
	rows, err := r.ListExplore(repository.ExploreFilter{Search: search, Category: in.Category, Audience: in.Audience, Locale: in.Locale,
		MostAdded: in.Sort == ExploreSortMostAdded, After: after}, x.now(), limit+1)
	if err != nil {
		return nil, err
	}
	page := &ExplorePage{}
	if len(rows) > limit {
		rows = rows[:limit]
		page.NextCursor = encodeExploreCursor(in.Sort, rows[limit-1])
	}
	if page.Items, err = exploreCards(r, rows); err != nil {
		return nil, err
	}
	return page, nil
}

func pageLimit(limit int) (int, error) {
	if limit == 0 {
		return defaultPageLimit, nil
	}
	if limit < 1 || limit > maxPageLimit {
		return 0, ErrValidation
	}
	return limit, nil
}

// İmleç sıralamayı da taşır: "<sıralama>|<eklenme>|<shared_at>|<id>". Başka sıralamanın imleci 400'dür.
func encodeExploreCursor(sort string, last repository.ExploreRow) string {
	return base64.RawURLEncoding.EncodeToString([]byte(strings.Join([]string{sort, strconv.Itoa(last.CopyCount),
		last.SharedAt.UTC().Format(time.RFC3339Nano), last.ID.String()}, "|")))
}

func decodeExploreCursor(sort, c string) (*repository.ExploreAfter, error) {
	if c == "" {
		return nil, nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(c)
	if err != nil {
		return nil, ErrValidation
	}
	p := strings.Split(string(raw), "|")
	if len(p) != 4 || p[0] != sort {
		return nil, ErrValidation
	}
	copies, err1 := strconv.Atoi(p[1])
	at, err2 := time.Parse(time.RFC3339Nano, p[2])
	id, err3 := uuid.Parse(p[3])
	if errors.Join(err1, err2, err3) != nil {
		return nil, ErrValidation
	}
	return &repository.ExploreAfter{Copies: copies, SharedAt: at, ID: id}, nil
}

// exploreCards satırlara ilk soruyu ve kapak adresini ekler; özel temaları ayıklar.
func exploreCards(r *repository.Repo, rows []repository.ExploreRow) ([]ExploreCard, error) {
	plain := make([]repository.QuizListRow, len(rows))
	for i, row := range rows {
		plain[i] = row.QuizListRow
	}
	cards, err := quizCards(r, plain)
	if err != nil {
		return nil, err
	}
	var themes, covers []*uuid.UUID
	for _, c := range cards {
		themes, covers = append(themes, c.ThemeID), append(covers, c.CoverAssetID)
		if c.First != nil {
			themes = append(themes, c.First.ThemeID)
		}
	}
	system, err := systemThemes(r, themes)
	if err != nil {
		return nil, err
	}
	urls, err := mediaURLs(r, covers)
	if err != nil {
		return nil, err
	}
	out := make([]ExploreCard, len(rows))
	for i, row := range rows {
		row.ThemeID = system(row.ThemeID)
		out[i] = ExploreCard{ExploreRow: row, First: cards[i].First, CoverURL: urls(row.CoverAssetID)}
		if f := out[i].First; f != nil {
			f.ThemeID = system(f.ThemeID)
		}
	}
	return out, nil
}

func present(ids []*uuid.UUID) []uuid.UUID {
	seen := map[uuid.UUID]bool{}
	var out []uuid.UUID
	for _, id := range ids {
		if id != nil && !seen[*id] {
			seen[*id] = true
			out = append(out, *id)
		}
	}
	return out
}

// systemThemes sistem temasını olduğu gibi, özel temayı nil döndüren süzgeci kurar.
func systemThemes(r *repository.Repo, ids []*uuid.UUID) (func(*uuid.UUID) *uuid.UUID, error) {
	system, err := r.SystemThemes(present(ids))
	if err != nil {
		return nil, err
	}
	return func(id *uuid.UUID) *uuid.UUID {
		if id == nil || !system[*id] {
			return nil
		}
		return id
	}, nil
}

// mediaURLs medya kimliğini dosya adresine çeviren işlevi kurar.
func mediaURLs(r *repository.Repo, ids []*uuid.UUID) (func(*uuid.UUID) *string, error) {
	assets, err := mediaAssets(r, ids)
	if err != nil {
		return nil, err
	}
	return assetURLs(assets), nil
}

func assetURLs(assets []models.MediaAsset) func(*uuid.UUID) *string {
	urls := make(map[uuid.UUID]string, len(assets))
	for _, a := range assets {
		urls[a.ID] = MediaURL(a.StorageKey)
	}
	return func(id *uuid.UUID) *string {
		if id == nil {
			return nil
		}
		u, ok := urls[*id]
		if !ok {
			return nil
		}
		return &u
	}
}

func mediaAssets(r *repository.Repo, ids []*uuid.UUID) ([]models.MediaAsset, error) {
	var out []models.MediaAsset
	for batch := range slices.Chunk(present(ids), mediaBatch) {
		assets, err := r.ListMediaAssets(batch)
		if err != nil {
			return nil, err
		}
		out = append(out, assets...)
	}
	return out, nil
}

// ExplorePreview quiz'in önizlemesidir. Doğru cevap ve açıklama Questions'ın modellerinde durur; istemciye yalnız
// cevaplar ucu verir.
type ExplorePreview struct {
	Card      ExploreCard
	Questions []models.Question
	Options   map[uuid.UUID][]models.Option
	Slides    []models.QuizSlide
	URL       func(*uuid.UUID) *string
	// AddedMedia tam kopyanın bakan hesaba ekleyeceği dosyalardır.
	AddedMedia     []AddedMedia
	HasCustomTheme bool // sahibin en az bir özel teması kullanılıyor; hangisi olduğu söylenmez
}

// AddedMedia kopyalanınca hesaba eklenecek bir dosya ve onu kullanan yerlerdir. İkisi de boşsa yalnız slayttadır.
type AddedMedia struct {
	Bytes       int
	Cover       bool
	QuestionIDs []uuid.UUID
}

// Visible görünürlük kuralına uyan quiz'i döner; ötekilerin hepsi ErrNotFound'dur.
func (x *Explore) Visible(ctx context.Context, id uuid.UUID) (*repository.ExploreRow, error) {
	row, err := x.repo(ctx).FindVisibleQuiz(id, x.now())
	return row, mapRepoErr(err)
}

// Preview quiz'in içeriğini account'un gözünden döner; row Visible'dan gelir.
func (x *Explore) Preview(ctx context.Context, account uuid.UUID, row repository.ExploreRow) (*ExplorePreview, error) {
	r := x.repo(ctx)
	cards, err := exploreCards(r, []repository.ExploreRow{row})
	if err != nil {
		return nil, err
	}
	content, err := loadQuizContent(r, row.ID)
	if err != nil {
		return nil, err
	}
	slides, err := r.ListQuizSlides(row.ID)
	if err != nil {
		return nil, err
	}
	p := &ExplorePreview{Card: cards[0], Questions: content.questions, Options: content.options, Slides: slides}
	refs, themes := contentRefs(content, slides)
	assets, err := mediaAssets(r, append(refs, row.CoverAssetID))
	if err != nil {
		return nil, err
	}
	p.URL = assetURLs(assets)
	if p.AddedMedia, err = x.addedMedia(r, account, row.CoverAssetID, content, assets); err != nil {
		return nil, err
	}
	themes = append(themes, row.ThemeID)
	system, err := systemThemes(r, themes)
	if err != nil {
		return nil, err
	}
	p.HasCustomTheme = hasCustomTheme(themes, system)
	for i := range p.Questions {
		p.Questions[i].ThemeID = system(p.Questions[i].ThemeID)
	}
	for i := range p.Slides {
		p.Slides[i].ThemeID = system(p.Slides[i].ThemeID)
	}
	return p, nil
}

// addedMedia kopyanın (copyMedia) hesaba ekleyeceği dosyaları bulur: hesapta aynı içerik, sistem medyası ve diskte olmayan
// dosya sayılmaz; aynı içerik kaç yerde kullanılsa da birdir.
func (x *Explore) addedMedia(r *repository.Repo, account uuid.UUID, cover *uuid.UUID, content *quizContent, assets []models.MediaAsset) ([]AddedMedia, error) {
	out := []AddedMedia{}
	if x.media == nil {
		return out, nil
	}
	shas := make([]string, len(assets))
	for i, a := range assets {
		shas[i] = a.SHA256
	}
	have, err := r.OwnedMediaContent(account, shas)
	if err != nil {
		return nil, err
	}
	at := map[repository.MediaContent]int{} // içerik → out sırası
	index := map[uuid.UUID]int{}            // medya → out sırası
	for _, a := range assets {
		key := repository.MediaContent{Kind: a.Kind, SHA256: a.SHA256}
		if a.OwnerID == nil || have[key] || !x.media.storage.Exists(a.StorageKey) {
			continue
		}
		i, ok := at[key]
		if !ok {
			i = len(out)
			at[key], out = i, append(out, AddedMedia{Bytes: a.SizeBytes, QuestionIDs: []uuid.UUID{}})
		}
		index[a.ID] = i
	}
	if cover != nil {
		if i, ok := index[*cover]; ok {
			out[i].Cover = true
		}
	}
	for _, q := range content.questions {
		refs, _ := contentRefs(&quizContent{questions: []models.Question{q}, options: content.options}, nil)
		for _, id := range present(refs) {
			if i, ok := index[id]; ok && !slices.Contains(out[i].QuestionIDs, q.ID) {
				out[i].QuestionIDs = append(out[i].QuestionIDs, q.ID)
			}
		}
	}
	return out, nil
}

// hasCustomTheme temalardan en az birinin sistem teması olmadığını döner; system systemThemes'ten gelir.
func hasCustomTheme(themes []*uuid.UUID, system func(*uuid.UUID) *uuid.UUID) bool {
	return slices.ContainsFunc(themes, func(t *uuid.UUID) bool { return t != nil && system(t) == nil })
}

// contentRefs içeriğin andığı medya ve temalardır.
func contentRefs(c *quizContent, slides []models.QuizSlide) (assets, themes []*uuid.UUID) {
	for _, q := range c.questions {
		assets, themes = append(assets, q.ImageAssetID, q.AudioAssetID), append(themes, q.ThemeID)
		for _, o := range c.options[q.ID] {
			assets = append(assets, o.AudioAssetID)
		}
		for _, e := range q.Entries {
			assets = append(assets, e.ImageAssetID)
		}
	}
	for _, s := range slides {
		assets, themes = append(assets, s.ImageAssetID), append(themes, s.ThemeID)
	}
	return assets, themes
}

// ExploreAnswer bir sorunun doğru cevabıdır.
type ExploreAnswer struct {
	QuestionID   uuid.UUID
	Correct      []uuid.UUID
	CorrectValue *float64
	Explanation  models.LocalizedText
}

// Answers doğru cevapları soru sırasıyla döner; doğru cevabı olmayan versus soruları listede yoktur.
func (x *Explore) Answers(ctx context.Context, quiz uuid.UUID) ([]ExploreAnswer, error) {
	content, err := loadQuizContent(x.repo(ctx), quiz)
	if err != nil {
		return nil, err
	}
	out := []ExploreAnswer{}
	for _, q := range content.questions {
		if q.Type == questiontypes.Versus {
			continue
		}
		a := ExploreAnswer{QuestionID: q.ID, Correct: []uuid.UUID{}, CorrectValue: q.CorrectValue, Explanation: q.Explanation}
		for _, o := range content.options[q.ID] {
			if o.IsCorrect {
				a.Correct = append(a.Correct, o.ID)
			}
		}
		out = append(out, a)
	}
	return out, nil
}

// ---- kaldırma, kilit açma ve tamamen silme

// Removal kaldırma ya da silmenin sahibine söylenen sebebidir.
type Removal struct {
	Reason string `json:"reason"`
	Note   string `json:"note"`
}

func (m *Removal) validate() error {
	note, ok := cleanText(m.Note, true)
	if !ok || utf8.RuneCountInString(note) > maxRemovalNoteRunes || !slices.Contains(models.RemovalReasons, m.Reason) {
		return ErrValidation
	}
	m.Note = note
	return nil
}

// quizEvent quiz işlemlerinin değişmez kayıttaki ayrıntısıdır; QuizTitle o anki başlıktır (quiz silinse de okunur). Not yazılmaz.
// Kaydı yalnız site sahibi görür.
type quizEvent struct {
	QuizID    uuid.UUID            `json:"quiz_id"`
	QuizTitle models.LocalizedText `json:"quiz_title"`
	Reason    string               `json:"reason,omitempty"`
}

// quizNotice sahibine giden bildirimdir; işlemi yapan söylenmez.
type quizNotice struct {
	QuizID    *uuid.UUID           `json:"quiz_id,omitempty"`
	QuizTitle models.LocalizedText `json:"quiz_title"`
}

// eventTitle işlem kaydına yazılacak başlıktır. Sahibi quiz'i özele aldıysa güncel adı değil, son bildirimdeki adı döner:
// özel içerik kayda geçmez.
func eventTitle(r *repository.Repo, q *models.Quiz) (models.LocalizedText, error) {
	if q.Visibility == models.VisibilityPublic || q.RemovedAt != nil {
		return q.Title, nil
	}
	title, err := r.LastReportedTitle(q.ID)
	return title, mapRepoErr(err)
}

type removalNotice struct {
	quizNotice
	Reason string  `json:"reason"`
	Note   *string `json:"note"`
}

// moderated moderatörün işlem yapabileceği quiz'i kilitler: Keşfet'te görünen, kilitli ya da bildirilmiş. Ötekiler ErrNotFound'dur;
// hiç paylaşılmamış quiz'in varlığı söylenmez.
func (x *Explore) moderated(r *repository.Repo, id uuid.UUID) (*models.Quiz, error) {
	q, err := r.LockQuiz(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if q.RemovedAt != nil {
		return q, nil
	}
	reported, err := r.HasQuizReports(id)
	if err != nil || reported {
		return q, err
	}
	if _, err := r.FindVisibleQuiz(id, x.now()); err != nil {
		return nil, mapRepoErr(err)
	}
	return q, nil
}

// Remove quiz'i Keşfet'ten kaldırır, kilitler ve açık bildirimlerini kapatır. Zaten kilitliyse hiçbir şey yazmaz.
func (x *Explore) Remove(ctx context.Context, by, id uuid.UUID, in Removal) error {
	if err := in.validate(); err != nil {
		return err
	}
	return x.studio.store.InTx(ctx, func(r *repository.Repo) error {
		q, err := x.moderated(r, id)
		if err != nil || q.RemovedAt != nil {
			return err
		}
		title, err := eventTitle(r, q)
		if err != nil {
			return err
		}
		if err := r.UpdateQuizSharing(id, map[string]any{"visibility": models.VisibilityPrivate, "removed_at": x.now(),
			"removed_by": by, "removed_reason": in.Reason, "removed_note": optional(in.Note)}); err != nil {
			return err
		}
		if _, err := x.closeReports(r, by, id, models.ReportRemoved); err != nil {
			return err
		}
		if err := x.accounts.recordDetail(r, PanelActor(by), models.PlatformQuizRemoved, q.OwnerID, quizEvent{id, title, in.Reason}); err != nil {
			return err
		}
		return x.accounts.notifyChange(r, PanelActor(by), q.OwnerID, models.PlatformQuizRemoved,
			removalNotice{quizNotice{&id, q.Title}, in.Reason, optional(in.Note)})
	})
}

// RemovedPage kaldırılmış quiz sayfasıdır.
type RemovedPage struct {
	Items      []repository.RemovedQuizRow
	NextCursor string
}

// Removed kilitli quiz'leri döner (site sahibi).
func (x *Explore) Removed(ctx context.Context, limit int, cursor string) (*RemovedPage, error) {
	limit, err := pageLimit(limit)
	if err != nil {
		return nil, err
	}
	at, id, err := decodeCursor(cursor)
	if err != nil {
		return nil, err
	}
	rows, err := x.repo(ctx).ListRemovedQuizzes(at, id, limit+1)
	if err != nil {
		return nil, err
	}
	page := &RemovedPage{Items: rows}
	if len(rows) > limit {
		page.Items = rows[:limit]
		page.NextCursor = encodeCursor(rows[limit-1].RemovedAt, rows[limit-1].ID)
	}
	return page, nil
}

// Locked kilitli quiz'i döner; kilitli olmayan ErrNotFound'dur: site sahibi özel içeriği buradan okuyamaz.
func (x *Explore) Locked(ctx context.Context, id uuid.UUID) (*repository.ExploreRow, error) {
	row, err := x.repo(ctx).FindExploreRow(id, x.now())
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if row.RemovedAt == nil {
		return nil, ErrNotFound
	}
	return row, nil
}

// Unlock kilidi kaldırır; quiz özel kalır, yeniden paylaşmak sahibine kalır.
func (x *Explore) Unlock(ctx context.Context, by, id uuid.UUID) error {
	return x.studio.store.InTx(ctx, func(r *repository.Repo) error {
		q, err := r.LockQuiz(id)
		if err != nil {
			return mapRepoErr(err)
		}
		if q.RemovedAt == nil {
			return ErrNotFound
		}
		if err := r.UpdateQuizSharing(id, map[string]any{"removed_at": nil, "removed_by": nil, "removed_reason": nil, "removed_note": nil}); err != nil {
			return err
		}
		if err := x.accounts.recordDetail(r, PanelActor(by), models.PlatformQuizUnlocked, q.OwnerID, quizEvent{QuizID: id, QuizTitle: q.Title}); err != nil {
			return err
		}
		return x.accounts.notifyChange(r, PanelActor(by), q.OwnerID, models.PlatformQuizUnlocked, quizNotice{&id, q.Title})
	})
}

// Delete paylaşılmış (gizlenmiş olsa da) ya da kilitli quiz'i oyunlarıyla tamamen siler (site sahibi). Engeller sahibinin
// silmesiyle aynıdır, ama hata oyun kimliği ve yarışma başlığı taşımaz.
func (x *Explore) Delete(ctx context.Context, by, id uuid.UUID, confirmTitle string, in Removal) error {
	if err := in.validate(); err != nil {
		return err
	}
	var quiz *models.Quiz
	var files []string
	err := x.studio.deleteSource(ctx, id, func(r *repository.Repo) (uuid.UUID, error) {
		q, err := r.LockQuiz(id)
		if err != nil {
			return uuid.Nil, mapRepoErr(err)
		}
		if q.Visibility != models.VisibilityPublic && q.RemovedAt == nil {
			return uuid.Nil, ErrNotFound
		}
		quiz = q
		return q.OwnerID, checkQuizDelete(r, q, confirmTitle)
	}, func(r *repository.Repo, id uuid.UUID) error {
		used, err := r.QuizMediaIDs(id)
		if err != nil {
			return err
		}
		if _, err := x.closeReports(r, by, id, models.ReportRemoved); err != nil { // satırlar CASCADE ile gitmeden önce haber verilir
			return err
		}
		if err := r.PurgeQuiz(id); err != nil {
			return err
		}
		if files, err = r.DeleteUnusedMedia(quiz.OwnerID, used); err != nil {
			return err
		}
		if err := x.accounts.recordDetail(r, PanelActor(by), models.PlatformQuizDeleted, quiz.OwnerID, quizEvent{id, quiz.Title, in.Reason}); err != nil {
			return err
		}
		return x.accounts.notifyChange(r, PanelActor(by), quiz.OwnerID, models.PlatformQuizDeleted,
			removalNotice{quizNotice{QuizTitle: quiz.Title}, in.Reason, optional(in.Note)})
	})
	switch {
	case errors.Is(err, ErrGameOpen):
		return ErrGameOpen
	case errors.Is(err, ErrQuizInCompetition):
		return ErrQuizInCompetition
	case err != nil:
		return fmt.Errorf("delete shared quiz: %w", err)
	}
	if x.media == nil {
		return nil
	}
	for _, key := range files {
		if err := x.media.storage.Remove(key); err != nil { // yetim temizliği sonra siler
			slog.WarnContext(ctx, "media file remove failed", "err", err)
		}
	}
	return nil
}
