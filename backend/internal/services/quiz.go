package services

import (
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
	Title           models.LocalizedText `json:"title"`
	Description     models.LocalizedText `json:"description"`
	ContentLocales  []string             `json:"content_locales"`
	DefaultLocale   string               `json:"default_locale"`
	AnswerMode      string               `json:"answer_mode"`
	PlayersEnabled  *bool                `json:"players_enabled"`
	DefaultJoinMode string               `json:"default_join_mode"`
	ThemeID         *uuid.UUID           `json:"theme_id"`
	CoverAssetID    *uuid.UUID           `json:"cover_asset_id"`
}

// QuizPatch PATCH /quizzes/:id gövdesidir; gönderilmeyen alan değişmez.
type QuizPatch struct {
	Title           *models.LocalizedText `json:"title"`
	Description     *models.LocalizedText `json:"description"`
	ContentLocales  *[]string             `json:"content_locales"`
	DefaultLocale   *string               `json:"default_locale"`
	AnswerMode      *string               `json:"answer_mode"`
	PlayersEnabled  *bool                 `json:"players_enabled"`
	DefaultJoinMode *string               `json:"default_join_mode"`
	ThemeID         Opt[*uuid.UUID]       `json:"theme_id"`
	CoverAssetID    Opt[*uuid.UUID]       `json:"cover_asset_id"`
}

// QuizResult quiz liste satırı alanları ve varsayılan dilde eksik kayıt sayısıdır.
type QuizResult struct {
	Row                 repository.QuizListRow
	MissingDefaultCount int
}

// QuizPage liste sayfasıdır; NextCursor boşsa son sayfadır.
type QuizPage struct {
	Items      []repository.QuizListRow
	NextCursor string
}

func validJoinMode(m string) bool { return m == models.JoinOpen || m == models.JoinTeams }

