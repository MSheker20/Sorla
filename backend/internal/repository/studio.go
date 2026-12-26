package repository

import (
	"fmt"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Bu dosya stüdyo içerik CRUD'unun ve oyun açılış kopyasının sorgularıdır (PC §8.3–§8.5). İş kuralı içermez.

// ---- quiz

// QuizListRow liste satırıdır: quiz + soru sayısı, açık oyun ve son oynanma.
type QuizListRow struct {
	models.Quiz   `gorm:"embedded"`
	QuestionCount int
	OpenGameID    *uuid.UUID
	LastPlayedAt  *time.Time
	// CopyCount quiz'i Keşfet'ten kopyalayan farklı hesapların sayısıdır.
	CopyCount int
}

const quizCopyCount = `(SELECT count(DISTINCT qc.account_id) FROM quiz_copies qc WHERE qc.source_quiz_id = quizzes.id)`

const quizListSelect = `quizzes.*, ` + quizCopyCount + ` AS copy_count,
(SELECT count(*) FROM questions q WHERE q.quiz_id = quizzes.id) AS question_count,
(SELECT g.id FROM games g WHERE g.quiz_id = quizzes.id AND g.status = 'open' AND NOT g.is_demo) AS open_game_id,
(SELECT max(g.started_at) FROM games g WHERE g.quiz_id = quizzes.id AND NOT g.is_demo) AS last_played_at`

// ListQuizzes quiz'leri updated_at DESC, id DESC sırasıyla döner. search boş değilse başlığın
// herhangi bir dildeki değerinde büyük/küçük harf duyarsız arar. afterTime/afterID verilirse o
// (updated_at, id) çiftinden sonraki satırlar gelir (imleç).
func (r *Repo) ListQuizzes(owner uuid.UUID, search string, afterTime *time.Time, afterID *uuid.UUID, limit int) ([]QuizListRow, error) {
	q := r.db.Model(&models.Quiz{}).Select(quizListSelect).Where("quizzes.owner_id = ? AND NOT quizzes.is_demo", owner)
	if search != "" {
		q = q.Where("EXISTS (SELECT 1 FROM jsonb_each_text(quizzes.title) t WHERE t.value ILIKE ?)", likePattern(search))
	}
	if afterTime != nil && afterID != nil {
		q = q.Where("(quizzes.updated_at, quizzes.id) < (?, ?)", *afterTime, *afterID)
	}
	var out []QuizListRow
	if err := q.Order("quizzes.updated_at DESC, quizzes.id DESC").Limit(limit).Scan(&out).Error; err != nil {
		return nil, fmt.Errorf("list quizzes: %w", err)
	}
	return out, nil
}

// ListDemoQuizzes canlı demo quiz'lerini döner; owner ve before (oluşturma anı) verilirse süzer.
func (r *Repo) ListDemoQuizzes(owner *uuid.UUID, before *time.Time) ([]models.Quiz, error) {
	q := r.db.Where("is_demo")
	if owner != nil {
		q = q.Where("owner_id = ?", *owner)
	}
	if before != nil {
		q = q.Where("created_at < ?", *before)
	}
	var out []models.Quiz
	if err := q.Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list demo quizzes: %w", err)
	}
	return out, nil
}

// ListDemoGames canlı demo oyunlarını döner; owner ve before (başlangıç anı) verilirse süzer. Yerleşik quiz'in oyunu
// işaretsiz olsa da (0029'dan önceki sürüm açmıştır) demodur.
func (r *Repo) ListDemoGames(owner *uuid.UUID, before *time.Time) ([]models.Game, error) {
	q := r.db.Model(&models.Game{}).Select("games.*").
		Joins("LEFT JOIN quizzes ON quizzes.id = games.quiz_id LEFT JOIN competitions ON competitions.id = games.competition_id").
		Where("(games.is_demo OR quizzes.is_demo)")
	if owner != nil {
		q = q.Where("COALESCE(games.demo_owner_id, quizzes.owner_id, competitions.owner_id) = ?", *owner)
	}
	if before != nil {
		q = q.Where("games.started_at < ?", *before)
	}
	var out []models.Game
	if err := q.Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list demo games: %w", err)
	}
	return out, nil
}

