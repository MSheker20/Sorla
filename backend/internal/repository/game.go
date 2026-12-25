package repository

import (
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// sessionStateColumns oyun durumu yazımında güncellenen sütunlardır.
var sessionStateColumns = []string{
	"status", "version", "rev", "current_sq_id", "current_match_id", "current_slide_id", "content_locale", "players_enabled", "options_with_timer", "video_playing", "audio_playing", "audio_track", "zoom", "final_view", "scores_closed_at", "answers_open_at",
	"deadline_at", "paused_remaining_ms", "tie_resolution", "ended_at", "updated_at",
}

var sqColumns = []string{
	"status", "answer_mode", "points", "correct_option_id", "scoring_rule", "shown_at",
	"first_opened_at", "closed_at", "revealed_at", "scoring_generation",
}

// ---- game_sessions

// LockSession oturum satırını `SELECT … FOR UPDATE` ile kilitleyip okur (host geçişleri, PC §4.4).
func (r *Repo) LockSession(id uuid.UUID) (*models.GameSession, error) {
	var s models.GameSession
	err := r.db.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ?", id).Take(&s).Error
	if err != nil {
		return nil, notFound(err)
	}
	return &s, nil
}

// ShareSession oturum satırını `SELECT … FOR SHARE` ile okur (cevap yolu, PC §4.7 / E6).
func (r *Repo) ShareSession(id uuid.UUID) (*models.GameSession, error) {
	var s models.GameSession
	err := r.db.Clauses(clause.Locking{Strength: "SHARE"}).Where("id = ?", id).Take(&s).Error
	if err != nil {
		return nil, notFound(err)
	}
	return &s, nil
}

// FindSession kilitsiz okur.
func (r *Repo) FindSession(id uuid.UUID) (*models.GameSession, error) {
	var s models.GameSession
	if err := r.db.Where("id = ?", id).Take(&s).Error; err != nil {
		return nil, notFound(err)
	}
	return &s, nil
}

// FindOpenSession oyunun açık (finished/aborted olmayan) oturumunu döner.
func (r *Repo) FindOpenSession(gameID uuid.UUID) (*models.GameSession, error) {
	var s models.GameSession
	err := r.db.Where("game_id = ? AND status NOT IN ?", gameID,
		[]string{models.StatusFinished, models.StatusAborted}).Take(&s).Error
	if err != nil {
		return nil, notFound(err)
	}
	return &s, nil
}

// FindFinishedSession etabın kesinleşmiş oturumunu döner.
func (r *Repo) FindFinishedSession(stageID uuid.UUID) (*models.GameSession, error) {
	var s models.GameSession
	if err := r.db.Where("stage_id = ? AND status = ?", stageID, models.StatusFinished).Take(&s).Error; err != nil {
		return nil, notFound(err)
	}
	return &s, nil
}

// ListSessionIDsByStatus verilen durumdaki oturumların kimliklerini döner (açılış taraması).
func (r *Repo) ListSessionIDsByStatus(status string, limit int) ([]uuid.UUID, error) {
	var ids []uuid.UUID
	err := r.db.Model(&models.GameSession{}).Where("status = ?", status).
		Order("id").Limit(limit).Pluck("id", &ids).Error
	if err != nil {
		return nil, fmt.Errorf("list sessions by status: %w", err)
	}
	return ids, nil
}

// CreateSession oturum ekler.
func (r *Repo) CreateSession(s *models.GameSession) error {
	return r.db.Create(s).Error
}

// SaveSessionState durum sütunlarını struct'tan yazar (NULL değerler dahil).
func (r *Repo) SaveSessionState(s *models.GameSession) error {
	res := r.db.Model(&models.GameSession{}).Where("id = ?", s.ID).Select(sessionStateColumns).Updates(s)
	if res.Error != nil {
		return fmt.Errorf("save session state: %w", res.Error)
	}
	if res.RowsAffected != 1 {
		return ErrNotFound
	}
	return nil
}

// BumpSessionRev yalnızca rev'i atomik olarak 1 artırır ve yeni değeri döner (cevap yolu;
// host'un iyimser kilidi olan version'a dokunmaz).
func (r *Repo) BumpSessionRev(id uuid.UUID, now time.Time) (int64, error) {
	var v int64
	err := r.db.Raw(`UPDATE game_sessions SET rev = rev + 1, updated_at = ? WHERE id = ? RETURNING rev`, now, id).
		Scan(&v).Error
	if err != nil {
		return 0, fmt.Errorf("bump session rev: %w", err)
	}
	return v, nil
}

// ---- session_transitions

// FindTransitionByRequest oturumda request_id ile yazılmış geçişi döner.
func (r *Repo) FindTransitionByRequest(sessionID, requestID uuid.UUID) (*models.SessionTransition, error) {
	var t models.SessionTransition
	if err := r.db.Where("session_id = ? AND request_id = ?", sessionID, requestID).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// FindTransitionByActionRequest oturumdan bağımsız arar (create_session idempotency'si).
func (r *Repo) FindTransitionByActionRequest(action string, requestID uuid.UUID) (*models.SessionTransition, error) {
	var t models.SessionTransition
	if err := r.db.Where("action = ? AND request_id = ?", action, requestID).Take(&t).Error; err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// InsertTransition geçiş satırı ekler.
func (r *Repo) InsertTransition(t *models.SessionTransition) error {
	return r.db.Create(t).Error
}

// LastTransition oturumun son geçişini döner.
func (r *Repo) LastTransition(sessionID uuid.UUID) (*models.SessionTransition, error) {
	var t models.SessionTransition
	err := r.db.Where("session_id = ?", sessionID).Order("version_after DESC, created_at DESC").Take(&t).Error
	if err != nil {
		return nil, notFound(err)
	}
	return &t, nil
}

// SumExtensionSeconds bir pencerenin (soru ya da versus eşleşmesi) add_time + reopen ile kullanılan
// toplam ek süresini döner.
func (r *Repo) SumExtensionSeconds(sessionID, windowID uuid.UUID) (int, error) {
	var n int
	err := r.db.Raw(`SELECT COALESCE(SUM((params->>'seconds')::int), 0) FROM session_transitions
WHERE session_id = ? AND action IN ('add_time','reopen') AND COALESCE(params->>'match_id', params->>'sq_id') = ?`, sessionID, windowID.String()).
		Scan(&n).Error
	if err != nil {
		return 0, fmt.Errorf("sum extension seconds: %w", err)
	}
	return n, nil
}

// ---- session_questions

// FindSQ oturum sorusunu döner.
func (r *Repo) FindSQ(id uuid.UUID) (*models.SessionQuestion, error) {
	var sq models.SessionQuestion
	if err := r.db.Where("id = ?", id).Take(&sq).Error; err != nil {
		return nil, notFound(err)
	}
	return &sq, nil
}

// ListSQs oturumdaki tüm soruları ordinal sırasıyla döner.
func (r *Repo) ListSQs(sessionID uuid.UUID) ([]models.SessionQuestion, error) {
	var out []models.SessionQuestion
	err := r.db.Where("session_id = ?", sessionID).Order("ordinal").Limit(1000).Find(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list session questions: %w", err)
	}
	return out, nil
}

// ScoredSQ cevabı açılmış (sonradan iptal edilmiş olabilir) puanlı sorudur.
type ScoredSQ struct {
	Ordinal int
	Status  string
	ShownAt time.Time
}

// ListScoredSQs oturumda cevabı açılmış puanlı soruları gösterilme sırasıyla döner; oylama ve eşitlik turu girmez.
func (r *Repo) ListScoredSQs(sessionID uuid.UUID) ([]ScoredSQ, error) {
	var out []ScoredSQ
	err := r.db.Raw(`SELECT sq.ordinal, sq.status, sq.shown_at FROM session_questions sq JOIN game_questions q ON q.id = sq.game_question_id
WHERE sq.session_id = ? AND sq.revealed_at IS NOT NULL AND sq.status IN ('revealed', 'voided') AND sq.tiebreak_team_ids IS NULL AND q.type <> 'versus'
ORDER BY sq.shown_at, sq.ordinal`, sessionID).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list scored questions: %w", err)
	}
	return out, nil
}

// CreateSQ oturum sorusu ekler.
func (r *Repo) CreateSQ(sq *models.SessionQuestion) error {
	return r.db.Create(sq).Error
}

// SaveSQ değişebilir sütunları yazar.
func (r *Repo) SaveSQ(sq *models.SessionQuestion) error {
	res := r.db.Model(&models.SessionQuestion{}).Where("id = ?", sq.ID).Select(sqColumns).Updates(sq)
	if res.Error != nil {
		return fmt.Errorf("save session question: %w", res.Error)
	}
	if res.RowsAffected != 1 {
		return ErrNotFound
	}
	return nil
}

// ---- answers

// FindAnswerByRequest oturumda request_id ile kaydedilmiş cevabı döner.
func (r *Repo) FindAnswerByRequest(sessionID, requestID uuid.UUID) (*models.Answer, error) {
	var a models.Answer
	if err := r.db.Where("session_id = ? AND request_id = ?", sessionID, requestID).Take(&a).Error; err != nil {
		return nil, notFound(err)
	}
	return &a, nil
}

// FindValidAnswer grubun sorudaki geçerli (voided olmayan) cevabını döner.
func (r *Repo) FindValidAnswer(sqID, teamID uuid.UUID) (*models.Answer, error) {
	var a models.Answer
	err := r.db.Where("sq_id = ? AND team_id = ? AND voided_at IS NULL", sqID, teamID).Take(&a).Error
	if err != nil {
		return nil, notFound(err)
	}
	return &a, nil
}

// InsertAnswer cevabı `ON CONFLICT DO NOTHING` ile ekler. Herhangi bir benzersizlik
// çakışmasında (geçerli cevap ya da request_id) inserted=false döner; transaction bozulmaz.
func (r *Repo) InsertAnswer(a *models.Answer) (bool, error) {
	res := r.db.Clauses(clause.OnConflict{DoNothing: true}).Create(a)
	if res.Error != nil {
		return false, fmt.Errorf("insert answer: %w", res.Error)
	}
	return res.RowsAffected == 1, nil
}

// VoidValidAnswers sorudaki tüm geçerli cevapları geçersiz kılar.
func (r *Repo) VoidValidAnswers(sqID uuid.UUID, at time.Time, by *uuid.UUID, reason string) (int64, error) {
	res := r.db.Model(&models.Answer{}).Where("sq_id = ? AND voided_at IS NULL", sqID).
		Updates(map[string]any{"voided_at": at, "voided_by_host_session": by, "void_reason": reason})
	if res.Error != nil {
		return 0, fmt.Errorf("void answers: %w", res.Error)
	}
	return res.RowsAffected, nil
}

// VoidAnswer tek cevabı (henüz voided değilse) geçersiz kılar.
func (r *Repo) VoidAnswer(id uuid.UUID, at time.Time, by *uuid.UUID, reason string) (bool, error) {
	res := r.db.Model(&models.Answer{}).Where("id = ? AND voided_at IS NULL", id).
		Updates(map[string]any{"voided_at": at, "voided_by_host_session": by, "void_reason": reason})
	if res.Error != nil {
		return false, fmt.Errorf("void answer: %w", res.Error)
	}
	return res.RowsAffected == 1, nil
}

// ListValidAnswers sorunun geçerli cevaplarını döner.
func (r *Repo) ListValidAnswers(sqID uuid.UUID) ([]models.Answer, error) {
	var out []models.Answer
	err := r.db.Where("sq_id = ? AND voided_at IS NULL", sqID).Order("accepted_at, id").Find(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list valid answers: %w", err)
	}
	return out, nil
}

// CountValidAnswers sorudaki geçerli cevap sayısını döner (testler ve görünümler).
func (r *Repo) CountValidAnswers(sqID uuid.UUID) (int64, error) {
	var n int64
	err := r.db.Model(&models.Answer{}).Where("sq_id = ? AND voided_at IS NULL", sqID).Count(&n).Error
	return n, err
}

// ---- score_events (yalnızca ekleme ve okuma; güncelleme/silme metodu yoktur)

// InsertScoreEvent puan olayı ekler.
func (r *Repo) InsertScoreEvent(e *models.ScoreEvent) error {
	return r.db.Create(e).Error
}

// InsertScoreEventIfAbsent idempotency_key çakışırsa eklemez (carry_in).
func (r *Repo) InsertScoreEventIfAbsent(e *models.ScoreEvent) (bool, error) {
	res := r.db.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "idempotency_key"}}, DoNothing: true}).Create(e)
	if res.Error != nil {
		return false, fmt.Errorf("insert score event: %w", res.Error)
	}
	return res.RowsAffected == 1, nil
}

