package services

import (
	"context"
	"slices"
	"strings"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/google/uuid"
)

// gamePlan açılışta dondurulacak içeriği etap sırasıyla tutar.
type gamePlan struct {
	game      models.Game
	stages    []models.GameStage
	questions [][]models.Question
	options   map[uuid.UUID][]models.Option
	slides    [][]models.QuizSlide
	teams     []models.CompetitionTeam
	// pool eşitlik havuzu (PC §3.8): yarışmanın eşitlik quiz'inin soruları, oyun dillerine çözülmüş.
	pool        []models.Question
	poolOptions map[uuid.UUID][]models.Option
	report      Readiness
}

func quickPlan(r *repository.Repo, q *models.Quiz) (*gamePlan, error) {
	content, err := loadQuizContent(r, q.ID)
	if err != nil {
		return nil, err
	}
	if !readiness(q, content).Ready {
		return nil, ErrQuizNotReady
	}
	slides, err := r.ListQuizSlides(q.ID)
	if err != nil {
		return nil, err
	}
	return &gamePlan{
		game: models.Game{QuizID: &q.ID, JoinMode: models.JoinOpen, Title: q.Title,
			ContentLocales: q.ContentLocales, DefaultLocale: q.DefaultLocale, AnswerMode: q.AnswerMode,
			PlayersEnabled: q.PlayersEnabled, OptionsWithTimer: q.OptionsWithTimer, GrandFinal: q.GrandFinal, ThemeID: q.ThemeID},
		stages:    []models.GameStage{{Title: q.Title, ScoringRule: "fixed", Status: models.StagePending}},
		questions: [][]models.Question{content.questions}, options: content.options, slides: [][]models.QuizSlide{slides},
	}, nil
}

func (s *Studio) ListCompetitionGames(ctx context.Context, id uuid.UUID) ([]repository.GameListRow, error) {
	r := s.store.Repo(ctx)
	if _, err := r.FindCompetition(id); err != nil {
		return nil, mapRepoErr(err)
	}
	return r.ListGameRows(models.Game{CompetitionID: &id})
}