func loadQuizResult(r *repository.Repo, id uuid.UUID) (*QuizResult, error) {
	row, err := r.FindQuizRow(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	n, err := r.MissingDefaultCount(id, row.DefaultLocale)
	if err != nil {
		return nil, err
	}
	return &QuizResult{Row: *row, MissingDefaultCount: n}, nil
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
	rows, err := s.store.Repo(ctx).ListQuizzes(owner, q, at, id, limit+1)
	if err != nil {
		return nil, err
	}
	page := &QuizPage{Items: rows}
	if len(rows) > limit {
		page.Items = rows[:limit]
		last := page.Items[limit-1]
		page.NextCursor = encodeCursor(last.UpdatedAt, last.ID)
	}
	return page, nil
}

// GetQuiz quiz'i sayılarıyla döner.
func (s *Studio) GetQuiz(ctx context.Context, id uuid.UUID) (*QuizResult, error) {
	return loadQuizResult(s.store.Repo(ctx), id)
}

// CreateQuiz quiz'i oluşturur.
func (s *Studio) CreateQuiz(ctx context.Context, owner uuid.UUID, in QuizInput) (*QuizResult, error) {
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
	join := in.DefaultJoinMode
	if join == "" {
		join = models.JoinOpen
	}
	if !validAnswerMode(mode) || !validJoinMode(join) {
		return nil, ErrValidation
	}
	players := true
	if in.PlayersEnabled != nil {
		players = *in.PlayersEnabled
	}
	now := s.clock.Now()
	q := &models.Quiz{ID: uuid.New(), OwnerID: owner, Title: title, Description: desc, ContentLocales: locales, DefaultLocale: in.DefaultLocale,
		AnswerMode: mode, PlayersEnabled: players, DefaultJoinMode: join, ThemeID: in.ThemeID, CoverAssetID: in.CoverAssetID,
		CreatedAt: now, UpdatedAt: now}
	var out *QuizResult
	err = s.store.InTx(ctx, func(r *repository.Repo) error {
		if in.ThemeID != nil {
			if err := themeMustExist(r, owner, *in.ThemeID); err != nil {
				return err
			}
		}
		if err := checkAssets(r, owner, assetCheck{in.CoverAssetID, "image"}); err != nil {
			return err
		}
		if err := r.CreateQuiz(q); err != nil {
			if repository.IsForeignKeyViolation(err) {
				return ErrValidation // tema/kapak kontrol ile yazım arasında silindi
			}
			return fmt.Errorf("create quiz: %w", err)
		}
		var err error
		out, err = loadQuizResult(r, q.ID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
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
		if in.DefaultJoinMode != nil {
			if !validJoinMode(*in.DefaultJoinMode) {
				return ErrValidation
			}
			fields["default_join_mode"] = *in.DefaultJoinMode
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
		out, err = loadQuizResult(r, id)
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
	return s.store.InTx(ctx, func(r *repository.Repo) error {
		q, err := r.LockQuiz(id)
		if err != nil {
			return mapRepoErr(err)
		}
		if g, err := r.FindOpenGameOfQuiz(id); err == nil {
			return &GameOpenError{GameID: g.ID}
		} else if !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		want, _ := q.Title.Resolve(q.DefaultLocale, q.DefaultLocale)
		if strings.TrimSpace(confirmTitle) != want {
			return ErrConfirmationMismatch
		}
		refs, err := r.CompetitionsUsingQuiz(q.OwnerID, id)
		if err != nil {
			return fmt.Errorf("find competitions using quiz: %w", err)
		}
		if len(refs) > 0 {
			return &QuizInCompetitionError{Competitions: refs}
		}
		return mapRepoErr(r.PurgeQuiz(id))
	})
}

// ---- oynanabilirlik

// Readiness kodları (PC §8.3).
const (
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
	teams     []models.QuizTeam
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
	teams, err := r.ListQuizTeams(quizID)
	if err != nil {
		return nil, err
	}
	return &quizContent{questions: qs, options: opts, teams: teams}, nil
}

// readiness PC §3.3 oynanabilirliğini hesaplar. Zorunlu alanda varsayılan dil boşsa ya da isteğe
// bağlı alan doluyken varsayılan dil boşsa sorun; diğer içerik dili eksikse uyarıdır.
func readiness(q *models.Quiz, c *quizContent, joinMode string) *Readiness {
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
	}
	if joinMode == models.JoinTeams {
		for _, t := range c.teams {
			check(t.Name, true, "team", t.ID)
		}
		if len(c.teams) < 2 {
			out.Problems = append(out.Problems, ReadinessItem{Code: ProblemNotEnoughTeams, RefType: "quiz", RefID: q.ID})
		}
	}
	out.Ready = len(out.Problems) == 0
	return out
}

// Readiness quiz'in verilen katılım modunda oynanabilirliğini döner (boş mod: quiz varsayılanı).
func (s *Studio) Readiness(ctx context.Context, quizID uuid.UUID, joinMode string) (*Readiness, error) {
	r := s.store.Repo(ctx)
	q, err := r.FindQuiz(quizID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if joinMode == "" {
		joinMode = q.DefaultJoinMode
	}
	if !validJoinMode(joinMode) {
		return nil, ErrValidation
	}
	c, err := loadQuizContent(r, quizID)
	if err != nil {
		return nil, err
	}
	return readiness(q, c, joinMode), nil
}

// ---- oyunlar (admin)

// ListGames quiz'in oyun geçmişini döner.
func (s *Studio) ListGames(ctx context.Context, quizID uuid.UUID) ([]repository.GameListRow, error) {
	r := s.store.Repo(ctx)
	if _, err := r.FindQuiz(quizID); err != nil {
		return nil, mapRepoErr(err)
	}
	return r.ListGameRows(quizID)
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

// StagePlan oyun açılışındaki bir etaptır (PC §3.5).
type StagePlan struct {
	Title         models.LocalizedText `json:"title"`
	QuestionCount int                  `json:"question_count"`
	AdvanceCount  *int                 `json:"advance_count"`
	CarryPoints   bool                 `json:"carry_points"`
	AnswerMode    *string              `json:"answer_mode"`
	ScoringRule   string               `json:"scoring_rule"`
}

// OpenGameInput POST /quizzes/:id/games gövdesidir.
type OpenGameInput struct {
	JoinMode  string      `json:"join_mode"`
	Stages    []StagePlan `json:"stages"`
	TeamIDs   []uuid.UUID `json:"team_ids"`
	HostLabel string      `json:"host_label"`
	RequestID uuid.UUID   `json:"request_id"`
}

// OpenGameResult açılan oyun ve (yalnız ilk yanıtta) host token'ıdır.
type OpenGameResult struct {
	Game          models.Game
	HostToken     *string
	HostExpiresAt *time.Time
	Replayed      bool
}

const pinInsertTries = 8

// OpenGame quiz'den yeni oyun açar (PC §3.3): tek transaction'da quiz kilitlenir, oyun, etaplar,
// soru/şık kopyaları ve (hazır modda) grup kopyaları yazılır, ilk etabın oturumu `lobby` açılır ve
// isteyen cihaz için host oturumu üretilir. Aynı request_id tekrarında aynı oyun döner (token yok).
func (s *Studio) OpenGame(ctx context.Context, quizID uuid.UUID, in OpenGameInput, cl Client) (*OpenGameResult, error) {
	if in.RequestID == uuid.Nil {
		return nil, ErrInvalidRequestID
	}
	if !validJoinMode(in.JoinMode) {
		return nil, ErrValidation
	}
	var lastErr error
	for try := 0; try < pinInsertTries; try++ {
		pin := ""
		if in.JoinMode == models.JoinOpen {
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
			res, sess, err = s.openGameTx(r, quizID, in, pin, cl)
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

func (s *Studio) openGameTx(r *repository.Repo, quizID uuid.UUID, in OpenGameInput, pin string, cl Client) (*OpenGameResult, *models.GameSession, error) {
	quiz, err := r.LockQuiz(quizID) // kilit sırası: quiz → oyun → etap → oturum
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
		if g.QuizID == nil || *g.QuizID != quizID {
			return nil, nil, ErrRequestIDReused
		}
		return &OpenGameResult{Game: *g, Replayed: true}, nil, nil
	} else if !errors.Is(err, repository.ErrNotFound) {
		return nil, nil, err
	}
	if g, err := r.FindOpenGameOfQuiz(quizID); err == nil {
		return nil, nil, &GameOpenError{GameID: g.ID}
	} else if !errors.Is(err, repository.ErrNotFound) {
		return nil, nil, err
	}
	content, err := loadQuizContent(r, quizID)
	if err != nil {
		return nil, nil, err
	}
	if !readiness(quiz, content, in.JoinMode).Ready {
		return nil, nil, ErrQuizNotReady
	}
	stages, err := s.buildStages(quiz, in, len(content.questions))
	if err != nil {
		return nil, nil, err
	}
	teams, err := pickTeams(content.teams, in)
	if err != nil {
		return nil, nil, err
	}
	now := s.clock.Now()
	g := &models.Game{ID: uuid.New(), QuizID: &quizID, JoinMode: in.JoinMode, Status: models.GameOpen, Title: quiz.Title,
		ContentLocales: quiz.ContentLocales, DefaultLocale: quiz.DefaultLocale, AnswerMode: quiz.AnswerMode,
		PlayersEnabled: quiz.PlayersEnabled, ThemeID: quiz.ThemeID, StartedAt: now, CreatedAt: now, UpdatedAt: now}
	if pin != "" {
		g.PIN = &pin
	}
	if err := r.CreateGame(g); err != nil {
		if repository.IsUniqueViolation(err, models.ConstraintGameOpenPerQuiz) {
			return nil, nil, ErrGameOpen
		}
		return nil, nil, err // PIN çakışması OpenGame'de yeniden denenir
	}
	var gqs []models.GameQuestion
	var gos []models.GameOption
	next := 0
	for i := range stages {
		stages[i].ID, stages[i].GameID, stages[i].CreatedAt, stages[i].UpdatedAt = uuid.New(), g.ID, now, now
		n := in.stageQuestionCount(i, len(content.questions))
		for j, q := range content.questions[next : next+n] {
			src := q.ID
			gq := models.GameQuestion{ID: uuid.New(), GameID: g.ID, StageID: stages[i].ID, Position: int16(j),
				SourceQuestionID: &src, Type: q.Type, Text: q.Text, Passage: q.Passage, Explanation: q.Explanation,
				TimeLimitSec: q.TimeLimitSec, Points: q.Points, AnswerMode: q.AnswerMode, AudioAssetID: q.AudioAssetID,
				ImageAssetID: q.ImageAssetID, ImageLayout: q.ImageLayout, VideoID: q.VideoID, VideoStartSec: q.VideoStartSec,
				VideoEndSec: q.VideoEndSec, VideoAutoplay: q.VideoAutoplay, CorrectValue: q.CorrectValue, CreatedAt: now}
			gqs = append(gqs, gq)
			for _, o := range content.options[q.ID] {
				gos = append(gos, models.GameOption{ID: uuid.New(), GameQuestionID: gq.ID, Position: o.Position, Text: o.Text,
					IsCorrect: o.IsCorrect, AudioAssetID: o.AudioAssetID, CreatedAt: now, UpdatedAt: now})
			}
		}
		next += n
	}
	gts := make([]models.GameTeam, len(teams))
	sts := make([]models.StageTeam, len(teams))
	for i, t := range teams {
		src := t.ID
		gts[i] = models.GameTeam{ID: uuid.New(), GameID: g.ID, QuizTeamID: &src, Name: t.Name, Color: t.Color, Shape: t.Shape,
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
	slides, err := r.ListQuizSlides(quiz.ID)
	if err != nil {
		return nil, nil, err
	}
	byQuestion := make(map[uuid.UUID]models.GameQuestion, len(gqs))
	for _, gq := range gqs {
		byQuestion[*gq.SourceQuestionID] = gq
	}
	if err := repository.CreateRows(r, copyGameSlides(slides, g.ID, stages[0].ID, byQuestion, now)); err != nil {
		return nil, nil, err
	}
	if err := repository.CreateRows(r, gts); err != nil {
		return nil, nil, err
	}
	if err := repository.CreateRows(r, sts); err != nil {
		return nil, nil, err
	}
	var evicted []uuid.UUID // yeni oyunda boş kalır
	host, err := openHostSessionTx(r, g.ID, in.HostLabel, models.OriginAdmin, cl, now, &evicted)
	if err != nil {
		return nil, nil, err
	}
	sess, err := s.game.createSessionTx(r, g, stages[0].ID, in.RequestID, models.ActorSystem, &host.SessionID)
	if err != nil {
		return nil, nil, err
	}
	return &OpenGameResult{Game: *g, HostToken: &host.Token, HostExpiresAt: &host.ExpiresAt}, sess, nil
}

// stageQuestionCount i. etabın soru sayısıdır (plan yoksa tek etap tüm soruları alır).
func (in OpenGameInput) stageQuestionCount(i, total int) int {
	if len(in.Stages) == 0 {
		return total
	}
	return in.Stages[i].QuestionCount
}

// buildStages etap planını PC §3.5 kurallarıyla doğrular ve etap satırlarını üretir.
func (s *Studio) buildStages(quiz *models.Quiz, in OpenGameInput, total int) ([]models.GameStage, error) {
	if len(in.Stages) == 0 {
		return []models.GameStage{{Position: 0, Title: quiz.Title, ScoringRule: "fixed", Status: models.StagePending}}, nil
	}
	if in.JoinMode == models.JoinOpen {
		return nil, ErrStagesNotAllowed
	}
	if len(in.Stages) > maxStages {
		return nil, ErrStageLimit
	}
	out := make([]models.GameStage, len(in.Stages))
	sum := 0
	for i, p := range in.Stages {
		title, err := normalizeText(p.Title, ruleTitle, quiz.ContentLocales, quiz.DefaultLocale)
		if err != nil {
			return nil, err
		}
		if p.QuestionCount < 1 {
			return nil, ErrValidation
		}
		sum += p.QuestionCount
		if p.AnswerMode != nil && !validAnswerMode(*p.AnswerMode) {
			return nil, ErrValidation
		}
		rule := p.ScoringRule
		if rule == "" {
			rule = "fixed"
		}
		if _, ok := s.rules.Get(rule); !ok {
			return nil, ErrValidation
		}
		st := models.GameStage{Position: int16(i), Title: title, AnswerMode: p.AnswerMode, ScoringRule: rule, Status: models.StagePending}
		if p.AdvanceCount != nil {
			if i == len(in.Stages)-1 {
				return nil, ErrAdvanceWithoutNext
			}
			if *p.AdvanceCount < 1 || *p.AdvanceCount > maxTeamsPerStage {
				return nil, ErrValidation
			}
			n := int16(*p.AdvanceCount)
			st.AdvanceCount, st.CarryPoints = &n, p.CarryPoints
		}
		out[i] = st
	}
	if sum > total {
		return nil, ErrValidation
	}
	return out, nil
}

// pickTeams hazır modda oyuna kopyalanacak hazır grupları seçer: team_ids yoksa hepsi (konum
// sırasıyla), varsa verilen sırayla. En az 2, ilk etapta en çok 20 grup.
func pickTeams(all []models.QuizTeam, in OpenGameInput) ([]models.QuizTeam, error) {
	if in.JoinMode == models.JoinOpen {
		if len(in.TeamIDs) > 0 {
			return nil, ErrValidation
		}
		return nil, nil
	}
	picked := all
	if in.TeamIDs != nil {
		if hasDuplicate(in.TeamIDs) {
			return nil, ErrValidation
		}
		byID := make(map[uuid.UUID]models.QuizTeam, len(all))
		for _, t := range all {
			byID[t.ID] = t
		}
		picked = make([]models.QuizTeam, 0, len(in.TeamIDs))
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
	return picked, nil
}