// FindScoreEvent olayı döner.
func (r *Repo) FindScoreEvent(id uuid.UUID) (*models.ScoreEvent, error) {
	var e models.ScoreEvent
	if err := r.db.Where("id = ?", id).Take(&e).Error; err != nil {
		return nil, notFound(err)
	}
	return &e, nil
}

// FindScoreEventByKey idempotency anahtarıyla olayı döner.
func (r *Repo) FindScoreEventByKey(key string) (*models.ScoreEvent, error) {
	var e models.ScoreEvent
	if err := r.db.Where("idempotency_key = ?", key).Take(&e).Error; err != nil {
		return nil, notFound(err)
	}
	return &e, nil
}

// FindReversalOf olayın geri alma kaydını döner.
func (r *Repo) FindReversalOf(eventID uuid.UUID) (*models.ScoreEvent, error) {
	var e models.ScoreEvent
	if err := r.db.Where("reverses_event_id = ?", eventID).Take(&e).Error; err != nil {
		return nil, notFound(err)
	}
	return &e, nil
}

// ListUnreversedAnswerEvents sorunun henüz geri alınmamış `answer` olaylarını döner.
func (r *Repo) ListUnreversedAnswerEvents(sqID uuid.UUID) ([]models.ScoreEvent, error) {
	var out []models.ScoreEvent
	err := r.db.Where(`sq_id = ? AND kind = ? AND NOT EXISTS
(SELECT 1 FROM score_events r WHERE r.reverses_event_id = score_events.id)`, sqID, models.ScoreKindAnswer).
		Order("seq").Find(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list unreversed answer events: %w", err)
	}
	return out, nil
}

