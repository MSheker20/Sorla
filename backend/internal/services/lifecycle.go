package services

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya yarışma yaşam döngüsüdür (PC §3.3, §8.3): readiness, ready/draft/finish/archive/unarchive
// ve kopyalama (prova). Açık oturumu iptal etme Game'dedir (AbortOpenSession).

// Readiness sorun ve uyarı kodları (kararlı snake_case; PC §8.3). Kalan kodlar mevcut servis
// hata kodlarını yeniden kullanır: not_enough_teams, option_count, exactly_one_correct_required.
const (
	ProblemNoStages                = "no_stages"
	ProblemStageNoQuestions        = "stage_no_questions"
	ProblemAdvanceWithoutNextStage = "advance_without_next_stage"
	ProblemMissingDefaultText      = "missing_default_text"
	WarnAdvanceCoversAllTeams      = "advance_count_covers_all_teams"
	WarnMissingTranslation         = "missing_translation"
	WarnHostPINNotSet              = "host_pin_not_set"
)

// Readiness ref_type değerleri.
const (
	RefCompetition = "competition"
	RefStage       = "stage"
	RefTeam        = "team"
	RefQuestion    = "question"
	RefOption      = "option"
)

// ReadinessIssue bir sorun ya da uyarıdır. Locale yalnızca missing_translation'da dolar.
type ReadinessIssue struct {
	Code    string
	RefType string
	RefID   uuid.UUID
	Locale  string
}

// Readiness yarışmanın `ready` olmaya uygunluk raporudur. Ready, sorun listesi boşken true'dur.
type Readiness struct {
	Ready    bool
	Problems []ReadinessIssue
	Warnings []ReadinessIssue
}

func hasText(t models.LocalizedText, locale string) bool { return strings.TrimSpace(t[locale]) != "" }

// computeReadiness yarışma içeriğini PC §3.3 kurallarıyla denetler. Sorgular toplu yapılır (N+1 yok).
func computeReadiness(r *repository.Repo, c *models.Competition) (*Readiness, error) {
	stages, err := r.ListStages(c.ID)
	if err != nil {
		return nil, err
	}
	questions, err := r.ListQuestionsByCompetition(c.ID)
	if err != nil {
		return nil, err
	}
	options, err := r.ListOptionsByCompetition(c.ID)
	if err != nil {
		return nil, err
	}
	teams, err := r.ListCompetitionTeams(c.ID)
	if err != nil {
		return nil, err
	}
	sts, err := r.ListStageTeamsByCompetition(c.ID)
	if err != nil {
		return nil, err
	}

	rep := &Readiness{Problems: []ReadinessIssue{}, Warnings: []ReadinessIssue{}}
	problem := func(code, refType string, id uuid.UUID) {
		rep.Problems = append(rep.Problems, ReadinessIssue{Code: code, RefType: refType, RefID: id})
	}
	// text zorunlu metni denetler: varsayılan dil boşsa sorun, diğer içerik dillerinde boşsa uyarı.
	text := func(t models.LocalizedText, refType string, id uuid.UUID) {
		if !hasText(t, c.DefaultLocale) {
			problem(ProblemMissingDefaultText, refType, id)
			return
		}
		for _, l := range c.ContentLocales {
			if l != c.DefaultLocale && !hasText(t, l) {
				rep.Warnings = append(rep.Warnings, ReadinessIssue{Code: WarnMissingTranslation, RefType: refType, RefID: id, Locale: l})
			}
		}
	}

	text(c.Title, RefCompetition, c.ID)
	if len(stages) == 0 {
		problem(ProblemNoStages, RefCompetition, c.ID)
	}

	qCount := map[uuid.UUID]int{}
	for _, q := range questions {
		qCount[q.StageID]++
	}
	activeTeams := map[uuid.UUID]int{}
	for _, st := range sts {
		if st.Status == models.StageTeamActive {
			activeTeams[st.StageID]++
		}
	}
	for i, st := range stages {
		text(st.Title, RefStage, st.ID)
		if qCount[st.ID] == 0 {
			problem(ProblemStageNoQuestions, RefStage, st.ID)
		}
		if i == 0 && activeTeams[st.ID] < 2 {
			problem(ErrNotEnoughTeams.Code, RefStage, st.ID)
		}
		if st.AdvanceCount != nil {
			if i == len(stages)-1 {
				problem(ProblemAdvanceWithoutNextStage, RefStage, st.ID)
			} else if n := activeTeams[st.ID]; n > 0 && int(*st.AdvanceCount) >= n {
				rep.Warnings = append(rep.Warnings, ReadinessIssue{Code: WarnAdvanceCoversAllTeams, RefType: RefStage, RefID: st.ID})
			}
		}
	}

	optsByQ := map[uuid.UUID][]models.Option{}
	for _, o := range options {
		optsByQ[o.QuestionID] = append(optsByQ[o.QuestionID], o)
	}
	for _, q := range questions {
		text(q.Text, RefQuestion, q.ID)
		opts := optsByQ[q.ID]
		if len(opts) < 2 || len(opts) > 6 {
			problem(ErrOptionCount.Code, RefQuestion, q.ID)
		}
		correct := 0
		for _, o := range opts {
			if o.IsCorrect {
				correct++
			}
			text(o.Text, RefOption, o.ID)
		}
		if correct != 1 {
			problem(ErrExactlyOneCorrect.Code, RefQuestion, q.ID)
		}
	}
	for _, t := range teams {
		text(t.Name, RefTeam, t.ID)
	}
	if c.HostPINHash == nil {
		rep.Warnings = append(rep.Warnings, ReadinessIssue{Code: WarnHostPINNotSet, RefType: RefCompetition, RefID: c.ID})
	}
	rep.Ready = len(rep.Problems) == 0
	return rep, nil
}

