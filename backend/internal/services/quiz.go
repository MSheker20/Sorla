package services

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services/scoring"
	"github.com/google/uuid"
)

// Bu dosya stüdyo servisinin çekirdeği, quiz CRUD'u, oynanabilirlik ve admin oyun uçlarıdır
// (PC §3.3, §3.5, §8.3). Hazır gruplar studio_teams.go, sorular studio_questions.go'dadır.

// StudioOptions Studio bağımlılıklarıdır.
type StudioOptions struct {
	Store *repository.Store
	Clock Clock
	// Access host oturumu açma ve grup kodu döndürme için gerekir.
	Access *Access
	// Game oyun açılışında ilk oturumu açmak ve özet için gerekir.
	Game *Game
	// Rules kayıtlı puan kuralları; boşsa varsayılan.
	Rules scoring.Registry
	// Revoker commit sonrası SSE akışlarına iptal/değişiklik bildirir; boşsa no-op.
	Revoker Revoker
}

// Studio yönetici içerik ve oyun yönetimi servisidir.
type Studio struct {
	store   *repository.Store
	clock   Clock
	access  *Access
	game    *Game
	rules   scoring.Registry
	revoker Revoker
	trash   questionTrash
}

// NewStudio Studio üretir.
func NewStudio(o StudioOptions) *Studio {
	if o.Clock == nil {
		o.Clock = RealClock{}
	}
	if o.Rules == nil {
		o.Rules = scoring.DefaultRegistry()
	}
	if o.Revoker == nil {
		o.Revoker = nopRevoker{}
	}
	return &Studio{store: o.Store, clock: o.Clock, access: o.Access, game: o.Game, rules: o.Rules, revoker: o.Revoker}
}

// ScoringRules kayıtlı puan kuralı anahtarlarını döner (PC §8.4).
func (s *Studio) ScoringRules() []string { return s.rules.Keys() }

const (
	defaultPageLimit = 50
	maxPageLimit     = 200
	maxSearchRunes   = 80
	maxStages        = 10
)

// mapThemeFKErr tema silme yarışında oluşan TEMA FK ihlalini (23503) 400 validation_failed'e çevirir;
// diğer FK ihlalleri maskelenmez.
func mapThemeFKErr(err error) error {
	if err != nil && repository.IsForeignKeyViolationOn(err, "theme") {
		return ErrValidation
	}
	return err
}

// OwnerOf stüdyo kaydının sahibini döner (repository.OwnerOf; S42).
func (s *Studio) OwnerOf(ctx context.Context, kind string, id uuid.UUID) (*uuid.UUID, bool, error) {
	return s.store.Repo(ctx).OwnerOf(kind, id)
}

func themeMustExist(r *repository.Repo, owner, id uuid.UUID) error {
	ok, err := r.ThemeExists(owner, id)
	if err != nil {
		return err
	}
	if !ok {
		return ErrValidation
	}
	return nil
}

// ---- quiz

// QuizInput POST /quizzes gövdesidir.
type QuizInput struct {
	Title            models.LocalizedText `json:"title"`
	Description      models.LocalizedText `json:"description"`
	ContentLocales   []string             `json:"content_locales"`
	DefaultLocale    string               `json:"default_locale"`
	AnswerMode       string               `json:"answer_mode"`
	PlayersEnabled   *bool                `json:"players_enabled"`
	OptionsWithTimer bool                 `json:"options_with_timer"`
	GrandFinal       *bool                `json:"grand_final"` // verilmezse açık
	ThemeID          *uuid.UUID           `json:"theme_id"`
	CoverAssetID     *uuid.UUID           `json:"cover_asset_id"`
}

// QuizPatch PATCH /quizzes/:id gövdesidir; gönderilmeyen alan değişmez.
type QuizPatch struct {
	Title            *models.LocalizedText `json:"title"`
	Description      *models.LocalizedText `json:"description"`
	ContentLocales   *[]string             `json:"content_locales"`
	DefaultLocale    *string               `json:"default_locale"`
	AnswerMode       *string               `json:"answer_mode"`
	PlayersEnabled   *bool                 `json:"players_enabled"`
	OptionsWithTimer *bool                 `json:"options_with_timer"`
	GrandFinal       *bool                 `json:"grand_final"`
	ThemeID          Opt[*uuid.UUID]       `json:"theme_id"`
	CoverAssetID     Opt[*uuid.UUID]       `json:"cover_asset_id"`
}

// QuizResult quiz liste satırı alanları ve varsayılan dilde eksik kayıt sayısıdır.
type QuizResult struct {
	Row                 repository.QuizListRow
	MissingDefaultCount int
	// ShareAllowed hesabın geçerli paylaşma yetkisidir; kapalıysa paylaşılmış quiz gizlidir.
	ShareAllowed bool
}

// QuizPage liste sayfasıdır; NextCursor boşsa son sayfadır.
type QuizPage struct {
	Items      []QuizCard
	NextCursor string
	// Resume en son başlatılan açık oyun ve quizidir; yalnız aramasız ilk sayfada dolar.
	Resume *ResumeCard
	// ShareAllowed QuizResult'taki ile aynıdır.
	ShareAllowed bool
}