// ListScoreEvents oturumun olaylarını seq sırasıyla döner.
func (r *Repo) ListScoreEvents(sessionID uuid.UUID, limit int) ([]models.ScoreEvent, error) {
	var out []models.ScoreEvent
	err := r.db.Where("session_id = ?", sessionID).Order("seq").Limit(limit).Find(&out).Error
	if err != nil {
		return nil, fmt.Errorf("list score events: %w", err)
	}
	return out, nil
}

type teamSum struct {
	TeamID uuid.UUID
	N      int
}

func toMap(rows []teamSum) map[uuid.UUID]int {
	m := make(map[uuid.UUID]int, len(rows))
	for _, x := range rows {
		m[x.TeamID] = x.N
	}
	return m
}

// StageTotals grup toplamlarını PC §6.5 formülüyle tek sorguda hesaplar: etap bazlı
// carry_in (ve onların geri alınması) + verilen oturumun olayları. Eşitlik turu sorusuna bağlı
// olaylar toplama girmez (PC §3.14).
func (r *Repo) StageTotals(stageID, sessionID uuid.UUID) (map[uuid.UUID]int, error) {
	var rows []teamSum
	err := r.db.Raw(`SELECT e.team_id, SUM(e.delta)::int AS n
FROM score_events e
LEFT JOIN score_events o ON o.id = e.reverses_event_id
LEFT JOIN session_questions sq ON sq.id = e.sq_id
WHERE e.stage_id = ? AND sq.tiebreak_team_ids IS NULL
  AND (e.kind = 'carry_in' OR (e.kind = 'reversal' AND o.kind = 'carry_in') OR e.session_id = ?)
GROUP BY e.team_id`, stageID, sessionID).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("stage totals: %w", err)
	}
	return toMap(rows), nil
}