// ListSourceDemos quiz'in ya da yarışmanın demo oyunlarını, açan hesaptan bağımsız döner (demo tanımı ListDemoGames ile aynı).
func (r *Repo) ListSourceDemos(source uuid.UUID) ([]models.Game, error) {
	var out []models.Game
	if err := r.db.Where("(is_demo OR quiz_id IN (SELECT id FROM quizzes WHERE is_demo)) AND (quiz_id = ? OR competition_id = ?)", source, source).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list source demos: %w", err)
	}
	return out, nil
}

// FindQuizRow tek quiz'i liste satırı alanlarıyla döner.
func (r *Repo) FindQuizRow(id uuid.UUID) (*QuizListRow, error) {
	var out []QuizListRow
	if err := r.db.Model(&models.Quiz{}).Select(quizListSelect).Where("quizzes.id = ?", id).Limit(1).Scan(&out).Error; err != nil {
		return nil, fmt.Errorf("find quiz row: %w", err)
	}
	if len(out) == 0 {
		return nil, ErrNotFound
	}
	return &out[0], nil
}

// OpenGameRow hesabın en son başlatılan açık quiz oyunudur. Question ekrandaki son sorunun sırasıdır (lobide 0).
type OpenGameRow struct {
	QuizID    uuid.UUID
	Question  int
	TeamCount int
}

// LatestOpenQuizGame hesabın en son başlatılan açık quiz oyununu döner; yoksa nil.
func (r *Repo) LatestOpenQuizGame(owner uuid.UUID) (*OpenGameRow, error) {
	var out []OpenGameRow
	err := r.db.Model(&models.Game{}).Select(`games.quiz_id,
COALESCE((SELECT sq.ordinal FROM game_sessions gs JOIN session_questions sq ON sq.id = gs.current_sq_id
  WHERE gs.game_id = games.id ORDER BY gs.started_at DESC LIMIT 1), 0) AS question,
(SELECT count(*) FROM stage_teams st JOIN game_stages s ON s.id = st.stage_id
  WHERE s.game_id = games.id AND st.status <> ?) AS team_count`, models.StageTeamWithdrawn).
		Joins("JOIN quizzes ON quizzes.id = games.quiz_id").
		Where("quizzes.owner_id = ? AND NOT games.is_demo AND games.status = ?", owner, models.GameOpen).
		Order("games.started_at DESC, games.id DESC").Limit(1).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("latest open game: %w", err)
	}
	if len(out) == 0 {
		return nil, nil
	}
	return &out[0], nil
}

// GameListRow oyun geçmişi satırıdır (PC §8.3 GET /quizzes/:id/games).
type GameListRow struct {
	models.Game `gorm:"embedded"`
	TeamCount   int
	StageCount  int
	WinnerName  models.LocalizedText `gorm:"type:jsonb"`
}

// ListGameRows quiz veya yarışmanın oyunlarını (canlı demo hariç) started_at azalan sırada (en çok 500) grup/etap sayısı ve
// (son etapta final_rank = 1 olan) kazanan adıyla döner.
func (r *Repo) ListGameRows(source models.Game) ([]GameListRow, error) {
	return gameRows(r.db.Where(&source).Where("NOT games.is_demo"), 500)
}

// ListAccountGameRows hesabın quiz ve yarışma oyunlarından verilen durumdakileri aynı biçimde döner.
func (r *Repo) ListAccountGameRows(owner uuid.UUID, status string, limit int) ([]GameListRow, error) {
	return gameRows(r.db.Where(`games.status = ? AND NOT games.is_demo AND (games.quiz_id IN (SELECT id FROM quizzes WHERE owner_id = ?)
  OR games.competition_id IN (SELECT id FROM competitions WHERE owner_id = ?))`, status, owner, owner), limit)
}

func gameRows(db *gorm.DB, limit int) ([]GameListRow, error) {
	var out []GameListRow
	err := db.Model(&models.Game{}).Select(`games.*,
(SELECT count(*) FROM game_teams t WHERE t.game_id = games.id) AS team_count,
(SELECT count(*) FROM game_stages s WHERE s.game_id = games.id) AS stage_count,
(SELECT t.name FROM stage_teams st JOIN game_stages s ON s.id = st.stage_id JOIN game_teams t ON t.id = st.team_id
  WHERE s.game_id = games.id AND st.final_rank = 1 ORDER BY s.position DESC, st.position LIMIT 1) AS winner_name`).
		Order("games.started_at DESC, games.id DESC").Limit(limit).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list games: %w", err)
	}
	return out, nil
}

