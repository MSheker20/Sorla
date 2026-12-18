package repository

import (
	"database/sql"
	"fmt"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
)

// Bu dosya dışa aktarma sorgularıdır (PC §8.12). Büyük kümeler (cevaplar, puan olayları) satır
// satır akıtılır; tüm sonuç belleğe doldurulmaz.

// LatestSessionOfStage etabın iptal edilmemiş en son oturumunu döner (kesinleşmiş ya da açık);
// yoksa ErrNotFound.
func (r *Repo) LatestSessionOfStage(stageID uuid.UUID) (*models.GameSession, error) {
	var s models.GameSession
	err := r.db.Where("stage_id = ? AND status <> ?", stageID, models.StatusAborted).
		Order("started_at DESC, id").Limit(1).Take(&s).Error
	if err != nil {
		return nil, notFound(err)
	}
	return &s, nil
}

// ThemeName temanın adını döner; yoksa boş.
func (r *Repo) ThemeName(id uuid.UUID) (string, error) {
	var name string
	err := r.db.Model(&models.Theme{}).Select("name").Where("id = ?", id).Limit(1).Scan(&name).Error
	if err != nil {
		return "", fmt.Errorf("theme name: %w", err)
	}
	return name, nil
}

// QuestionExportRow oturumda gösterilmiş bir sorudur (sonuç dosyası).
type QuestionExportRow struct {
	QuestionID     uuid.UUID
	Type           string
	Ordinal        int
	Text           models.LocalizedText `gorm:"type:jsonb"`
	Status         string
	Tiebreak       bool
	CorrectLetters string    // "A" ya da "A, C"; şıksız soruda boş
	CorrectValue   *float64  // değer tahmini sorusu
	ClosedAt       time.Time // cevabın kapandığı an; kapanmamışsa gösterim anı
}

// SessionQuestionsExport oturumun sorularını sırasıyla döner.
func (r *Repo) SessionQuestionsExport(sessionID uuid.UUID) ([]QuestionExportRow, error) {
	var out []QuestionExportRow
	err := r.db.Raw(`SELECT q.id AS question_id, sq.ordinal, q.type, q.text, sq.status, sq.tiebreak_team_ids IS NOT NULL AS tiebreak, q.correct_value,
       COALESCE(sq.closed_at, sq.revealed_at, sq.shown_at) AS closed_at,
       COALESCE((SELECT string_agg(chr(65 + o.position), ', ' ORDER BY o.position) FROM game_options o
                 WHERE o.game_question_id = q.id AND o.is_correct), '') AS correct_letters
FROM session_questions sq JOIN game_questions q ON q.id = sq.game_question_id
WHERE sq.session_id = ? ORDER BY sq.ordinal`, sessionID).Scan(&out).Error
	if err != nil {
		return nil, fmt.Errorf("session questions export: %w", err)
	}
	return out, nil
}

// AnswerExportRow geçerli (iptal edilmemiş) bir cevabın ham halidir.
type AnswerExportRow struct {
	Ordinal    int
	TeamID     uuid.UUID
	OptionPos  *int     // şık konumu (0 tabanlı); şık silinmişse nil
	Value      *float64 // değer tahmini cevabı
	Correct    bool
	ResponseMS *int
}

// StreamAnswers oturumun geçerli cevaplarını soru sırası, kabul zamanı sırasıyla
// tek tek fn'e verir. fn hata dönerse akış durur.
func (r *Repo) StreamAnswers(sessionID uuid.UUID, fn func(AnswerExportRow) error) error {
	rows, err := r.db.Raw(`SELECT sq.ordinal, a.team_id, o.position, a.numeric_value, (o.is_correct IS TRUE OR (a.numeric_value IS NOT NULL
         AND (SELECT COALESCE(SUM(e.delta), 0) FROM score_events e WHERE e.sq_id = sq.id AND e.team_id = a.team_id
              AND e.kind IN ('answer', 'reversal')) > 0)),
       a.response_ms
FROM answers a
JOIN session_questions sq ON sq.id = a.sq_id
LEFT JOIN game_options o ON o.id = a.option_id
WHERE a.session_id = ? AND a.voided_at IS NULL
ORDER BY sq.ordinal, a.accepted_at, a.id`, sessionID).Rows()
	if err != nil {
		return fmt.Errorf("stream answers: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var x AnswerExportRow
		var pos, ms sql.NullInt64
		if err := rows.Scan(&x.Ordinal, &x.TeamID, &pos, &x.Value, &x.Correct, &ms); err != nil {
			return fmt.Errorf("scan answer row: %w", err)
		}
		if pos.Valid {
			p := int(pos.Int64)
			x.OptionPos = &p
		}
		if ms.Valid {
			m := int(ms.Int64)
			x.ResponseMS = &m
		}
		if err := fn(x); err != nil {
			return err
		}
	}
	return rows.Err()
}

// ScoreEventExportRow puan hareketi satırının ham halidir.
type ScoreEventExportRow struct {
	Seq             int64
	CreatedAt       time.Time
	TeamName        models.LocalizedText
	Kind            string
	Delta           int
	QuestionOrdinal *int
	Reason          *string
	ActorType       string
	ReversesSeq     *int64
}

// StreamScoreEvents oturumun puan olaylarını seq sırasıyla tek tek fn'e verir.
func (r *Repo) StreamScoreEvents(sessionID uuid.UUID, fn func(ScoreEventExportRow) error) error {
	rows, err := r.db.Raw(`SELECT e.seq, e.created_at, t.name, e.kind, e.delta, sq.ordinal, e.reason, e.actor_type, rev.seq
FROM score_events e
JOIN game_teams t ON t.id = e.team_id
LEFT JOIN session_questions sq ON sq.id = e.sq_id
LEFT JOIN score_events rev ON rev.id = e.reverses_event_id
WHERE e.session_id = ?
ORDER BY e.seq`, sessionID).Rows()
	if err != nil {
		return fmt.Errorf("stream score events: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var x ScoreEventExportRow
		var ord, rev sql.NullInt64
		var reason sql.NullString
		if err := rows.Scan(&x.Seq, &x.CreatedAt, &x.TeamName, &x.Kind, &x.Delta, &ord, &reason, &x.ActorType, &rev); err != nil {
			return fmt.Errorf("scan score event row: %w", err)
		}
		if ord.Valid {
			o := int(ord.Int64)
			x.QuestionOrdinal = &o
		}
		if reason.Valid {
			x.Reason = &reason.String
		}
		if rev.Valid {
			x.ReversesSeq = &rev.Int64
		}
		if err := fn(x); err != nil {
			return err
		}
	}
	return rows.Err()
}