// RaceDelta grubun yarışın bir karesindeki net puan değişimidir.
type RaceDelta struct {
	TeamID uuid.UUID
	Step   int
	N      int
}

// RaceDeltas StageTotals'ın before'dan önceki olaylarını, yazıldıkları ana göre karelere böler: Step,
// başlangıcı olayın anından sonra olmayan son karedir (1…); ilk kareden önceki her şey 0'dır.
func (r *Repo) RaceDeltas(stageID, sessionID uuid.UUID, starts []time.Time, before time.Time) ([]RaceDelta, error) {
	at := make(models.StringArray, len(starts))
	for i, t := range starts {
		at[i] = t.UTC().Format(time.RFC3339Nano)
	}
	var rows []RaceDelta
	err := r.db.Raw(`SELECT e.team_id, width_bucket(e.created_at, CAST(CAST(? AS text) AS timestamptz[])) AS step, SUM(e.delta)::int AS n
FROM score_events e
LEFT JOIN score_events o ON o.id = e.reverses_event_id
LEFT JOIN session_questions sq ON sq.id = e.sq_id
WHERE e.stage_id = ? AND sq.tiebreak_team_ids IS NULL AND e.created_at < ?
  AND (e.kind = 'carry_in' OR (e.kind = 'reversal' AND o.kind = 'carry_in') OR e.session_id = ?)
GROUP BY e.team_id, step`, at, stageID, before, sessionID).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("race deltas: %w", err)
	}
	return rows, nil
}

// answerIsCorrect `a` cevabının (soru `sq`, şık `o`) doğru sayılma koşulu.
const answerIsCorrect = `(o.is_correct OR (a.numeric_value IS NOT NULL AND (SELECT COALESCE(SUM(e.delta), 0) FROM score_events e
    WHERE e.sq_id = sq.id AND e.team_id = a.team_id AND e.kind IN ('answer', 'reversal')) > 0))`