// CreateQuiz quiz'i yazar.
func (r *Repo) CreateQuiz(q *models.Quiz) error { return r.db.Create(q).Error }

// FindQuiz quiz'i döner.
func (r *Repo) FindQuiz(id uuid.UUID) (*models.Quiz, error) {
	var q models.Quiz
	if err := r.db.Where("id = ?", id).Take(&q).Error; err != nil {
		return nil, notFound(err)
	}
	return &q, nil
}

// LockQuiz quiz satırını FOR NO KEY UPDATE ile kilitler (içerik düzenleme ve oyun açılışı
// serileştirmesi; kilit sırası quiz → oyun → etap → oturum, PC §4.4).
func (r *Repo) LockQuiz(id uuid.UUID) (*models.Quiz, error) {
	var q models.Quiz
	if err := r.db.Clauses(clause.Locking{Strength: "NO KEY UPDATE"}).Where("id = ?", id).Take(&q).Error; err != nil {
		return nil, notFound(err)
	}
	return &q, nil
}

// UpdateQuiz quiz alanlarını yazar.
func (r *Repo) UpdateQuiz(id uuid.UUID, fields map[string]any) error {
	return r.db.Model(&models.Quiz{}).Where("id = ?", id).Updates(fields).Error
}

// TouchQuiz içerik değişince updated_at'i ilerletir.
func (r *Repo) TouchQuiz(id uuid.UUID, now time.Time) error {
	return r.db.Model(&models.Quiz{}).Where("id = ?", id).Update("updated_at", now).Error
}

// FindOpenGameOfQuiz quiz'in açık oyununu döner (canlı demo sayılmaz).
func (r *Repo) FindOpenGameOfQuiz(quizID uuid.UUID) (*models.Game, error) {
	var g models.Game
	if err := r.db.Where("quiz_id = ? AND status = ? AND NOT is_demo", quizID, models.GameOpen).Take(&g).Error; err != nil {
		return nil, notFound(err)
	}
	return &g, nil
}

// LockOpenGames hesabın açık oyun sayısını döner (canlı demo sayılmaz) ve transaction bitene dek aynı hesabın
// eşzamanlı sayımlarını bekletir. NO KEY UPDATE: hesaba bağlı kayıt ekleyen işlemleri durdurmaz.
func (r *Repo) LockOpenGames(owner uuid.UUID) (int, error) {
	if err := r.db.Exec(`SELECT 1 FROM users WHERE id = ? FOR NO KEY UPDATE`, owner).Error; err != nil {
		return 0, fmt.Errorf("lock account: %w", err)
	}
	var n int
	if err := r.db.Raw(`SELECT count(*) FROM games g LEFT JOIN quizzes q ON q.id = g.quiz_id LEFT JOIN competitions c ON c.id = g.competition_id
WHERE g.status = ? AND NOT g.is_demo AND COALESCE(q.owner_id, c.owner_id) = ?`, models.GameOpen, owner).Scan(&n).Error; err != nil {
		return 0, fmt.Errorf("count open games: %w", err)
	}
	return n, nil
}

// CreateGame oyunu yazar (açık oyun/PIN çakışması IsUniqueViolation ile ayırt edilir).
func (r *Repo) CreateGame(g *models.Game) error { return r.db.Create(g).Error }

// CreateRows satırları toplu yazar (oyun kopyası).
func CreateRows[T any](r *Repo, rows []T) error {
	if len(rows) == 0 {
		return nil
	}
	if err := r.db.CreateInBatches(&rows, 500).Error; err != nil {
		return fmt.Errorf("create rows: %w", err)
	}
	return nil
}

// ListQuizQuestions quiz'in sorularını konum sırasıyla döner (≤ 200).
func (r *Repo) ListQuizQuestions(quizID uuid.UUID) ([]models.Question, error) {
	var out []models.Question
	if err := r.db.Where("quiz_id = ?", quizID).Order("position").Limit(1000).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list questions: %w", err)
	}
	return out, nil
}

// FirstQuestions verilen quiz'lerin yalnız ilk sorularını döner (kart çizimi için gereken sütunlar).
func (r *Repo) FirstQuestions(ids []uuid.UUID) ([]models.Question, error) {
	var out []models.Question
	if len(ids) == 0 {
		return out, nil
	}
	first := r.db.Model(&models.Question{}).Select("DISTINCT ON (quiz_id) id").Where("quiz_id IN ?", ids).Order("quiz_id, position")
	if err := r.db.Select("id, quiz_id, theme_id, text").Where("id IN (?)", first).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("first questions: %w", err)
	}
	return out, nil
}