// Readiness yarışmanın hazır olma raporunu döner (PC §8.3).
func (s *Studio) Readiness(ctx context.Context, id uuid.UUID) (*Readiness, error) {
	r := s.store.Repo(ctx)
	c, err := r.FindCompetition(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	return computeReadiness(r, c)
}

// transition yarışmayı kilitleyip check ile geçişi doğrular ve hedef duruma yazar.
func (s *Studio) transition(ctx context.Context, id uuid.UUID, to string, check func(r *repository.Repo, c *models.Competition) error) (*models.Competition, error) {
	var out *models.Competition
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		c, err := r.LockCompetition(id)
		if err != nil {
			return mapRepoErr(err)
		}
		if err := check(r, c); err != nil {
			return err
		}
		if err := r.SetCompetitionStatus(id, to, s.clock.Now()); err != nil {
			return fmt.Errorf("set competition status: %w", err)
		}
		out, err = r.FindCompetition(id)
		return mapRepoErr(err)
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// MarkReady draft → ready (PC §3.3). Readiness sorunu varsa 422 competition_not_ready.
func (s *Studio) MarkReady(ctx context.Context, id uuid.UUID) (*models.Competition, error) {
	return s.transition(ctx, id, models.CompetitionReady, func(r *repository.Repo, c *models.Competition) error {
		if c.Status != models.CompetitionDraft {
			return ErrInvalidStatus
		}
		rep, err := computeReadiness(r, c)
		if err != nil {
			return err
		}
		if !rep.Ready {
			return ErrCompetitionNotReady
		}
		return nil
	})
}

// MarkDraft ready → draft; oyun oturumu varsa 409 competition_has_sessions (PC §3.3).
func (s *Studio) MarkDraft(ctx context.Context, id uuid.UUID) (*models.Competition, error) {
	return s.transition(ctx, id, models.CompetitionDraft, func(r *repository.Repo, c *models.Competition) error {
		if c.Status == models.CompetitionDraft {
			return ErrInvalidStatus
		}
		n, err := r.CountSessionsByCompetition(c.ID)
		if err != nil {
			return err
		}
		if n > 0 {
			return ErrCompetitionHasSessions
		}
		if c.Status != models.CompetitionReady {
			return ErrInvalidStatus
		}
		return nil
	})
}

// Finish live → finished; açık oturum varsa 409 session_open (PC §3.3).
func (s *Studio) Finish(ctx context.Context, id uuid.UUID) (*models.Competition, error) {
	return s.transition(ctx, id, models.CompetitionFinished, func(r *repository.Repo, c *models.Competition) error {
		if c.Status != models.CompetitionLive {
			return ErrInvalidStatus
		}
		if _, err := r.FindOpenSession(id); err == nil {
			return ErrSessionOpen
		} else if !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		return nil
	})
}

// Archive finished → archived.
func (s *Studio) Archive(ctx context.Context, id uuid.UUID) (*models.Competition, error) {
	return s.transition(ctx, id, models.CompetitionArchived, func(_ *repository.Repo, c *models.Competition) error {
		if c.Status != models.CompetitionFinished {
			return ErrInvalidStatus
		}
		return nil
	})
}

// Unarchive archived → finished.
func (s *Studio) Unarchive(ctx context.Context, id uuid.UUID) (*models.Competition, error) {
	return s.transition(ctx, id, models.CompetitionFinished, func(_ *repository.Repo, c *models.Competition) error {
		if c.Status != models.CompetitionArchived {
			return ErrInvalidStatus
		}
		return nil
	})
}

// ---- kopyalama (prova)

// rehearsalSuffix içerik dilinin başlık eki (PC §3.3).
var rehearsalSuffix = map[string]string{"tr": " (prova)", "en": " (rehearsal)"}

// rehearsalTitle başlığa dile uygun eki ekler; sonuç 80 rune'u aşarsa baştaki metin kırpılır.
// Dolu olmayan dil atlanır.
func rehearsalTitle(t models.LocalizedText, locales []string) models.LocalizedText {
	out := models.LocalizedText{}
	for _, l := range locales {
		base := strings.TrimSpace(t[l])
		if base == "" {
			continue
		}
		suffix := rehearsalSuffix[l]
		if room := maxTitleRunes - utf8.RuneCountInString(suffix); utf8.RuneCountInString(base) > room {
			base = strings.TrimSpace(string([]rune(base)[:room]))
		}
		out[l] = base + suffix
	}
	return out
}

// CloneCompetition yarışmanın kopyasını `draft` olarak tek transaction'da yazar (PC §3.3, S24):
// etaplar, sorular, şıklar, gruplar (yeni join_code) ve manual etap-grup kayıtları kopyalanır;
// oturum, cevap, puan, host/display/cihaz kayıtları ve host PIN kopyalanmaz. Medya aynı kayıtlara
// referans verir. Kaynak yarışmanın durumu önemsizdir.
func (s *Studio) CloneCompetition(ctx context.Context, id, admin uuid.UUID) (*models.Competition, error) {
	var lastErr error
	for try := 0; try < joinCodeTries; try++ {
		var out *models.Competition
		err := s.store.InTx(ctx, func(r *repository.Repo) error {
			var err error
			out, err = s.cloneTx(r, id, admin)
			return err
		})
		if repository.IsUniqueViolation(err, "") {
			lastErr = err
			continue
		}
		if err != nil {
			return nil, err
		}
		return out, nil
	}
	return nil, fmt.Errorf("clone competition: no unique join code found: %w", lastErr)
}

func (s *Studio) cloneTx(r *repository.Repo, id, admin uuid.UUID) (*models.Competition, error) {
	src, err := r.LockCompetition(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	stages, err := r.ListStages(id)
	if err != nil {
		return nil, err
	}
	questions, err := r.ListQuestionsByCompetition(id)
	if err != nil {
		return nil, err
	}
	options, err := r.ListOptionsByCompetition(id)
	if err != nil {
		return nil, err
	}
	teams, err := r.ListCompetitionTeams(id)
	if err != nil {
		return nil, err
	}
	sts, err := r.ListStageTeamsByCompetition(id)
	if err != nil {
		return nil, err
	}

	now := s.clock.Now()
	comp := models.Competition{ID: uuid.New(), Title: rehearsalTitle(src.Title, src.ContentLocales), Description: src.Description,
		Status: models.CompetitionDraft, ContentLocales: src.ContentLocales, DefaultLocale: src.DefaultLocale,
		AnswerMode: src.AnswerMode, PlayersEnabled: src.PlayersEnabled, ThemeID: src.ThemeID, CreatedBy: &admin,
		CreatedAt: now, UpdatedAt: now}
	if err := r.CreateCompetition(&comp); err != nil {
		return nil, fmt.Errorf("clone competition row: %w", err)
	}

	stageMap := make(map[uuid.UUID]uuid.UUID, len(stages))
	newStages := make([]models.Stage, len(stages))
	for i, st := range stages {
		stageMap[st.ID] = uuid.New()
		newStages[i] = models.Stage{ID: stageMap[st.ID], CompetitionID: comp.ID, Position: st.Position, Title: st.Title,
			AnswerMode: st.AnswerMode, ScoringRule: st.ScoringRule, AdvanceCount: st.AdvanceCount, CarryPoints: st.CarryPoints,
			Status: models.StagePending, CreatedAt: now, UpdatedAt: now}
	}
	if err := r.CreateStages(newStages); err != nil {
		return nil, err
	}

	teamMap := make(map[uuid.UUID]uuid.UUID, len(teams))
	newTeams := make([]models.Team, len(teams))
	for i, t := range teams {
		code, err := GenerateJoinCode()
		if err != nil {
			return nil, err
		}
		teamMap[t.ID] = uuid.New()
		newTeams[i] = models.Team{ID: teamMap[t.ID], CompetitionID: comp.ID, Name: t.Name, Color: t.Color, Shape: t.Shape,
			Fill: t.Fill, LogoAssetID: t.LogoAssetID, JoinCode: code, JoinCodeRotatedAt: now, CreatedAt: now, UpdatedAt: now}
	}
	if err := r.CreateTeams(newTeams); err != nil {
		return nil, err
	}

	// Çekilmiş (withdrawn) kayıtlar kopyalanmaz: kopyada kadro oynanabilir olandır. Konumlar 0'dan sıkıştırılır.
	next := map[uuid.UUID]int16{}
	var newSTs []models.StageTeam
	for _, st := range sts {
		if st.Entry != models.EntryManual || st.Status == models.StageTeamWithdrawn {
			continue
		}
		newStage := stageMap[st.StageID]
		newSTs = append(newSTs, models.StageTeam{StageID: newStage, TeamID: teamMap[st.TeamID], Position: next[newStage],
			Status: models.StageTeamActive, Entry: models.EntryManual, CreatedAt: now, UpdatedAt: now})
		next[newStage]++
	}
	if err := r.InsertStageTeams(newSTs); err != nil {
		return nil, err
	}

	qMap := make(map[uuid.UUID]uuid.UUID, len(questions))
	newQs := make([]models.Question, len(questions))
	for i, q := range questions {
		qMap[q.ID] = uuid.New()
		newQs[i] = models.Question{ID: qMap[q.ID], StageID: stageMap[q.StageID], Position: q.Position, Type: q.Type, Text: q.Text,
			Passage: q.Passage, Explanation: q.Explanation, TimeLimitSec: q.TimeLimitSec, Points: q.Points, AnswerMode: q.AnswerMode,
			AudioAssetID: q.AudioAssetID, ImageAssetID: q.ImageAssetID, CreatedAt: now, UpdatedAt: now}
	}
	if err := r.CreateQuestions(newQs); err != nil {
		return nil, err
	}
	newOpts := make([]models.Option, len(options))
	for i, o := range options {
		newOpts[i] = models.Option{ID: uuid.New(), QuestionID: qMap[o.QuestionID], Position: o.Position, Text: o.Text,
			IsCorrect: o.IsCorrect, AudioAssetID: o.AudioAssetID, CreatedAt: now, UpdatedAt: now}
	}
	if err := r.CreateOptions(newOpts); err != nil {
		return nil, err
	}
	out, err := r.FindCompetition(comp.ID)
	return out, mapRepoErr(err)
}