// QuestionCorrect açılmış bir sorunun metni ve onu doğru bilen (çekilmemiş) grup sayısı.
type QuestionCorrect struct {
	Text    models.LocalizedText `gorm:"type:jsonb"`
	Correct int
}

// QuestionCorrectCounts oturumun açılmış sorularını (eşitlik turu hariç) sorulma sırasıyla döner.
func (r *Repo) QuestionCorrectCounts(sessionID uuid.UUID) ([]QuestionCorrect, error) {
	var rows []QuestionCorrect
	err := r.db.Raw(`SELECT gq.text, COUNT(a.id) FILTER (WHERE st.id IS NOT NULL AND `+answerIsCorrect+`)::int AS correct
FROM session_questions sq JOIN game_sessions s ON s.id = sq.session_id JOIN game_questions gq ON gq.id = sq.game_question_id
LEFT JOIN answers a ON a.sq_id = sq.id AND a.voided_at IS NULL
LEFT JOIN game_options o ON o.id = a.option_id
LEFT JOIN stage_teams st ON st.stage_id = s.stage_id AND st.team_id = a.team_id AND st.status <> 'withdrawn'
WHERE sq.session_id = ? AND sq.status = 'revealed' AND sq.tiebreak_team_ids IS NULL AND gq.type <> 'versus'
GROUP BY sq.id, gq.text ORDER BY sq.ordinal`, sessionID).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("question correct counts: %w", err)
	}
	return rows, nil
}

// CorrectCounts oturumda revealed (voided olmayan) sorulardaki doğru geçerli cevap sayılarını döner;
// değer tahmininde puan alan (en yakın) cevap doğru sayılır.
func (r *Repo) CorrectCounts(sessionID uuid.UUID) (map[uuid.UUID]int, error) {
	var rows []teamSum
	err := r.db.Raw(`SELECT a.team_id, COUNT(*)::int AS n
FROM answers a JOIN session_questions sq ON sq.id = a.sq_id
LEFT JOIN game_options o ON o.id = a.option_id
WHERE sq.session_id = ? AND sq.status = 'revealed' AND a.voided_at IS NULL AND sq.tiebreak_team_ids IS NULL
  AND `+answerIsCorrect+`
GROUP BY a.team_id`, sessionID).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("correct counts: %w", err)
	}
	return toMap(rows), nil
}

// TiebreakTotals oturumun eşitlik turu sorularına bağlı olayların grup toplamlarıdır (PC §6.6 3. anahtar).
func (r *Repo) TiebreakTotals(sessionID uuid.UUID) (map[uuid.UUID]int, error) {
	var rows []teamSum
	err := r.db.Raw(`SELECT e.team_id, SUM(e.delta)::int AS n
FROM score_events e JOIN session_questions sq ON sq.id = e.sq_id
WHERE sq.session_id = ? AND sq.tiebreak_team_ids IS NOT NULL
GROUP BY e.team_id`, sessionID).Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("tiebreak totals: %w", err)
	}
	return toMap(rows), nil
}

// QuestionDeltas sorudaki grup başına net puan değişimini döner.
func (r *Repo) QuestionDeltas(sqID uuid.UUID) (map[uuid.UUID]int, error) {
	var rows []teamSum
	err := r.db.Raw(`SELECT team_id, SUM(delta)::int AS n FROM score_events WHERE sq_id = ? GROUP BY team_id`, sqID).
		Scan(&rows).Error
	if err != nil {
		return nil, fmt.Errorf("question deltas: %w", err)
	}
	return toMap(rows), nil
}

// ---- oyun ve oyun içeriği (kopya)

// FindGame oyunu döner.
func (r *Repo) FindGame(id uuid.UUID) (*models.Game, error) {
	var g models.Game
	if err := r.db.Where("id = ?", id).Take(&g).Error; err != nil {
		return nil, notFound(err)
	}
	return &g, nil
}

// LockGame oyun satırını FOR NO KEY UPDATE ile kilitler. NO KEY UPDATE kilitleyicileri birbirini
// dışlar ama alt tablolara satır eklerken FK denetiminin aldığı KEY SHARE kilidiyle çakışmaz.
// Kilit sırası (PC §4.4): quiz → oyun → etap → oturum.
func (r *Repo) LockGame(id uuid.UUID) (*models.Game, error) {
	var g models.Game
	if err := r.db.Clauses(clause.Locking{Strength: "NO KEY UPDATE"}).Where("id = ?", id).Take(&g).Error; err != nil {
		return nil, notFound(err)
	}
	return &g, nil
}