// QuizSummaryRow quiz'in soru içeriğinden sayılan özetidir.
type QuizSummaryRow struct {
	QuizID     uuid.UUID
	Themes     int
	Incomplete int
}

// QuizSummaries farklı tema ve eksik soru sayılarını veritabanında sayar; soru içeriği belleğe alınmaz.
// Eksik koşulu services.readiness'in soru sorunlarıyla aynı olmalıdır. Sorusu olmayan quiz haritada yoktur.
func (r *Repo) QuizSummaries(ids []uuid.UUID) (map[uuid.UUID]QuizSummaryRow, error) {
	out := map[uuid.UUID]QuizSummaryRow{}
	if len(ids) == 0 {
		return out, nil
	}
	var rows []QuizSummaryRow
	err := r.db.Raw(`SELECT z.id AS quiz_id,
  count(DISTINCT coalesce(q.theme_id, z.theme_id, '00000000-0000-0000-0000-000000000000'::uuid)) AS themes,
  count(*) FILTER (WHERE coalesce(q.text ->> z.default_locale::text, '') !~ '\S'
    OR (jsonb_typeof(q.passage) = 'object' AND q.passage <> '{}' AND coalesce(q.passage ->> z.default_locale::text, '') !~ '\S')
    OR (jsonb_typeof(q.explanation) = 'object' AND q.explanation <> '{}' AND coalesce(q.explanation ->> z.default_locale::text, '') !~ '\S')
    OR EXISTS (SELECT 1 FROM options o WHERE o.question_id = q.id AND coalesce(o.text ->> z.default_locale::text, '') !~ '\S')
    OR EXISTS (SELECT 1 FROM question_entries e WHERE e.question_id = q.id AND coalesce(e.text ->> z.default_locale::text, '') !~ '\S')
  ) AS incomplete
FROM quizzes z JOIN questions q ON q.quiz_id = z.id WHERE z.id IN ? GROUP BY z.id`, ids).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("quiz summaries: %w", err)
	}
	for _, row := range rows {
		out[row.QuizID] = row
	}
	return out, nil
}

// CountQuizQuestions quiz'deki soru sayısını döner.
func (r *Repo) CountQuizQuestions(quizID uuid.UUID) (int64, error) {
	var n int64
	err := r.db.Model(&models.Question{}).Where("quiz_id = ?", quizID).Count(&n).Error
	return n, err
}

// FindQuestion soruyu döner.
func (r *Repo) FindQuestion(id uuid.UUID) (*models.Question, error) {
	var q models.Question
	if err := r.db.Where("id = ?", id).Take(&q).Error; err != nil {
		return nil, notFound(err)
	}
	return &q, nil
}

// ListCompetitionTeams yarışmanın hazır gruplarını konum sırasıyla döner.
func (r *Repo) ListCompetitionTeams(competitionID uuid.UUID) ([]models.CompetitionTeam, error) {
	var out []models.CompetitionTeam
	if err := r.db.Where("competition_id = ?", competitionID).Order("position").Limit(100).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list competition teams: %w", err)
	}
	return out, nil
}