func (s *Studio) CompetitionReadiness(ctx context.Context, id uuid.UUID) (*Readiness, error) {
	r := s.store.Repo(ctx)
	c, err := r.FindCompetition(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	plan, err := competitionPlan(r, &c.Competition, false)
	if err != nil {
		return nil, err
	}
	return &plan.report, nil
}

func competitionPlan(r *repository.Repo, c *models.Competition, lock bool) (*gamePlan, error) {
	stages, err := r.CompetitionStages(c.ID)
	if err != nil {
		return nil, err
	}
	ids := make([]uuid.UUID, len(stages))
	for i, s := range stages {
		ids[i] = s.QuizID
	}
	lockIDs := ids
	if c.TiebreakQuizID != nil {
		lockIDs = append(slices.Clone(ids), *c.TiebreakQuizID) // aynı kimlik sorguda tekrar etmez (IN)
	}
	quizzes, err := r.StageQuizzes(c.OwnerID, lockIDs, lock)
	if err != nil {
		return nil, err
	}
	sources := make(map[uuid.UUID]models.Quiz)
	for _, q := range quizzes {
		sources[q.ID] = q
	}
	for _, id := range lockIDs {
		if _, ok := sources[id]; !ok {
			return nil, ErrNotFound
		}
	}
	teams, err := r.ListCompetitionTeams(c.ID)
	if err != nil {
		return nil, err
	}
	p := &gamePlan{game: models.Game{CompetitionID: &c.ID, JoinMode: models.JoinTeams, Title: c.Title,
		ContentLocales: c.ContentLocales, DefaultLocale: c.DefaultLocale, AnswerMode: c.AnswerMode,
		PlayersEnabled: c.PlayersEnabled, OptionsWithTimer: c.OptionsWithTimer, GrandFinal: c.GrandFinal, ThemeID: c.ThemeID},
		teams: teams, report: Readiness{Problems: []ReadinessItem{}, Warnings: []ReadinessItem{}}, slides: make([][]models.QuizSlide, len(stages))}
	if len(stages) == 0 {
		p.problem(ProblemNoStages, "competition", c.ID)
	}
	if len(teams) < 2 {
		p.problem(ProblemNotEnoughTeams, "competition", c.ID)
	}
	for _, team := range teams {
		if strings.TrimSpace(team.Name[c.DefaultLocale]) == "" {
			p.problem(ProblemMissingDefaultText, "team", team.ID)
		}
	}
	questions, slides, err := r.StageContent(ids)
	if err != nil {
		return nil, err
	}
	if err := r.LoadEntries(questions); err != nil {
		return nil, err
	}
	remaining := map[uuid.UUID][]models.Question{}
	questionIDs := make([]uuid.UUID, len(questions))
	for i, q := range questions {
		remaining[q.QuizID] = append(remaining[q.QuizID], q)
		questionIDs[i] = q.ID
	}
	p.options, err = r.ListOptionsByQuestions(questionIDs)
	if err != nil {
		return nil, err
	}
	p.sliceStages(stages, sources, remaining, slides)
	if c.TiebreakQuizID != nil {
		if err := p.loadPool(r, sources[*c.TiebreakQuizID]); err != nil {
			return nil, err
		}
	}
	p.report.Ready = len(p.report.Problems) == 0
	return p, nil
}

// Her quiz'in kalan soruları ayrı tutulur. Aynı quiz'e daha sonra dönülebilir.
func (p *gamePlan) sliceStages(stages []models.CompetitionStage, sources map[uuid.UUID]models.Quiz,
	remaining map[uuid.UUID][]models.Question, slides []models.QuizSlide) {
	first := map[uuid.UUID]int{}
	assigned := map[uuid.UUID]int{}
	for i, s := range stages {
		q := sources[s.QuizID]
		if _, ok := first[q.ID]; !ok {
			first[q.ID] = i
		}
		rest := remaining[q.ID]
		n := len(rest)
		if s.QuestionCount != nil {
			n = *s.QuestionCount
		}
		if n < 1 || n > len(rest) {
			p.problem(ProblemStageEmpty, "stage", s.ID)
			n = len(rest)
		}
		remaining[q.ID] = rest[n:]
		title := s.Title
		if len(title) == 0 {
			title = p.stageText(s.ID, q.DefaultLocale, q.Title, true)
		} else {
			title = p.stageText(s.ID, p.game.DefaultLocale, title, true)
		}
		p.stages = append(p.stages, models.GameStage{Position: s.Position, Title: title, AdvanceCount: s.AdvanceCount, CarryPoints: s.CarryPoints,
			AnswerMode: s.AnswerMode, ScoringRule: s.ScoringRule, Status: models.StagePending})
		for j := range rest[:n] {
			item := &rest[j]
			assigned[item.ID] = i
			item.Text = p.stageText(s.ID, q.DefaultLocale, item.Text, true)
			item.Passage = p.stageText(s.ID, q.DefaultLocale, item.Passage, false)
			item.Explanation = p.stageText(s.ID, q.DefaultLocale, item.Explanation, false)
			for k, opt := range p.options[item.ID] {
				p.options[item.ID][k].Text = p.stageText(s.ID, q.DefaultLocale, opt.Text, true)
			}
			for k, e := range item.Entries {
				item.Entries[k].Text = p.stageText(s.ID, q.DefaultLocale, e.Text, true)
			}
		}
		p.questions = append(p.questions, rest[:n])
	}
	// Başlangıç slaytları quiz'in ilk diliminde, diğerleri bağlı soruyla birlikte gösterilir.
	for _, slide := range slides {
		i := first[slide.QuizID]
		if slide.AfterQuestionID != nil {
			var ok bool
			i, ok = assigned[*slide.AfterQuestionID]
			if !ok {
				continue
			}
		}
		slide.Title = p.stageText(stages[i].ID, sources[slide.QuizID].DefaultLocale, slide.Title, false)
		p.slides[i] = append(p.slides[i], slide)
	}
}

// loadPool eşitlik quiz'inin sorularını ayrı bir şık haritasıyla yükler (quiz bir etapta da
// kullanılıyor olabilir). Eksik varsayılan metin quiz'e bağlı sorun olarak bildirilir.
func (p *gamePlan) loadPool(r *repository.Repo, q models.Quiz) error {
	content, err := loadQuizContent(r, q.ID)
	if err != nil {
		return err
	}
	// Oylama puansızdır, eşitlik çözemez (PC §3.8).
	p.pool = slices.DeleteFunc(content.questions, func(q models.Question) bool { return q.Type == questiontypes.Versus })
	p.poolOptions = content.options
	for i := range p.pool {
		item := &p.pool[i]
		item.Text = p.text("quiz", q.ID, q.DefaultLocale, item.Text, true)
		item.Passage = p.text("quiz", q.ID, q.DefaultLocale, item.Passage, false)
		item.Explanation = p.text("quiz", q.ID, q.DefaultLocale, item.Explanation, false)
		for k, opt := range p.poolOptions[item.ID] {
			p.poolOptions[item.ID][k].Text = p.text("quiz", q.ID, q.DefaultLocale, opt.Text, true)
		}
	}
	return nil
}

func (p *gamePlan) problem(code, kind string, id uuid.UUID) {
	item := ReadinessItem{Code: code, RefType: kind, RefID: id}
	if !slices.Contains(p.report.Problems, item) {
		p.report.Problems = append(p.report.Problems, item)
	}
}

// stageText kaynak metni değiştirmeden yalnızca oyun dillerini kopyalar.
func (p *gamePlan) stageText(stage uuid.UUID, def string, src models.LocalizedText, required bool) models.LocalizedText {
	return p.text("stage", stage, def, src, required)
}

func (p *gamePlan) text(kind string, ref uuid.UUID, def string, src models.LocalizedText, required bool) models.LocalizedText {
	if !required && len(src) == 0 {
		return nil
	}
	if strings.TrimSpace(src[def]) == "" {
		p.problem(ProblemMissingDefaultText, kind, ref)
		return nil
	}
	out := models.LocalizedText{}
	for _, locale := range p.game.ContentLocales {
		out[locale] = src[locale]
		if strings.TrimSpace(src[locale]) == "" {
			warning := ReadinessItem{Code: WarningMissingTranslation, RefType: kind, RefID: ref, Locale: locale}
			if !slices.Contains(p.report.Warnings, warning) {
				p.report.Warnings = append(p.report.Warnings, warning)
			}
			out[locale] = src[def]
		}
	}
	return out
}
