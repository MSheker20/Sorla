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

// MediaStorageKeys medya kimliklerinin depolama anahtarlarını döner.
func (r *Repo) MediaStorageKeys(ids []uuid.UUID) (map[uuid.UUID]string, error) {
	out := map[uuid.UUID]string{}
	if len(ids) == 0 {
		return out, nil
	}
	var rows []struct {
		ID         uuid.UUID
		StorageKey string
	}
	if err := r.db.Model(&models.MediaAsset{}).Select("id, storage_key").Where("id IN ?", ids).Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("media storage keys: %w", err)
	}
	for _, row := range rows {
		out[row.ID] = row.StorageKey
	}
	return out, nil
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

// AnswerExportRow answers.csv satırının ham halidir.
type AnswerExportRow struct {
	Ordinal      int
	QuestionText models.LocalizedText
	TeamName     models.LocalizedText
	OptionPos    *int     // şık konumu (0 tabanlı); şık silinmişse nil
	Value        *float64 // değer tahmini cevabı
	Correct      bool
	Source       string
	AcceptedAt   time.Time
	ResponseMS   *int
	Voided       bool
}

// StreamAnswers oturumun tüm cevaplarını (iptal edilenler dahil) soru sırası, kabul zamanı sırasıyla
// tek tek fn'e verir. fn hata dönerse akış durur.
func (r *Repo) StreamAnswers(sessionID uuid.UUID, fn func(AnswerExportRow) error) error {
	rows, err := r.db.Raw(`SELECT sq.ordinal, q.text, t.name, o.position, a.numeric_value, (o.is_correct IS TRUE OR (a.numeric_value IS NOT NULL
         AND (SELECT COALESCE(SUM(e.delta), 0) FROM score_events e WHERE e.sq_id = sq.id AND e.team_id = a.team_id
              AND e.kind IN ('answer', 'reversal')) > 0)),
       a.source, a.accepted_at, a.response_ms, (a.voided_at IS NOT NULL)
FROM answers a
JOIN session_questions sq ON sq.id = a.sq_id
JOIN game_questions q ON q.id = sq.game_question_id
JOIN game_teams t ON t.id = a.team_id
LEFT JOIN game_options o ON o.id = a.option_id
WHERE a.session_id = ?
ORDER BY sq.ordinal, a.accepted_at, a.id`, sessionID).Rows()
	if err != nil {
		return fmt.Errorf("stream answers: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var x AnswerExportRow
		var pos, ms sql.NullInt64
		if err := rows.Scan(&x.Ordinal, &x.QuestionText, &x.TeamName, &pos, &x.Value, &x.Correct, &x.Source, &x.AcceptedAt, &ms, &x.Voided); err != nil {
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

// ScoreEventExportRow score-events.csv satırının ham halidir.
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