// FindCompetitionTeam hazır grubu döner.
func (r *Repo) FindCompetitionTeam(id uuid.UUID) (*models.CompetitionTeam, error) {
	var t models.CompetitionTeam
	if err := r.db.Where("id = ?", id).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// MissingDefaultCount varsayılan dilde zorunlu metni boş olan kayıtların sayısıdır
// (quiz başlığı, soru metni, şık metni; PC §3.1).
func (r *Repo) MissingDefaultCount(quizID uuid.UUID, locale string) (int, error) {
	var n int
	err := r.db.Raw(`SELECT
 (SELECT count(*) FROM quizzes c WHERE c.id = ? AND coalesce(btrim(c.title ->> ?::text), '') = '')
+(SELECT count(*) FROM questions q WHERE q.quiz_id = ? AND coalesce(btrim(q.text ->> ?::text), '') = '')
+(SELECT count(*) FROM options o JOIN questions q ON q.id = o.question_id
    WHERE q.quiz_id = ? AND coalesce(btrim(o.text ->> ?::text), '') = '')
+(SELECT count(*) FROM question_entries e JOIN questions q ON q.id = e.question_id
    WHERE q.quiz_id = ? AND coalesce(btrim(e.text ->> ?::text), '') = '')`,
		quizID, locale, quizID, locale, quizID, locale, quizID, locale).Scan(&n).Error
	if err != nil {
		return 0, fmt.Errorf("missing default count: %w", err)
	}
	return n, nil
}

// ThemeExists tema owner'ın kendi teması ya da sistem teması mı (S42).
func (r *Repo) ThemeExists(owner, id uuid.UUID) (bool, error) {
	var n int64
	if err := r.db.Model(&models.Theme{}).Where("id = ? AND (owner_id IS NULL OR owner_id = ?)", id, owner).Count(&n).Error; err != nil {
		return false, fmt.Errorf("theme exists: %w", err)
	}
	return n > 0, nil
}

// ---- medya

// MediaKinds owner'ın kendi ya da sistem medyası olan kimliklerin türlerini döner; var olmayan ya
// da başka hesabın kimlikleri haritada yoktur (S42).
func (r *Repo) MediaKinds(owner uuid.UUID, ids []uuid.UUID) (map[uuid.UUID]string, error) {
	out := map[uuid.UUID]string{}
	if len(ids) == 0 {
		return out, nil
	}
	var rows []struct {
		ID   uuid.UUID
		Kind string
	}
	if err := r.db.Model(&models.MediaAsset{}).Select("id, kind").Where("id IN ? AND (owner_id IS NULL OR owner_id = ?)", ids, owner).Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("media kinds: %w", err)
	}
	for _, row := range rows {
		out[row.ID] = row.Kind
	}
	return out, nil
}

// ---- grup

// CreateCompetitionTeam hazır grubu yazar (join_code çakışması IsUniqueViolation ile ayırt edilir).
func (r *Repo) CreateCompetitionTeam(t *models.CompetitionTeam) error { return r.db.Create(t).Error }

// UpdateCompetitionTeam hazır grup alanlarını yazar.
func (r *Repo) UpdateCompetitionTeam(id uuid.UUID, fields map[string]any) error {
	return r.db.Model(&models.CompetitionTeam{}).Where("id = ?", id).Updates(fields).Error
}

// DeleteCompetitionTeam hazır grubu siler (oyun kopyalarının bağı SET NULL).
func (r *Repo) DeleteCompetitionTeam(id uuid.UUID) error {
	return r.db.Where("id = ?", id).Delete(&models.CompetitionTeam{}).Error
}

// NextCompetitionTeamPosition yarışmada sıradaki boş grup konumunu döner.
func (r *Repo) NextCompetitionTeamPosition(competitionID uuid.UUID) (int16, error) {
	var n int
	err := r.db.Raw(`SELECT COALESCE(MAX(position) + 1, 0) FROM competition_teams WHERE competition_id = ?`, competitionID).Scan(&n).Error
	return int16(n), err
}

// SetCompetitionTeamPositions hazır grupların konumlarını ids sırasına göre yazar (0'dan).
func (r *Repo) SetCompetitionTeamPositions(competitionID uuid.UUID, ids []uuid.UUID) error {
	if err := r.db.Exec(`UPDATE competition_teams SET position = -position - 1 WHERE competition_id = ?`, competitionID).Error; err != nil {
		return fmt.Errorf("team positions phase 1: %w", err)
	}
	return r.writePositions("competition_teams", ids)
}

// CreateGameTeam oyun grubunu yazar (ad çakışması IsUniqueViolation ile ayırt edilir).
func (r *Repo) CreateGameTeam(t *models.GameTeam) error { return r.db.Create(t).Error }

// CountGameTeams oyundaki grup sayısını döner.
func (r *Repo) CountGameTeams(gameID uuid.UUID) (int64, error) {
	var n int64
	err := r.db.Model(&models.GameTeam{}).Where("game_id = ?", gameID).Count(&n).Error
	return n, err
}

// DeleteGameTeam oyun grubunu siler (etap kayıtları ve cihazlar CASCADE).
func (r *Repo) DeleteGameTeam(id uuid.UUID) error {
	return r.db.Where("id = ?", id).Delete(&models.GameTeam{}).Error
}