// SetJoinClosed açık girişte yeni grup katılımını kapatır ya da açar.
func (r *Repo) SetJoinClosed(id uuid.UUID, closed bool, now time.Time) error {
	return r.db.Model(&models.Game{}).Where("id = ?", id).Updates(map[string]any{"join_closed": closed, "updated_at": now}).Error
}

// SetGrandFinal oyunun büyük final ayarını yazar.
func (r *Repo) SetGrandFinal(id uuid.UUID, on bool, now time.Time) error {
	return r.db.Model(&models.Game{}).Where("id = ?", id).Updates(map[string]any{"grand_final": on, "updated_at": now}).Error
}

// FinishGame oyunu bitirir ve PIN'i siler (PC §3.3). Hiç oynanmamış son etaplar oyunun kopyasından
// düşer: böylece oynanan son etap oyunun son etabı, sıralaması da oyunun sonucu olur.
func (r *Repo) FinishGame(id uuid.UUID, now time.Time) error {
	if err := r.db.Exec(`DELETE FROM game_stages g WHERE g.game_id = ? AND g.status = ?
		AND NOT EXISTS (SELECT 1 FROM game_sessions s WHERE s.stage_id = g.id)
		AND EXISTS (SELECT 1 FROM game_stages c WHERE c.game_id = g.game_id AND c.status = ? AND c.position < g.position)`,
		id, models.StagePending, models.StageCompleted).Error; err != nil {
		return err
	}
	return r.db.Model(&models.Game{}).Where("id = ? AND status = ?", id, models.GameOpen).
		Updates(map[string]any{"status": models.GameFinished, "pin": nil, "finished_at": now, "updated_at": now}).Error
}

// ListIdleOpenGames cutoff'tan beri oturumunda, ayarında ya da gruplarında değişiklik olmayan açık oyunlardır.
func (r *Repo) ListIdleOpenGames(cutoff time.Time) ([]uuid.UUID, error) {
	var ids []uuid.UUID
	err := r.db.Raw(`SELECT g.id FROM games g WHERE g.status = ? AND g.updated_at < ?
		AND NOT EXISTS (SELECT 1 FROM game_sessions s WHERE s.game_id = g.id AND s.updated_at >= ?)
		AND NOT EXISTS (SELECT 1 FROM game_teams t WHERE t.game_id = g.id AND t.created_at >= ?)
		ORDER BY g.updated_at`, models.GameOpen, cutoff, cutoff, cutoff).Scan(&ids).Error
	return ids, err
}

// FindStage etabı döner.
func (r *Repo) FindStage(id uuid.UUID) (*models.GameStage, error) {
	var s models.GameStage
	if err := r.db.Where("id = ?", id).Take(&s).Error; err != nil {
		return nil, notFound(err)
	}
	return &s, nil
}

// LockStage etap satırını FOR NO KEY UPDATE ile kilitler (PC §3.7). Çağıran önce oyunu kilitlemiş
// olmalıdır (kilit sırası, PC §4.4).
func (r *Repo) LockStage(id uuid.UUID) (*models.GameStage, error) {
	var s models.GameStage
	if err := r.db.Clauses(clause.Locking{Strength: "NO KEY UPDATE"}).Where("id = ?", id).Take(&s).Error; err != nil {
		return nil, notFound(err)
	}
	return &s, nil
}

// FindStageByPosition oyunda verilen konumdaki etabı döner.
func (r *Repo) FindStageByPosition(gameID uuid.UUID, position int16) (*models.GameStage, error) {
	var s models.GameStage
	if err := r.db.Where("game_id = ? AND position = ?", gameID, position).Take(&s).Error; err != nil {
		return nil, notFound(err)
	}
	return &s, nil
}

// ListStages oyunun etaplarını konum sırasıyla döner.
func (r *Repo) ListStages(gameID uuid.UUID) ([]models.GameStage, error) {
	var out []models.GameStage
	err := r.db.Where("game_id = ?", gameID).Order("position").Limit(100).Find(&out).Error
	return out, err
}

// ListGameTeams oyunun tüm gruplarını oluşturulma sırasıyla döner.
func (r *Repo) ListGameTeams(gameID uuid.UUID) ([]models.GameTeam, error) {
	var out []models.GameTeam
	err := r.db.Where("game_id = ?", gameID).Order("created_at, id").Find(&out).Error
	return out, err
}