// QuizCard liste kartıdır. Yalnız yöneticiye gider; yine de doğru cevap taşımaz.
type QuizCard struct {
	repository.QuizListRow
	First *CardQuestion
	// ThemeCount sorularda geçen farklı tema sayısıdır (soru teması yoksa quiz teması).
	ThemeCount int
	// IncompleteCount oynanmaya engel eksiği olan soru sayısıdır (readiness sorunları).
	IncompleteCount int
}

// CardQuestion kapak çizimi için ilk sorunun metinleridir.
type CardQuestion struct {
	ThemeID *uuid.UUID
	Text    models.LocalizedText
	Options []models.LocalizedText
}

// ResumeCard sayfa üstündeki "Açık oyun" şerididir.
type ResumeCard struct {
	Card QuizCard
	Game repository.OpenGameRow
}

// quizCards satırlara içerik özetini ekler (sayfa başına dört sorgu; soru içeriğinden yalnız ilk soru yüklenir).
func quizCards(r *repository.Repo, rows []repository.QuizListRow) ([]QuizCard, error) {
	ids := make([]uuid.UUID, len(rows))
	for i, q := range rows {
		ids[i] = q.ID
	}
	sums, err := r.QuizSummaries(ids)
	if err != nil {
		return nil, err
	}
	firsts, err := r.FirstQuestions(ids)
	if err != nil {
		return nil, err
	}
	if err := r.LoadEntries(firsts); err != nil {
		return nil, err
	}
	qids := make([]uuid.UUID, len(firsts))
	byQuiz := make(map[uuid.UUID]models.Question, len(firsts))
	for i, q := range firsts {
		qids[i] = q.ID
		byQuiz[q.QuizID] = q
	}
	opts, err := r.ListOptionsByQuestions(qids)
	if err != nil {
		return nil, err
	}
	out := make([]QuizCard, len(rows))
	for i, row := range rows {
		sum := sums[row.ID]
		out[i] = QuizCard{QuizListRow: row, ThemeCount: sum.Themes, IncompleteCount: sum.Incomplete}
		q, ok := byQuiz[row.ID]
		if !ok {
			continue
		}
		theme := q.ThemeID
		if theme == nil {
			theme = row.ThemeID
		}
		texts := []models.LocalizedText{}
		for _, o := range opts[q.ID] {
			texts = append(texts, o.Text)
		}
		for _, e := range q.Entries {
			texts = append(texts, e.Text)
		}
		out[i].First = &CardQuestion{ThemeID: theme, Text: q.Text, Options: texts[:min(4, len(texts))]}
	}
	return out, nil
}