// TeamHistoryCount grubun cevap, oy ve puan olayı kayıtlarının toplamını döner.
func (r *Repo) TeamHistoryCount(teamID uuid.UUID) (int64, error) {
	var n int64
	err := r.db.Raw(`SELECT (SELECT count(*) FROM answers WHERE team_id = ?) + (SELECT count(*) FROM score_events WHERE team_id = ?)
 + (SELECT count(*) FROM versus_votes WHERE team_id = ?)`,
		teamID, teamID, teamID).Scan(&n).Error
	return n, err
}

// ListTeamStageTeams grubun tüm etap kayıtlarını döner.
func (r *Repo) ListTeamStageTeams(teamID uuid.UUID) ([]models.StageTeam, error) {
	var out []models.StageTeam
	if err := r.db.Where("team_id = ?", teamID).Order("stage_id").Limit(100).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list team stage teams: %w", err)
	}
	return out, nil
}

// LockStages etap satırlarını kimlik sırasıyla FOR NO KEY UPDATE kilitler (ölü kilit önlemi).
func (r *Repo) LockStages(ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	var locked []uuid.UUID
	err := r.db.Model(&models.GameStage{}).Clauses(clause.Locking{Strength: "NO KEY UPDATE"}).
		Where("id IN ?", ids).Order("id").Pluck("id", &locked).Error
	if err != nil {
		return fmt.Errorf("lock stages: %w", err)
	}
	return nil
}

// ReplaceStageTeamPositions verilen etap kayıtlarını (stIDs[i] → positions[i]) yeni konumlara yazar.
// Verilmeyen satırların (ör. withdrawn) konumları korunur; çağıran çakışmayan konumlar seçer.
func (r *Repo) ReplaceStageTeamPositions(stageID uuid.UUID, stIDs []uuid.UUID, positions []int16) error {
	if len(stIDs) == 0 {
		return nil
	}
	if err := r.db.Exec(`UPDATE stage_teams SET position = -position - 1 WHERE id IN ?`, stIDs).Error; err != nil {
		return fmt.Errorf("stage team positions phase 1: %w", err)
	}
	var sb strings.Builder
	args := make([]any, 0, len(stIDs)*2+1)
	for i, id := range stIDs {
		if i > 0 {
			sb.WriteString(",")
		}
		sb.WriteString("(?::uuid, ?::smallint)")
		args = append(args, id, positions[i])
	}
	args = append(args, stageID)
	err := r.db.Exec(`UPDATE stage_teams SET position = v.pos FROM (VALUES `+sb.String()+`) AS v(id, pos)
WHERE stage_teams.id = v.id AND stage_teams.stage_id = ?`, args...).Error
	if err != nil {
		return fmt.Errorf("stage team positions phase 2: %w", err)
	}
	return nil
}

// InsertStageTeams etap kayıtlarını yazar.
func (r *Repo) InsertStageTeams(rows []models.StageTeam) error {
	if len(rows) == 0 {
		return nil
	}
	return r.db.Create(&rows).Error
}

// DeleteStageTeams verilen etap kayıtlarını siler.
func (r *Repo) DeleteStageTeams(ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	return r.db.Where("id IN ?", ids).Delete(&models.StageTeam{}).Error
}

// ---- soru

// ListOptionsByQuestions soruların şıklarını (soru, konum) sırasıyla toplu döner.
func (r *Repo) ListOptionsByQuestions(ids []uuid.UUID) (map[uuid.UUID][]models.Option, error) {
	out := map[uuid.UUID][]models.Option{}
	if len(ids) == 0 {
		return out, nil
	}
	var opts []models.Option
	if err := r.db.Where("question_id IN ?", ids).Order("question_id, position").Limit(6 * len(ids)).Find(&opts).Error; err != nil {
		return nil, fmt.Errorf("list options by questions: %w", err)
	}
	for _, o := range opts {
		out[o.QuestionID] = append(out[o.QuestionID], o)
	}
	return out, nil
}

// LockQuestion soru satırını FOR UPDATE ile kilitler.
func (r *Repo) LockQuestion(id uuid.UUID) (*models.Question, error) {
	var q models.Question
	if err := r.db.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", id).Take(&q).Error; err != nil {
		return nil, notFound(err)
	}
	return &q, nil
}

// CreateQuestion soruyu yazar.
func (r *Repo) CreateQuestion(q *models.Question) error { return r.db.Create(q).Error }