// CountStages oyundaki etap sayısını döner.
func (r *Repo) CountStages(gameID uuid.UUID) (int64, error) {
	var n int64
	err := r.db.Model(&models.GameStage{}).Where("game_id = ?", gameID).Count(&n).Error
	return n, err
}

// UpdateStage etap alanlarını yazar.
func (r *Repo) UpdateStage(id uuid.UUID, fields map[string]any) error {
	return r.db.Model(&models.GameStage{}).Where("id = ?", id).Updates(fields).Error
}

// ListStageTeams etabın grup kayıtlarını (çekilmişler dahil) konum sırasıyla döner. Sayıyı katılım
// sınırlar (services maxOpenTeams, maxOpenStageRows); burada kesmek etkin grupları sessizce düşürürdü.
func (r *Repo) ListStageTeams(stageID uuid.UUID) ([]models.StageTeam, error) {
	var out []models.StageTeam
	if err := r.db.Where("stage_id = ?", stageID).Order("position").Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list stage teams: %w", err)
	}
	return out, nil
}

// FindStageTeam grubun etap kaydını döner.
func (r *Repo) FindStageTeam(stageID, teamID uuid.UUID) (*models.StageTeam, error) {
	var st models.StageTeam
	if err := r.db.Where("stage_id = ? AND team_id = ?", stageID, teamID).Take(&st).Error; err != nil {
		return nil, notFound(err)
	}
	return &st, nil
}

// UpdateStageTeam etap grup kaydının alanlarını yazar.
func (r *Repo) UpdateStageTeam(id uuid.UUID, fields map[string]any) error {
	return r.db.Model(&models.StageTeam{}).Where("id = ?", id).Updates(fields).Error
}

// AddStageTeamIfAbsent grubu etabın sonuna ekler; zaten varsa dokunmaz (PC §6.5).
func (r *Repo) AddStageTeamIfAbsent(stageID, teamID uuid.UUID, entry string, now time.Time) (bool, error) {
	res := r.db.Exec(`INSERT INTO stage_teams (stage_id, team_id, position, status, entry, created_at, updated_at)
SELECT ?, ?, COALESCE(MAX(position) + 1, 0), 'active', ?, ?, ? FROM stage_teams WHERE stage_id = ?
ON CONFLICT (stage_id, team_id) DO NOTHING`, stageID, teamID, entry, now, now, stageID)
	if res.Error != nil {
		return false, fmt.Errorf("add stage team: %w", res.Error)
	}
	return res.RowsAffected == 1, nil
}

// ListGameQuestions etabın soru kopyalarını konum sırasıyla döner.
func (r *Repo) ListGameQuestions(stageID uuid.UUID) ([]models.GameQuestion, error) {
	var out []models.GameQuestion
	if err := r.db.Where("stage_id = ?", stageID).Order("position").Limit(1000).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list game questions: %w", err)
	}
	return out, nil
}

// NextPoolQuestion oyunun eşitlik havuzundan, oyunun hiçbir oturumunda gösterilmemiş ilk soruyu
// döner (PC §3.8); yoksa ErrNotFound.
func (r *Repo) NextPoolQuestion(gameID uuid.UUID) (*models.GameQuestion, error) {
	var q models.GameQuestion
	if err := r.poolQuery(gameID).Order("position").Take(&q).Error; err != nil {
		return nil, notFound(err)
	}
	return &q, nil
}

// CountTiebreakSQs oturumdaki eşitlik turu sorusu sayısıdır (tur numarası).
func (r *Repo) CountTiebreakSQs(sessionID uuid.UUID) (int64, error) {
	var n int64
	err := r.db.Model(&models.SessionQuestion{}).Where("session_id = ? AND tiebreak_team_ids IS NOT NULL", sessionID).Count(&n).Error
	return n, err
}

// PoolLeft kullanılmamış havuz sorusu sayısıdır.
func (r *Repo) PoolLeft(gameID uuid.UUID) (int64, error) {
	var n int64
	err := r.poolQuery(gameID).Count(&n).Error
	return n, err
}

// HasPool oyunun eşitlik havuzu olup olmadığını döner.
func (r *Repo) HasPool(gameID uuid.UUID) (bool, error) {
	var n int64
	err := r.db.Model(&models.GameQuestion{}).Where("game_id = ? AND stage_id IS NULL", gameID).Limit(1).Count(&n).Error
	return n > 0, err
}

