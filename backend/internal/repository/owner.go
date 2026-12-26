package repository

import (
	"fmt"

	"github.com/google/uuid"
)

// Sahiplik denetlenen stüdyo kaynak türleri (S42). Alt kayıtların sahibi bağlı quiz veya yarışmanın sahibidir.
const (
	OwnedCompetition     = "competition"
	OwnedQuiz            = "quiz"
	OwnedCompetitionTeam = "competition_team"
	OwnedQuestion        = "question"
	OwnedGame            = "game"
	OwnedSession         = "session"
	OwnedTheme           = "theme"
	OwnedMedia           = "media"
	OwnedSlide           = "slide"
)

// gameOwner oyunun (g) sahibidir: Keşfet demosunda açan hesap, yoksa quiz'in (q) ya da yarışmanın (c) sahibi.
const gameOwner = `COALESCE(g.demo_owner_id, q.owner_id, c.owner_id)`

var ownerQueries = map[string]string{
	OwnedCompetition:     `SELECT owner_id FROM competitions WHERE id = ?`,
	OwnedQuiz:            `SELECT owner_id FROM quizzes WHERE id = ?`,
	OwnedCompetitionTeam: `SELECT q.owner_id FROM competition_teams t JOIN competitions q ON q.id = t.competition_id WHERE t.id = ?`,
	OwnedQuestion:        `SELECT q.owner_id FROM questions x JOIN quizzes q ON q.id = x.quiz_id WHERE x.id = ?`,
	OwnedGame:            `SELECT ` + gameOwner + ` AS owner_id FROM games g LEFT JOIN quizzes q ON q.id = g.quiz_id LEFT JOIN competitions c ON c.id = g.competition_id WHERE g.id = ?`,
	OwnedSession: `SELECT ` + gameOwner + ` AS owner_id FROM game_sessions s JOIN games g ON g.id = s.game_id
  LEFT JOIN quizzes q ON q.id = g.quiz_id LEFT JOIN competitions c ON c.id = g.competition_id WHERE s.id = ?`,
	OwnedTheme: `SELECT owner_id FROM themes WHERE id = ?`,
	OwnedMedia: `SELECT owner_id FROM media_assets WHERE id = ?`,
	OwnedSlide: `SELECT q.owner_id FROM quiz_slides x JOIN quizzes q ON q.id = x.quiz_id WHERE x.id = ?`,
}

// OwnerOf kaydın sahibini döner. found=false: kayıt yok. owner=nil: sistem kaydı (tema/medya).
func (r *Repo) OwnerOf(kind string, id uuid.UUID) (owner *uuid.UUID, found bool, err error) {
	q, ok := ownerQueries[kind]
	if !ok {
		return nil, false, fmt.Errorf("owner of: unknown kind %q", kind)
	}
	var rows []struct{ OwnerID *uuid.UUID }
	if err := r.db.Raw(q, id).Scan(&rows).Error; err != nil {
		return nil, false, fmt.Errorf("owner of %s: %w", kind, err)
	}
	if len(rows) == 0 {
		return nil, false, nil
	}
	return rows[0].OwnerID, true, nil
}