// UpdateQuestion soru alanlarını yazar.
func (r *Repo) UpdateQuestion(id uuid.UUID, fields map[string]any) error {
	return r.db.Model(&models.Question{}).Where("id = ?", id).Updates(fields).Error
}

// DeleteQuestion soruyu siler (şıklar CASCADE).
func (r *Repo) DeleteQuestion(id uuid.UUID) error {
	return r.db.Where("id = ?", id).Delete(&models.Question{}).Error
}

// NextQuestionPosition quiz'de sıradaki boş konumu döner.
func (r *Repo) NextQuestionPosition(quizID uuid.UUID) (int16, error) {
	var n int
	err := r.db.Raw(`SELECT COALESCE(MAX(position) + 1, 0) FROM questions WHERE quiz_id = ?`, quizID).Scan(&n).Error
	return int16(n), err
}

// ShiftQuestionsAfter verilen konumdan sonraki soruları bir kaydırır (araya ekleme).
func (r *Repo) ShiftQuestionsAfter(quizID uuid.UUID, pos int16) error {
	if err := r.db.Exec(`UPDATE questions SET position = -position - 2 WHERE quiz_id = ? AND position > ?`, quizID, pos).Error; err != nil {
		return fmt.Errorf("shift questions phase 1: %w", err)
	}
	return r.db.Exec(`UPDATE questions SET position = -position - 1 WHERE quiz_id = ? AND position < 0`, quizID).Error
}

// SetQuestionPositions quiz sorularının konumlarını ids sırasına göre yazar (0'dan).
func (r *Repo) SetQuestionPositions(quizID uuid.UUID, ids []uuid.UUID) error {
	if err := r.db.Exec(`UPDATE questions SET position = -position - 1 WHERE quiz_id = ?`, quizID).Error; err != nil {
		return fmt.Errorf("question positions phase 1: %w", err)
	}
	return r.writePositions("questions", ids)
}

// ReplaceOptions sorunun tüm şıklarını siler ve verilenleri yazar. Mevcut kimlikler ve
// created_at korunur; konum benzersiz indeksi ve 0–5 CHECK'i ara durum çakışmasına izin vermediği
// için güncelleme yerine silip aynı kimlikle yeniden yazılır.
func (r *Repo) ReplaceOptions(questionID uuid.UUID, opts []models.Option) error {
	if err := r.db.Where("question_id = ?", questionID).Delete(&models.Option{}).Error; err != nil {
		return fmt.Errorf("delete options: %w", err)
	}
	if len(opts) == 0 {
		return nil
	}
	if err := r.db.Create(&opts).Error; err != nil {
		return fmt.Errorf("insert options: %w", err)
	}
	return nil
}

// writePositions ids sırasıyla table.position = 0..n-1 yazar (faz 1'den sonra çağrılır).
func (r *Repo) writePositions(table string, ids []uuid.UUID) error {
	if len(ids) == 0 {
		return nil
	}
	var sb strings.Builder
	args := make([]any, 0, len(ids)*2)
	for i, id := range ids {
		if i > 0 {
			sb.WriteString(",")
		}
		sb.WriteString("(?::uuid, ?::smallint)")
		args = append(args, id, int16(i))
	}
	// table yalnızca bu dosyadaki sabit çağrılardan gelir (kullanıcı girdisi değil).
	err := r.db.Exec(`UPDATE `+table+` SET position = v.pos FROM (VALUES `+sb.String()+`) AS v(id, pos) WHERE `+table+`.id = v.id`, args...).Error
	if err != nil {
		return fmt.Errorf("write %s positions: %w", table, err)
	}
	return nil
}

// LockCompetitionTeam hazır grup satırını FOR UPDATE ile kilitler (kodla katılım ve kod döndürme serileşir).
func (r *Repo) LockCompetitionTeam(id uuid.UUID) (*models.CompetitionTeam, error) {
	var t models.CompetitionTeam
	if err := r.db.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", id).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// FindOpenGameByPIN PIN'i verilen açık oyunu döner (PIN yalnız açık oyunlarda doludur).
func (r *Repo) FindOpenGameByPIN(pin string) (*models.Game, error) {
	var g models.Game
	if err := r.db.Where("pin = ? AND status = ?", pin, models.GameOpen).Take(&g).Error; err != nil {
		return nil, notFound(err)
	}
	return &g, nil
}