func (r *Repo) poolQuery(gameID uuid.UUID) *gorm.DB {
	return r.db.Model(&models.GameQuestion{}).Where(`game_id = ? AND stage_id IS NULL AND NOT EXISTS (
  SELECT 1 FROM session_questions sq WHERE sq.game_question_id = game_questions.id)`, gameID)
}

// CountGameQuestions etaptaki soru sayısını döner.
func (r *Repo) CountGameQuestions(stageID uuid.UUID) (int64, error) {
	var n int64
	err := r.db.Model(&models.GameQuestion{}).Where("stage_id = ?", stageID).Count(&n).Error
	return n, err
}

// FindGameQuestion soru kopyasını döner.
func (r *Repo) FindGameQuestion(id uuid.UUID) (*models.GameQuestion, error) {
	var q models.GameQuestion
	if err := r.db.Where("id = ?", id).Take(&q).Error; err != nil {
		return nil, notFound(err)
	}
	return &q, nil
}

// ListGameOptions soru kopyasının şıklarını konum sırasıyla döner.
func (r *Repo) ListGameOptions(gameQuestionID uuid.UUID) ([]models.GameOption, error) {
	var out []models.GameOption
	if err := r.db.Where("game_question_id = ?", gameQuestionID).Order("position").Limit(6).Find(&out).Error; err != nil {
		return nil, fmt.Errorf("list game options: %w", err)
	}
	return out, nil
}

// FindGameOption şık kopyasını döner.
func (r *Repo) FindGameOption(id uuid.UUID) (*models.GameOption, error) {
	var o models.GameOption
	if err := r.db.Where("id = ?", id).Take(&o).Error; err != nil {
		return nil, notFound(err)
	}
	return &o, nil
}

// SetCorrectGameOption soru kopyasının doğru şıkkını değiştirir (rekey; önce hepsi false).
func (r *Repo) SetCorrectGameOption(gameQuestionID, optionID uuid.UUID, now time.Time) error {
	err := r.db.Model(&models.GameOption{}).Where("game_question_id = ? AND is_correct", gameQuestionID).
		Updates(map[string]any{"is_correct": false, "updated_at": now}).Error
	if err != nil {
		return fmt.Errorf("clear correct option: %w", err)
	}
	res := r.db.Model(&models.GameOption{}).Where("id = ? AND game_question_id = ?", optionID, gameQuestionID).
		Updates(map[string]any{"is_correct": true, "updated_at": now})
	if res.Error != nil {
		return fmt.Errorf("set correct option: %w", res.Error)
	}
	if res.RowsAffected != 1 {
		return ErrNotFound
	}
	return nil
}

// purgeGames verilen koşuldaki oyunları ve tüm oyun verisini CASCADE ile siler. Yalnızca bir
// transaction içinde çağrılmalıdır: `SET LOCAL sorla.allow_purge = 'on'` puan olayı
// tetikleyicisinin silmeye izin vermesini sağlar (PC §3.14, §3.19).
func (r *Repo) purgeGames(where string, id uuid.UUID) error {
	if err := r.db.Exec(`SET LOCAL sorla.allow_purge = 'on'`).Error; err != nil {
		return fmt.Errorf("enable purge: %w", err)
	}
	// Oturumlar önce silinir: cevaplar/puan olayları grup ve şıklara RESTRICT FK ile bağlıdır; tek
	// CASCADE zincirinde silme sırası belirsiz olduğundan bağımlı oyun verisi açıkça önce gider.
	if err := r.db.Exec(`DELETE FROM game_sessions WHERE game_id IN (SELECT id FROM games WHERE `+where+`)`, id).Error; err != nil {
		return fmt.Errorf("purge sessions: %w", err)
	}
	if err := r.db.Exec(`DELETE FROM games WHERE `+where, id).Error; err != nil {
		return fmt.Errorf("purge games: %w", err)
	}
	return nil
}

// PurgeGame oyunu tüm verisiyle siler.
func (r *Repo) PurgeGame(id uuid.UUID) error { return r.purgeGames("id = ?", id) }

// PurgeQuiz quiz'i geçmiş oyunlarıyla birlikte siler.
func (r *Repo) PurgeQuiz(id uuid.UUID) error {
	if err := r.purgeGames("quiz_id = ?", id); err != nil {
		return err
	}
	res := r.db.Where("id = ?", id).Delete(&models.Quiz{})
	if res.Error != nil {
		return fmt.Errorf("purge quiz: %w", res.Error)
	}
	if res.RowsAffected != 1 {
		return ErrNotFound
	}
	return nil
}