func loadQuizResult(r *repository.Repo, id uuid.UUID, now time.Time) (*QuizResult, error) {
	row, err := r.FindQuizRow(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	n, err := r.MissingDefaultCount(id, row.DefaultLocale)
	if err != nil {
		return nil, err
	}
	share, err := r.OwnerShares(row.OwnerID, now)
	if err != nil {
		return nil, err
	}
	return &QuizResult{Row: *row, MissingDefaultCount: n, ShareAllowed: share}, nil
}

// ListQuizzes quiz'leri başlık aramasıyla sayfalı döner (PC §8.3: limit 1–200, opak imleç).
func (s *Studio) ListQuizzes(ctx context.Context, owner uuid.UUID, q string, limit int, cursor string) (*QuizPage, error) {
	q = strings.TrimSpace(q)
	if !utf8.ValidString(q) || utf8.RuneCountInString(q) > maxSearchRunes {
		return nil, ErrValidation
	}
	if limit == 0 {
		limit = defaultPageLimit
	}
	if limit < 1 || limit > maxPageLimit {
		return nil, ErrValidation
	}
	at, id, err := decodeCursor(cursor)
	if err != nil {
		return nil, err
	}
	r := s.store.Repo(ctx)
	rows, err := r.ListQuizzes(owner, q, at, id, limit+1)
	if err != nil {
		return nil, err
	}
	page := &QuizPage{}
	if len(rows) > limit {
		rows = rows[:limit]
		last := rows[limit-1]
		page.NextCursor = encodeCursor(last.UpdatedAt, last.ID)
	}
	if page.Items, err = quizCards(r, rows); err != nil {
		return nil, err
	}
	if page.ShareAllowed, err = r.OwnerShares(owner, s.clock.Now()); err != nil {
		return nil, err
	}
	if q == "" && cursor == "" {
		if page.Resume, err = resumeCard(r, owner); err != nil {
			return nil, err
		}
	}
	return page, nil
}

func resumeCard(r *repository.Repo, owner uuid.UUID) (*ResumeCard, error) {
	g, err := r.LatestOpenQuizGame(owner)
	if err != nil || g == nil {
		return nil, err
	}
	row, err := r.FindQuizRow(g.QuizID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	cards, err := quizCards(r, []repository.QuizListRow{*row})
	if err != nil {
		return nil, err
	}
	return &ResumeCard{Card: cards[0], Game: *g}, nil
}

// GetQuiz quiz'i sayılarıyla döner.
func (s *Studio) GetQuiz(ctx context.Context, id uuid.UUID) (*QuizResult, error) {
	return loadQuizResult(s.store.Repo(ctx), id, s.clock.Now())
}

// CreateQuiz quiz'i oluşturur.
func (s *Studio) CreateQuiz(ctx context.Context, owner uuid.UUID, in QuizInput) (*QuizResult, error) {
	var out *QuizResult
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		q, err := buildQuiz(owner, in, s.clock.Now())
		if err != nil {
			return err
		}
		if err := insertQuiz(r, q); err != nil {
			return err
		}
		out, err = loadQuizResult(r, q.ID, s.clock.Now())
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// insertQuiz tema ve kapağı denetleyip quiz satırını yazar (CreateQuiz ve yedekten yükleme).
func insertQuiz(r *repository.Repo, q *models.Quiz) error {
	if q.ThemeID != nil {
		if err := themeMustExist(r, q.OwnerID, *q.ThemeID); err != nil {
			return err
		}
	}
	if err := checkAssets(r, q.OwnerID, assetCheck{q.CoverAssetID, "image"}); err != nil {
		return err
	}
	if err := r.CreateQuiz(q); err != nil {
		if repository.IsForeignKeyViolation(err) {
			return ErrValidation // tema/kapak kontrol ile yazım arasında silindi
		}
		return fmt.Errorf("create quiz: %w", err)
	}
	return nil
}

// buildQuiz metin, dil ve mod alanlarını doğrular; tema ve kapak insertQuiz'de denetlenir.
func buildQuiz(owner uuid.UUID, in QuizInput, now time.Time) (*models.Quiz, error) {
	locales, err := validateLocales(in.ContentLocales, in.DefaultLocale)
	if err != nil {
		return nil, err
	}
	title, err := normalizeText(in.Title, ruleTitle, locales, in.DefaultLocale)
	if err != nil {
		return nil, err
	}
	desc, err := normalizeText(in.Description, ruleDescription, locales, in.DefaultLocale)
	if err != nil {
		return nil, err
	}
	mode := in.AnswerMode
	if mode == "" {
		mode = models.ModePlayers
	}
	if !validAnswerMode(mode) {
		return nil, ErrValidation
	}
	players := true
	if in.PlayersEnabled != nil {
		players = *in.PlayersEnabled
	}
	grandFinal := in.GrandFinal == nil || *in.GrandFinal
	return &models.Quiz{ID: uuid.New(), OwnerID: owner, Title: title, Description: desc, ContentLocales: locales, DefaultLocale: in.DefaultLocale,
		AnswerMode: mode, PlayersEnabled: players, OptionsWithTimer: in.OptionsWithTimer, GrandFinal: grandFinal, ThemeID: in.ThemeID, CoverAssetID: in.CoverAssetID,
		CreatedAt: now, UpdatedAt: now}, nil
}

// PatchQuiz quiz'i kısmen günceller. Açık oyun engel değildir (oyun kendi kopyasını oynatır).
func (s *Studio) PatchQuiz(ctx context.Context, id uuid.UUID, in QuizPatch) (*QuizResult, error) {
	var out *QuizResult
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		q, err := r.LockQuiz(id)
		if err != nil {
			return mapRepoErr(err)
		}
		locales := q.ContentLocales
		def := q.DefaultLocale
		if in.DefaultLocale != nil {
			def = *in.DefaultLocale
		}
		if in.ContentLocales != nil || in.DefaultLocale != nil {
			cl := []string(q.ContentLocales)
			if in.ContentLocales != nil {
				cl = *in.ContentLocales
			}
			if locales, err = validateLocales(cl, def); err != nil {
				return err
			}
		}
		fields := map[string]any{"updated_at": s.clock.Now(), "content_locales": locales, "default_locale": def}
		if in.AnswerMode != nil {
			if !validAnswerMode(*in.AnswerMode) {
				return ErrValidation
			}
			fields["answer_mode"] = *in.AnswerMode
		}
		if in.Title != nil {
			t, err := normalizeText(*in.Title, ruleTitle, locales, def)
			if err != nil {
				return err
			}
			fields["title"] = t
		}
		if in.Description != nil {
			d, err := normalizeText(*in.Description, ruleDescription, locales, def)
			if err != nil {
				return err
			}
			fields["description"] = d
		}
		if in.PlayersEnabled != nil {
			fields["players_enabled"] = *in.PlayersEnabled
		}
		if in.OptionsWithTimer != nil {
			fields["options_with_timer"] = *in.OptionsWithTimer
		}
		if in.GrandFinal != nil {
			fields["grand_final"] = *in.GrandFinal
		}
		if in.ThemeID.Set {
			if in.ThemeID.Val != nil {
				if err := themeMustExist(r, q.OwnerID, *in.ThemeID.Val); err != nil {
					return err
				}
			}
			fields["theme_id"] = in.ThemeID.Val
		}
		if in.CoverAssetID.Set {
			if err := checkAssets(r, q.OwnerID, assetCheck{in.CoverAssetID.Val, "image"}); err != nil {
				return err
			}
			fields["cover_asset_id"] = in.CoverAssetID.Val
		}
		if err := r.UpdateQuiz(id, fields); err != nil {
			if repository.IsForeignKeyViolation(err) {
				return ErrValidation
			}
			return fmt.Errorf("update quiz: %w", err)
		}
		out, err = loadQuizResult(r, id, s.clock.Now())
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// DeleteQuiz quiz'i tüm oyunlarıyla siler (PC §3.3, §3.19): açık oyun yokken ve onay başlığı
// varsayılan dildeki başlıkla eşleşirse.
func (s *Studio) DeleteQuiz(ctx context.Context, id uuid.UUID, confirmTitle string) error {
	return s.deleteSource(ctx, id, func(r *repository.Repo) (uuid.UUID, error) {
		q, err := r.LockQuiz(id)
		if err != nil {
			return uuid.Nil, mapRepoErr(err)
		}
		return q.OwnerID, checkQuizDelete(r, q, confirmTitle)
	}, (*repository.Repo).PurgeQuiz)
}

// ConfirmTitle silme onayına yazılması gereken addır.
func ConfirmTitle(title models.LocalizedText, defaultLocale string) string {
	want, _ := title.Resolve(defaultLocale, defaultLocale)
	return want
}

// checkQuizDelete silmenin engellerini denetler; q kilitlidir.
func checkQuizDelete(r *repository.Repo, q *models.Quiz, confirmTitle string) error {
	if g, err := r.FindOpenGameOfQuiz(q.ID); err == nil {
		return &GameOpenError{GameID: g.ID}
	} else if !errors.Is(err, repository.ErrNotFound) {
		return err
	}
	if strings.TrimSpace(confirmTitle) != ConfirmTitle(q.Title, q.DefaultLocale) {
		return ErrConfirmationMismatch
	}
	refs, err := r.CompetitionsUsingQuiz(q.OwnerID, q.ID)
	if err != nil {
		return fmt.Errorf("find competitions using quiz: %w", err)
	}
	if len(refs) > 0 {
		return &QuizInCompetitionError{Competitions: refs}
	}
	return nil
}

// deleteSource quiz'i ya da yarışmayı oyunlarıyla siler. Açık demosu silmeye engel değildir ama önce düzgün kapatılır
// (süre sayacı durur, ekranlar koparılır); denetim bu yüzden iki kez çalışır. Demolar açan hesaptan bağımsız kapatılır ve
// kaynak kilitliyken yeniden aranır: arada açılan demo CASCADE ile habersiz gitmez. check kaynağın sahibini döner.
func (s *Studio) deleteSource(ctx context.Context, id uuid.UUID, check func(*repository.Repo) (uuid.UUID, error), purge func(*repository.Repo, uuid.UUID) error) error {
	var owner uuid.UUID
	err := s.store.InTx(ctx, func(r *repository.Repo) (err error) {
		owner, err = check(r)
		return err
	})
	if err != nil {
		return err
	}
	for {
		demos, err := s.store.Repo(ctx).ListSourceDemos(id)
		if err != nil {
			return err
		}
		for _, g := range demos {
			if err := s.deleteDemoGame(ctx, g, AdminActor(owner)); err != nil {
				return err
			}
		}
		err = s.store.InTx(ctx, func(r *repository.Repo) error {
			if _, err := check(r); err != nil {
				return err
			}
			if demos, err := r.ListSourceDemos(id); err != nil || len(demos) > 0 {
				return cmp.Or(err, errDemoOpened)
			}
			return mapRepoErr(purge(r, id))
		})
		if !errors.Is(err, errDemoOpened) {
			return err
		}
	}
}

// errDemoOpened demolar kapatıldıktan sonra yenisi açıldı; deleteSource baştan dener.
var errDemoOpened = errors.New("demo opened meanwhile")

// ---- oynanabilirlik

// Readiness kodları (PC §8.3).
const (
	ProblemNoStages           = "no_stages"
	ProblemStageEmpty         = "stage_empty"
	ProblemNoQuestions        = "no_questions"
	ProblemMissingDefaultText = "missing_default_text"
	ProblemNotEnoughTeams     = "not_enough_teams"
	WarningMissingTranslation = "missing_translation"
)

// ReadinessItem bir sorun ya da uyarıdır.
type ReadinessItem struct {
	Code    string    `json:"code"`
	RefType string    `json:"ref_type"`
	RefID   uuid.UUID `json:"ref_id"`
	Locale  string    `json:"locale,omitempty"`
}

// Readiness GET /quizzes/:id/readiness yanıtıdır.
type Readiness struct {
	Ready    bool            `json:"ready"`
	Problems []ReadinessItem `json:"problems"`
	Warnings []ReadinessItem `json:"warnings"`
}

// quizContent oynanabilirlik ve oyun kopyası için okunan quiz içeriğidir.
type quizContent struct {
	questions []models.Question
	options   map[uuid.UUID][]models.Option
}

func loadQuizContent(r *repository.Repo, quizID uuid.UUID) (*quizContent, error) {
	qs, err := r.ListQuizQuestions(quizID)
	if err != nil {
		return nil, err
	}
	ids := make([]uuid.UUID, len(qs))
	for i, q := range qs {
		ids[i] = q.ID
	}
	opts, err := r.ListOptionsByQuestions(ids)
	if err != nil {
		return nil, err
	}
	if err := r.LoadEntries(qs); err != nil {
		return nil, err
	}
	return &quizContent{questions: qs, options: opts}, nil
}

// readiness PC §3.3 oynanabilirliğini hesaplar. Zorunlu alanda varsayılan dil boşsa ya da isteğe
// bağlı alan doluyken varsayılan dil boşsa sorun; diğer içerik dili eksikse uyarıdır.
func readiness(q *models.Quiz, c *quizContent) *Readiness {
	out := &Readiness{Problems: []ReadinessItem{}, Warnings: []ReadinessItem{}}
	check := func(t models.LocalizedText, required bool, refType string, refID uuid.UUID) {
		if len(t) == 0 && !required {
			return
		}
		if strings.TrimSpace(t[q.DefaultLocale]) == "" {
			out.Problems = append(out.Problems, ReadinessItem{Code: ProblemMissingDefaultText, RefType: refType, RefID: refID})
			return
		}
		for _, l := range q.ContentLocales {
			if l != q.DefaultLocale && strings.TrimSpace(t[l]) == "" {
				out.Warnings = append(out.Warnings, ReadinessItem{Code: WarningMissingTranslation, RefType: refType, RefID: refID, Locale: l})
			}
		}
	}
	check(q.Title, true, "quiz", q.ID)
	check(q.Description, false, "quiz", q.ID)
	if len(c.questions) == 0 {
		out.Problems = append(out.Problems, ReadinessItem{Code: ProblemNoQuestions, RefType: "quiz", RefID: q.ID})
	}
	for _, qq := range c.questions {
		check(qq.Text, true, "question", qq.ID)
		check(qq.Passage, false, "question", qq.ID)
		check(qq.Explanation, false, "question", qq.ID)
		for _, o := range c.options[qq.ID] {
			check(o.Text, true, "option", o.ID)
		}
		for _, e := range qq.Entries {
			check(e.Text, true, "question", qq.ID)
		}
	}
	out.Ready = len(out.Problems) == 0
	return out
}

// Readiness hızlı oyun hazırlığını döner.
func (s *Studio) Readiness(ctx context.Context, quizID uuid.UUID) (*Readiness, error) {
	r := s.store.Repo(ctx)
	q, err := r.FindQuiz(quizID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	c, err := loadQuizContent(r, quizID)
	if err != nil {
		return nil, err
	}
	return readiness(q, c), nil
}

// ---- oyunlar (admin)

// ListGames quiz'in oyun geçmişini döner.
func (s *Studio) ListGames(ctx context.Context, quizID uuid.UUID) ([]repository.GameListRow, error) {
	r := s.store.Repo(ctx)
	if _, err := r.FindQuiz(quizID); err != nil {
		return nil, mapRepoErr(err)
	}
	return r.ListGameRows(models.Game{QuizID: &quizID})
}

const (
	homeOpenGames = 20
	homeResults   = 5
)

// AccountGames stüdyo anasayfası için hesabın açık oyunlarını ve son biten oyunlarını döner.
func (s *Studio) AccountGames(ctx context.Context, owner uuid.UUID) (open, finished []repository.GameListRow, err error) {
	r := s.store.Repo(ctx)
	if open, err = r.ListAccountGameRows(owner, models.GameOpen, homeOpenGames); err != nil {
		return nil, nil, err
	}
	finished, err = r.ListAccountGameRows(owner, models.GameFinished, homeResults)
	return open, finished, err
}

// GetGame oyunun etap/grup/açık oturum özetini döner.
func (s *Studio) GetGame(ctx context.Context, id uuid.UUID) (*Overview, error) {
	return s.game.GameOverview(ctx, id)
}

// FinishGame açık oyunu bitirir (`open` → `finished`; açık oturum varken 409 session_open).
func (s *Studio) FinishGame(ctx context.Context, id uuid.UUID) (*models.Game, error) {
	var out *models.Game
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		g, err := r.LockGame(id)
		if err != nil {
			return mapRepoErr(err)
		}
		if g.Status != models.GameOpen {
			return ErrInvalidStatus
		}
		if _, err := r.FindOpenSession(id); err == nil {
			return ErrSessionOpen
		} else if !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		if err := r.FinishGame(id, s.clock.Now()); err != nil {
			return fmt.Errorf("finish game: %w", err)
		}
		out, err = r.FindGame(id)
		return err
	})
	if err != nil {
		return nil, err
	}
	s.revoker.ContentChanged(id)
	return out, nil
}

// DeleteGame oyunu tüm verisiyle siler (PC §3.3, §3.19); açık oturumu varsa 409 session_open.
// Bağlı host, display ve oyuncu akışlarına commit sonrası `revoked` gider.
func (s *Studio) DeleteGame(ctx context.Context, id uuid.UUID, confirm string) error {
	var hosts, displays, teams []uuid.UUID
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		hosts, displays, teams = nil, nil, nil
		if _, err := r.LockGame(id); err != nil {
			return mapRepoErr(err)
		}
		if _, err := r.FindOpenSession(id); err == nil {
			return ErrSessionOpen
		} else if !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		if confirm != "DELETE" {
			return ErrConfirmationMismatch
		}
		hs, err := r.ListActiveHostSessions(id, s.clock.Now())
		if err != nil {
			return err
		}
		for _, h := range hs {
			hosts = append(hosts, h.ID)
		}
		ds, err := r.ListActiveDisplaySessions(id)
		if err != nil {
			return err
		}
		for _, d := range ds {
			displays = append(displays, d.ID)
		}
		ts, err := r.ListGameTeams(id)
		if err != nil {
			return err
		}
		for _, t := range ts {
			teams = append(teams, t.ID)
		}
		return mapRepoErr(r.PurgeGame(id))
	})
	if err != nil {
		return err
	}
	for _, h := range hosts {
		s.revoker.RevokeHostSession(h)
	}
	for _, d := range displays {
		s.revoker.RevokeDisplaySession(d)
	}
	for _, t := range teams {
		s.revoker.RevokeTeam(t)
	}
	return nil
}

// SessionSummary oturum listesi satırıdır (PC §8.3 GET /games/:id/sessions).
type SessionSummary = repository.SessionSummaryRow

// ListSessions oyunun oturumlarını döner (started_at azalan). Oyun yoksa ErrNotFound.
func (s *Studio) ListSessions(ctx context.Context, gameID uuid.UUID) ([]SessionSummary, error) {
	r := s.store.Repo(ctx)
	if _, err := r.FindGame(gameID); err != nil {
		return nil, mapRepoErr(err)
	}
	return r.ListSessionSummaries(gameID)
}

// CreateHostSession stüdyonun "Host paneline git" eylemidir (POST /games/:id/host-sessions).
func (s *Studio) CreateHostSession(ctx context.Context, gameID uuid.UUID, label string, cl Client) (*HostSessionResult, error) {
	return s.access.CreateHostSession(ctx, gameID, label, cl)
}

// ---- oyun açılışı

// Competition uçtan belirlenir, istemci katılım modu seçemez.
type OpenGameInput struct {
	Competition bool
	TeamIDs     []uuid.UUID `json:"team_ids"`
	HostLabel   string      `json:"host_label"`
	RequestID   uuid.UUID   `json:"request_id"`
	demo        bool        // canlı demo; yalnız StartDemo koyar
	demoOwner   *uuid.UUID  // başka hesabın quizinden açılan demoda açan hesap
}

// OpenGameResult açılan oyun ve (yalnız ilk yanıtta) host token'ıdır.
type OpenGameResult struct {
	Game          models.Game
	HostToken     *string
	HostExpiresAt *time.Time
	Replayed      bool
	Bots          []DemoBot // yalnız yarışma demosunda dolu
}

const pinInsertTries = 8

// OpenGame aynı request_id tekrarında host token üretmeden mevcut oyunu döner.
func (s *Studio) OpenGame(ctx context.Context, sourceID uuid.UUID, in OpenGameInput, cl Client) (*OpenGameResult, error) {
	if in.RequestID == uuid.Nil {
		return nil, ErrInvalidRequestID
	}
	if !in.Competition && in.TeamIDs != nil {
		return nil, ErrValidation
	}
	var lastErr error
	for try := 0; try < pinInsertTries; try++ {
		pin := ""
		if !in.Competition {
			p, err := GeneratePIN()
			if err != nil {
				return nil, err
			}
			pin = p
		}
		var res *OpenGameResult
		var sess *models.GameSession
		err := s.store.InTx(ctx, func(r *repository.Repo) error {
			var err error
			res, sess, err = s.openGameTx(r, sourceID, in, pin, cl)
			return err
		})
		if repository.IsUniqueViolation(err, models.ConstraintGamePIN) {
			lastErr = err
			continue
		}
		if err != nil {
			return nil, err
		}
		if sess != nil {
			s.game.notify.SessionChanged(sess.ID, sess.Rev)
		}
		return res, nil
	}
	return nil, fmt.Errorf("open game: no unique pin found: %w", lastErr)
}

func (s *Studio) openGameTx(r *repository.Repo, sourceID uuid.UUID, in OpenGameInput, pin string, cl Client) (*OpenGameResult, *models.GameSession, error) {
	var quiz *models.Quiz
	var competition *models.Competition
	var err error
	findOpen := r.FindOpenGameOfQuiz
	if in.Competition {
		competition, err = r.LockCompetition(sourceID)
		findOpen = r.FindOpenGameOfCompetition
	} else {
		quiz, err = r.LockQuiz(sourceID)
	}
	if err != nil {
		return nil, nil, mapRepoErr(err)
	}
	if tr, err := r.FindTransitionByActionRequest("create_session", in.RequestID); err == nil {
		prior, err := r.FindSession(tr.SessionID)
		if err != nil {
			return nil, nil, err
		}
		g, err := r.FindGame(prior.GameID)
		if err != nil {
			return nil, nil, err
		}
		priorSource := g.QuizID
		if in.Competition {
			priorSource = g.CompetitionID
		}
		if priorSource == nil || *priorSource != sourceID {
			return nil, nil, ErrRequestIDReused
		}
		return &OpenGameResult{Game: *g, Replayed: true}, nil, nil
	} else if !errors.Is(err, repository.ErrNotFound) {
		return nil, nil, err
	}
	if !in.demo {
		if g, err := findOpen(sourceID); err == nil {
			return nil, nil, &GameOpenError{GameID: g.ID}
		} else if !errors.Is(err, repository.ErrNotFound) {
			return nil, nil, err
		}
	}
	now := s.clock.Now()
	var owner uuid.UUID
	if competition != nil {
		owner = competition.OwnerID
	} else {
		owner = quiz.OwnerID
	}
	account, err := r.FindUserByID(owner)
	if err != nil {
		return nil, nil, fmt.Errorf("find owner: %w", err)
	}
	caps, err := loadCapabilities(r, account, now, 0) // medya kotası burada kullanılmaz
	if err != nil {
		return nil, nil, err
	}
	if in.demo { // demo hesabın sınırlarına takılmaz
		caps.OpenGames, caps.TeamsPerGame = nil, maxOpenTeams
	}
	var plan *gamePlan
	var teams []models.CompetitionTeam
	if competition != nil {
		plan, err = competitionPlan(r, competition, true)
		if err != nil {
			return nil, nil, err
		}
		if !plan.report.Ready {
			return nil, nil, ErrCompetitionNotReady
		}
		if in.demo { // fazla grup demoyu engellemez
			plan.teams = plan.teams[:min(len(plan.teams), maxTeamsPerStage)]
		}
		teams, err = pickTeams(plan.teams, in, caps.TeamsPerGame)
		if err != nil {
			return nil, nil, err
		}
	} else {
		plan, err = quickPlan(r, quiz)
		if err != nil {
			return nil, nil, err
		}
		if in.demoOwner != nil {
			if _, err := r.FindVisibleQuiz(sourceID, now); err != nil { // StartDemo'nun denetiminden sonra kaldırılmış olabilir
				return nil, nil, mapRepoErr(err)
			}
			if err := plan.dropPrivateThemes(r); err != nil {
				return nil, nil, err
			}
		}
	}
	// Hesap kilidi quiz kilitlerinden sonra alınır; ters sıra, aynı quiz'i açan istekle kilitlenmeye yol açar.
	if caps.OpenGames != nil {
		n, err := r.LockOpenGames(owner)
		if err != nil {
			return nil, nil, err
		}
		if n >= *caps.OpenGames {
			return nil, nil, ErrOpenGameLimit
		}
	}
	g := &plan.game
	g.IsDemo, g.DemoOwnerID, g.MaxTeams = in.demo, in.demoOwner, int16(caps.TeamsPerGame)
	g.ID, g.Status, g.StartedAt, g.CreatedAt, g.UpdatedAt = uuid.New(), models.GameOpen, now, now, now
	stages := plan.stages
	if pin != "" {
		g.PIN = &pin
	}
	if err := r.CreateGame(g); err != nil {
		if repository.IsUniqueViolation(err, models.ConstraintGameOpenPerQuiz) || repository.IsUniqueViolation(err, models.ConstraintGameOpenPerCompetition) {
			return nil, nil, ErrGameOpen
		}
		return nil, nil, err // PIN çakışması OpenGame'de yeniden denenir
	}
	var gqs []models.GameQuestion
	var gos []models.GameOption
	var ges []models.GameEntry
	copyQuestions := func(stageID *uuid.UUID, questions []models.Question, options map[uuid.UUID][]models.Option) error {
		for j, q := range questions {
			src := q.ID
			gq := models.GameQuestion{ID: uuid.New(), GameID: g.ID, StageID: stageID, Position: int16(j),
				SourceQuestionID: &src, Type: q.Type, Text: q.Text, Passage: q.Passage, Explanation: q.Explanation,
				TimeLimitSec: q.TimeLimitSec, Points: q.Points, AnswerMode: q.AnswerMode, AudioAssetID: q.AudioAssetID,
				ImageAssetID: q.ImageAssetID, ImageLayout: q.ImageLayout, TextSize: q.TextSize, Font: q.Font, VideoID: q.VideoID, VideoStartSec: q.VideoStartSec,
				VideoEndSec: q.VideoEndSec, VideoAutoplay: q.VideoAutoplay, AudioStartSec: q.AudioStartSec, AudioEndSec: q.AudioEndSec,
				AudioManual: q.AudioManual, CorrectValue: q.CorrectValue,
				ShuffleEntries: q.ShuffleEntries, LiveTally: q.LiveTally, CreatedAt: now}
			if g.QuizID != nil { // yarışmada tek görünüm: soru temaları yok sayılır (PC §3.3)
				gq.ThemeID = q.ThemeID
			}
			gqs = append(gqs, gq)
			for _, o := range options[q.ID] {
				gos = append(gos, models.GameOption{ID: uuid.New(), GameQuestionID: gq.ID, Position: o.Position, Text: o.Text,
					IsCorrect: o.IsCorrect, AudioAssetID: o.AudioAssetID, AudioStartSec: o.AudioStartSec, AudioEndSec: o.AudioEndSec, CreatedAt: now, UpdatedAt: now})
			}
			entries, err := copyEntries(gq.ID, q)
			if err != nil {
				return err
			}
			ges = append(ges, entries...)
		}
		return nil
	}
	for i := range stages {
		stages[i].ID, stages[i].GameID, stages[i].CreatedAt, stages[i].UpdatedAt = uuid.New(), g.ID, now, now
		if err := copyQuestions(&stages[i].ID, plan.questions[i], plan.options); err != nil {
			return nil, nil, err
		}
	}
	stageQuestions := len(gqs)
	if err := copyQuestions(nil, plan.pool, plan.poolOptions); err != nil { // eşitlik havuzu (PC §3.8)
		return nil, nil, err
	}
	gts := make([]models.GameTeam, len(teams))
	sts := make([]models.StageTeam, len(teams))
	for i, t := range teams {
		src := t.ID
		gts[i] = models.GameTeam{ID: uuid.New(), GameID: g.ID, CompetitionTeamID: &src, Name: t.Name, Color: t.Color, Shape: t.Shape,
			Fill: t.Fill, LogoAssetID: t.LogoAssetID, CreatedAt: now, UpdatedAt: now}
		sts[i] = models.StageTeam{ID: uuid.New(), StageID: stages[0].ID, TeamID: gts[i].ID, Position: int16(i),
			Status: models.StageTeamActive, Entry: models.EntryManual, CreatedAt: now, UpdatedAt: now}
	}
	if err := repository.CreateRows(r, stages); err != nil {
		return nil, nil, err
	}
	if err := repository.CreateRows(r, gqs); err != nil {
		return nil, nil, err
	}
	if err := repository.CreateRows(r, gos); err != nil {
		return nil, nil, err
	}
	if err := repository.CreateRows(r, ges); err != nil {
		return nil, nil, err
	}
	byQuestion := make(map[uuid.UUID]models.GameQuestion, stageQuestions)
	for _, gq := range gqs[:stageQuestions] {
		byQuestion[*gq.SourceQuestionID] = gq
	}
	var slides []models.GameSlide
	for i, src := range plan.slides {
		slides = append(slides, copyGameSlides(src, g.ID, stages[i].ID, byQuestion, now)...)
	}
	if g.QuizID == nil { // yarışmada tek görünüm: slayt temaları da yok sayılır
		for i := range slides {
			slides[i].ThemeID = nil
		}
	}
	if err := repository.CreateRows(r, slides); err != nil {
		return nil, nil, err
	}
	if err := repository.CreateRows(r, gts); err != nil {
		return nil, nil, err
	}
	if err := repository.CreateRows(r, sts); err != nil {
		return nil, nil, err
	}
	bots := []DemoBot{}
	if in.demo {
		for i := range gts {
			_, token, err := s.access.createDevice(r, &gts[i], "")
			if err != nil {
				return nil, nil, err
			}
			bots = append(bots, DemoBot{TeamID: gts[i].ID, Token: token})
		}
	}
	var evicted []uuid.UUID // yeni oyunda boş kalır
	host, err := openHostSessionTx(r, g.ID, nil, in.HostLabel, cl, now, &evicted)
	if err != nil {
		return nil, nil, err
	}
	sess, err := s.game.createSessionTx(r, g, stages[0].ID, in.RequestID, models.ActorSystem, &host.SessionID)
	if err != nil {
		return nil, nil, err
	}
	return &OpenGameResult{Game: *g, HostToken: &host.Token, HostExpiresAt: &host.ExpiresAt, Bots: bots}, sess, nil
}

// pickTeams hazır modda oyuna kopyalanacak hazır grupları seçer: team_ids yoksa hepsi (konum
// sırasıyla), varsa verilen sırayla. En az 2, ilk etapta en çok maxTeamsPerStage grup;
// limit hesabın yetkisidir ve bunu yalnız daraltır.
func pickTeams(all []models.CompetitionTeam, in OpenGameInput, limit int) ([]models.CompetitionTeam, error) {
	picked := all
	if in.TeamIDs != nil {
		if hasDuplicate(in.TeamIDs) {
			return nil, ErrValidation
		}
		byID := make(map[uuid.UUID]models.CompetitionTeam, len(all))
		for _, t := range all {
			byID[t.ID] = t
		}
		picked = make([]models.CompetitionTeam, 0, len(in.TeamIDs))
		for _, id := range in.TeamIDs {
			t, ok := byID[id]
			if !ok {
				return nil, ErrValidation
			}
			picked = append(picked, t)
		}
	}
	if len(picked) < 2 {
		return nil, ErrValidation
	}
	if len(picked) > maxTeamsPerStage {
		return nil, ErrStageTeamLimit
	}
	if len(picked) > limit {
		return nil, ErrPlanTeamLimit
	}
	return picked, nil
}
