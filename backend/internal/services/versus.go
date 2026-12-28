package services

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"slices"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya "O mu bu mu" oylamasının oyun tarafıdır (PC §3.8b).

// randIndex [0, n) aralığında eşit olasılıklı bir sayı döner.
func randIndex(n int) (int, error) {
	v, err := rand.Int(rand.Reader, big.NewInt(int64(n)))
	if err != nil {
		return 0, fmt.Errorf("random index: %w", err)
	}
	return int(v.Int64()), nil
}

// copyEntries versus girişlerini oyuna yeni kimliklerle kopyalar; sıra burada bir kez karıştırılıp dondurulur.
func copyEntries(gameQuestionID uuid.UUID, q models.Question) ([]models.GameEntry, error) {
	src := slices.Clone(q.Entries)
	if q.ShuffleEntries {
		for i := len(src) - 1; i > 0; i-- {
			j, err := randIndex(i + 1)
			if err != nil {
				return nil, err
			}
			src[i], src[j] = src[j], src[i]
		}
	}
	out := make([]models.GameEntry, len(src))
	for i, e := range src {
		out[i] = models.GameEntry{ID: uuid.New(), GameQuestionID: gameQuestionID,
			EntryContent: models.EntryContent{Position: int16(i), Text: e.Text, ImageAssetID: e.ImageAssetID}}
	}
	return out, nil
}

// buildBracket tek eleme tablosunun bütün satırlarını (round, slot) sırasıyla kurar. Giriş sayısı 2'nin kuvveti
// değilse eksik yerler bay olur; bay'i sıradaki ilk girişler alır ve 2. tura hazır yazılır.
func buildBracket(sqID uuid.UUID, entries []uuid.UUID) []models.VersusMatch {
	size, rounds := 2, 1
	for size < len(entries) {
		size, rounds = size*2, rounds+1
	}
	byes := size - len(entries)
	out := make([]models.VersusMatch, 0, size-1)
	for round, slots := 1, size/2; round <= rounds; round, slots = round+1, slots/2 {
		for slot := range slots {
			out = append(out, models.VersusMatch{ID: uuid.New(), SQID: sqID, Round: int16(round), Slot: int16(slot), Status: models.MatchPending})
		}
	}
	next := 0
	for i := range size / 2 {
		out[i].EntryAID = &entries[next]
		next++
		if i < byes {
			decideMatch(out, i, *out[i].EntryAID, models.DecidedBye)
			continue
		}
		out[i].EntryBID = &entries[next]
		next++
	}
	return out
}

// decideMatch kazananı yazar ve bir sonraki tura taşır: çift slot A'ya, tek slot B'ye. Taşınan eşleşmenin
// indeksini döner; final ise -1.
func decideMatch(matches []models.VersusMatch, i int, winner uuid.UUID, by string) int {
	m := &matches[i]
	m.WinnerEntryID, m.DecidedBy, m.Status = &winner, &by, models.MatchDecided
	for j := i + 1; j < len(matches); j++ {
		if n := &matches[j]; n.Round == m.Round+1 && n.Slot == m.Slot/2 {
			if m.Slot%2 == 0 {
				n.EntryAID = &winner
			} else {
				n.EntryBID = &winner
			}
			return j
		}
	}
	return -1
}

// nextMatch (round, slot) sırasında kararı verilmemiş ilk eşleşmenin indeksidir; tablo bittiyse -1.
func nextMatch(matches []models.VersusMatch) int {
	return slices.IndexFunc(matches, func(m models.VersusMatch) bool { return m.Status != models.MatchDecided })
}

// revoteSeconds yeniden oylamanın süresidir (S46).
const revoteSeconds = 10

// Beraberlik kararları (resolve_tie mode).
const (
	TieCoin   = "coin"
	TieHost   = "host"
	TieRevote = "revote"
)

// midVersus oylama başlamış ama final sonuçlanmamış demektir. Yalnız revealed durumunda sorulur:
// versus dışındaki soru orada hiç answering olmaz.
func midVersus(s *models.GameSession, sq *models.SessionQuestion) bool {
	return s.CurrentMatchID != nil && sq.Status == models.SQAnswering
}

// blockMidVersus yarıdaki oylamadan next_match/resolve_tie/skip dışında çıkışı reddeder (PC §4.3).
func blockMidVersus(t *txn) error {
	if t.s.CurrentMatchID == nil {
		return nil
	}
	sq, err := t.currentSQ()
	if err != nil {
		return err
	}
	if midVersus(t.s, sq) {
		return ErrInvalidTransition
	}
	return nil
}

// enterBracket ilk gösterimde tabloyu yazar, atlanmış oylamada var olanı sürdürür; sıradaki eşleşmeyi geçerli yapar.
func enterBracket(t *txn, sq *models.SessionQuestion) error {
	matches, err := t.r.ListMatches(sq.ID)
	if err != nil {
		return err
	}
	if len(matches) == 0 {
		entries, err := t.r.ListGameEntries(sq.GameQuestionID)
		if err != nil {
			return err
		}
		if len(entries) < 2 {
			return fmt.Errorf("versus question %s has %d entries", sq.GameQuestionID, len(entries))
		}
		ids := make([]uuid.UUID, len(entries))
		for i, e := range entries {
			ids[i] = e.ID
		}
		matches = buildBracket(sq.ID, ids)
		if err := repository.CreateRows(t.r, matches); err != nil {
			return err
		}
	}
	i := nextMatch(matches)
	if i < 0 {
		return fmt.Errorf("versus question %s has no open match", sq.ID)
	}
	t.s.CurrentMatchID = &matches[i].ID
	return nil
}

// leaveBracket atlanan oylamanın geçerli eşleşmesini baştan oynanabilir bırakır; sonuçlanmış eşleşmeler kalır.
func leaveBracket(t *txn) error {
	if t.s.CurrentMatchID == nil {
		return nil
	}
	m, err := t.r.FindMatch(*t.s.CurrentMatchID)
	if err != nil {
		return err
	}
	t.s.CurrentMatchID = nil
	if m.Status == models.MatchDecided {
		return nil
	}
	if err := t.r.VoidVotes(m.ID, t.now); err != nil {
		return err
	}
	return t.r.UpdateMatch(m.ID, map[string]any{"status": models.MatchPending, "opened_at": nil, "closed_at": nil})
}

// activeVotes yalnız etapta etkin grupların oylarını bırakır (E15).
func activeVotes(votes []models.VersusVote, teams []models.StageTeam) []models.VersusVote {
	return slices.DeleteFunc(votes, func(v models.VersusVote) bool {
		return !slices.ContainsFunc(teams, func(st models.StageTeam) bool {
			return st.TeamID == v.TeamID && st.Status == models.StageTeamActive
		})
	})
}

// voteTally eşleşmenin iki tarafının oy sayısıdır; yalnız etapta etkin grupların oyu sayılır.
func voteTally(m *models.VersusMatch, votes []models.VersusVote, teams []models.StageTeam) (a, b int) {
	for _, v := range activeVotes(votes, teams) {
		if m.EntryAID != nil && v.EntryID == *m.EntryAID {
			a++
		} else {
			b++
		}
	}
	return a, b
}

// countMatch reveal'da oyları sayar. Eşitlikte ya da hiç oy yokken kazanan yazılmaz: kapalı ve
// kazanansız eşleşme beraberliktir (PC §3.8b).
func countMatch(t *txn, sq *models.SessionQuestion) error {
	m, err := t.r.FindMatch(*t.s.CurrentMatchID)
	if err != nil {
		return err
	}
	votes, err := t.r.ListValidVotes(m.ID)
	if err != nil {
		return err
	}
	teams, err := t.r.ListStageTeams(t.s.StageID)
	if err != nil {
		return err
	}
	switch a, b := voteTally(m, votes, teams); {
	case a > b:
		return settleMatch(t, sq, *m.EntryAID, models.DecidedVotes)
	case b > a:
		return settleMatch(t, sq, *m.EntryBID, models.DecidedVotes)
	}
	return nil
}

// settleMatch geçerli eşleşmenin kazananını ve sonraki turdaki yerini yazar; finalse oylama tamamlanır.
func settleMatch(t *txn, sq *models.SessionQuestion, winner uuid.UUID, by string) error {
	matches, err := t.r.ListMatches(sq.ID)
	if err != nil {
		return err
	}
	i := slices.IndexFunc(matches, func(m models.VersusMatch) bool { return m.ID == *t.s.CurrentMatchID })
	if i < 0 {
		return fmt.Errorf("match %s not in question %s", *t.s.CurrentMatchID, sq.ID)
	}
	next := decideMatch(matches, i, winner, by)
	if err := t.r.UpdateMatch(matches[i].ID, map[string]any{"status": models.MatchDecided, "winner_entry_id": winner, "decided_by": by}); err != nil {
		return err
	}
	if next >= 0 {
		return t.r.UpdateMatch(matches[next].ID, map[string]any{"entry_a_id": matches[next].EntryAID, "entry_b_id": matches[next].EntryBID})
	}
	now := t.now
	sq.Status, sq.ClosedAt, sq.RevealedAt = models.SQRevealed, &now, &now
	return t.r.SaveSQ(sq)
}

// runNextMatch sonuçtan sıradaki eşleşmenin tablosuna geçer.
func runNextMatch(t *txn) error {
	if t.s.CurrentMatchID == nil {
		return ErrInvalidTransition
	}
	matches, err := t.r.ListMatches(*t.s.CurrentSQID)
	if err != nil {
		return err
	}
	i := nextMatch(matches)
	if i < 0 {
		return ErrNoMatchesLeft
	}
	if matches[i].ID == *t.s.CurrentMatchID {
		return ErrMatchTied
	}
	t.s.CurrentMatchID = &matches[i].ID
	t.s.AnswersOpenAt, t.s.DeadlineAt, t.s.PausedRemainingMS = nil, nil, nil
	return t.record(ActionNextMatch, models.StatusQuestionShown, map[string]any{"match_id": matches[i].ID}, true)
}

// runResolveTie beraberliği kura, host seçimi ya da (eşleşme başına bir kez) yeniden oylamayla çözer.
func runResolveTie(t *txn) error {
	if t.s.CurrentMatchID == nil {
		return ErrMatchNotTied
	}
	m, err := t.r.FindMatch(*t.s.CurrentMatchID)
	if err != nil {
		return err
	}
	if m.Status != models.MatchClosed {
		return ErrMatchNotTied
	}
	sq, err := t.currentSQ()
	if err != nil {
		return err
	}
	params := map[string]any{"match_id": m.ID, "mode": t.req.Mode}
	var winner uuid.UUID
	by := models.DecidedCoin
	switch t.req.Mode {
	case TieCoin:
		i, err := randIndex(2)
		if err != nil {
			return err
		}
		winner = []uuid.UUID{*m.EntryAID, *m.EntryBID}[i]
	case TieHost:
		if t.req.EntryID == nil || (*t.req.EntryID != *m.EntryAID && *t.req.EntryID != *m.EntryBID) {
			return ErrEntryNotInMatch
		}
		winner, by = *t.req.EntryID, models.DecidedHost
	case TieRevote:
		if m.RevoteUsed {
			return ErrRevoteUsed
		}
		if err := t.r.VoidVotes(m.ID, t.now); err != nil {
			return err
		}
		if err := t.r.UpdateMatch(m.ID, map[string]any{"revote_used": true}); err != nil {
			return err
		}
		now, deadline := t.now, t.now.Add(revoteSeconds*time.Second)
		t.s.AnswersOpenAt, t.s.DeadlineAt, t.s.PausedRemainingMS = &now, &deadline, nil
		if err := setWindow(t, sq, true); err != nil {
			return err
		}
		return t.record(ActionResolveTie, models.StatusAnswering, params, true)
	default:
		return ErrValidation
	}
	if err := settleMatch(t, sq, winner, by); err != nil {
		return err
	}
	return t.record(ActionResolveTie, models.StatusRevealed, params, true)
}

// VoteRequest POST /play/vote ve POST /host/game/:sid/votes. Source kimliğin rolünden gelir.
type VoteRequest struct {
	SessionID uuid.UUID
	TeamID    uuid.UUID
	MatchID   uuid.UUID
	EntryID   uuid.UUID
	RequestID uuid.UUID
	Source    string // models.SourcePlayer | models.SourceHost
}

// VoteResult oyun sonucu. Replayed: aynı request_id tekrarı.
type VoteResult struct {
	Vote     models.VersusVote
	Replayed bool
}

// SubmitVote grubun geçerli eşleşmedeki oyunu kabul eder. Kilit ve saat kuralları SubmitPlayerAnswer ile
// aynıdır: received_at transaction'dan önce alınır, oturum FOR SHARE ile okunur. Host süre bittikten
// sonra da, kazanan gösterilene kadar yazabilir (PC §4.6).
func (g *Game) SubmitVote(ctx context.Context, req VoteRequest) (*VoteResult, error) {
	received := g.clock.Now()
	if req.RequestID == uuid.Nil {
		return nil, ErrInvalidRequestID
	}
	if _, err := g.closeIfExpired(ctx, req.SessionID); err != nil {
		return nil, err
	}
	var res *VoteResult
	err := g.store.InTx(ctx, func(r *repository.Repo) error {
		res = nil
		s, err := r.ShareSession(req.SessionID)
		if err != nil {
			return mapRepoErr(err)
		}
		if s.CurrentMatchID == nil || *s.CurrentMatchID != req.MatchID {
			return ErrMatchNotCurrent
		}
		if prev, err := replayVote(r, req); prev != nil || err != nil {
			res = prev
			return err
		}
		sq, err := r.FindSQ(*s.CurrentSQID)
		if err != nil {
			return mapRepoErr(err)
		}
		if err := g.checkVoteWindow(s, sq, req.Source, received); err != nil {
			return err
		}
		st, err := r.FindStageTeam(s.StageID, req.TeamID)
		if err != nil && !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		if err != nil || st.Status != models.StageTeamActive {
			return ErrTeamNotInStage
		}
		m, err := r.FindMatch(req.MatchID)
		if err != nil {
			return err
		}
		if req.EntryID != *m.EntryAID && req.EntryID != *m.EntryBID {
			return ErrEntryNotInMatch
		}
		v := models.VersusVote{MatchID: m.ID, TeamID: req.TeamID, EntryID: req.EntryID, Source: req.Source,
			RequestID: req.RequestID, AcceptedAt: g.clock.Now()}
		ok, err := r.InsertVote(&v)
		if err != nil {
			return err
		}
		if ok {
			res = &VoteResult{Vote: v}
			return nil
		}
		if prev, err := replayVote(r, req); prev != nil || err != nil {
			res = prev
			return err
		}
		votes, err := r.ListValidVotes(m.ID)
		if err != nil {
			return err
		}
		i := slices.IndexFunc(votes, func(v models.VersusVote) bool { return v.TeamID == req.TeamID })
		if i < 0 {
			return fmt.Errorf("conflicting vote not found for match %s", m.ID)
		}
		return &AlreadyVotedError{EntryID: votes[i].EntryID}
	})
	if err != nil {
		return nil, err
	}
	if !res.Replayed {
		g.bumpRev(ctx, req.SessionID, req.TeamID)
	}
	return res, nil
}

func (g *Game) checkVoteWindow(s *models.GameSession, sq *models.SessionQuestion, source string, received time.Time) error {
	if source == models.SourceHost {
		if sq.AnswerMode == models.ModePlayers {
			return ErrAnswerModeForbidsHost
		}
		switch s.Status {
		case models.StatusAnswering, models.StatusPaused, models.StatusLocked:
			return nil
		case models.StatusRevealed:
			return ErrAlreadyRevealed
		}
		return ErrAnswerWindowClosed
	}
	if s.Status == models.StatusPaused {
		return ErrGamePaused
	}
	if s.Status != models.StatusAnswering || s.DeadlineAt == nil || received.After(s.DeadlineAt.Add(g.grace)) {
		return ErrAnswerWindowClosed
	}
	if sq.AnswerMode == models.ModeHost {
		return ErrAnswerModeForbidsPlayers
	}
	return nil
}

// replayVote aynı request_id ile kayıtlı oyu (aynı grup) ya da request_id_reused döner.
func replayVote(r *repository.Repo, req VoteRequest) (*VoteResult, error) {
	v, err := r.FindVoteByRequest(req.MatchID, req.RequestID)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if v.TeamID != req.TeamID {
		return nil, ErrRequestIDReused
	}
	return &VoteResult{Vote: *v, Replayed: true}, nil
}

// VersusView geçerli eşleşme ve tablodur (PC §5.1). Play'de Entries ve Matches boştur.
type VersusView struct {
	Match   models.VersusMatch   `json:"match"`
	Entries []models.GameEntry   `json:"entries,omitempty"`
	Matches []models.VersusMatch `json:"matches,omitempty"`
}

// versusView geçerli eşleşmeyi tablosuyla okur; oylama sürmüyorsa nil.
func versusView(r *repository.Repo, s *models.GameSession, sq *models.SessionQuestion) (*VersusView, error) {
	if s.CurrentMatchID == nil {
		return nil, nil
	}
	v, err := &VersusView{}, error(nil)
	if v.Matches, err = r.ListMatches(sq.ID); err != nil {
		return nil, err
	}
	if v.Entries, err = r.ListGameEntries(sq.GameQuestionID); err != nil {
		return nil, err
	}
	i := slices.IndexFunc(v.Matches, func(m models.VersusMatch) bool { return m.ID == *s.CurrentMatchID })
	if i < 0 {
		return nil, fmt.Errorf("match %s not in question %s", *s.CurrentMatchID, sq.ID)
	}
	v.Match = v.Matches[i]
	return v, nil
}

// sides geçerli eşleşmenin A ve B girişidir.
func (v *VersusView) sides() []models.GameEntry {
	out := make([]models.GameEntry, 2)
	for _, e := range v.Entries {
		switch e.ID {
		case *v.Match.EntryAID:
			out[0] = e
		case *v.Match.EntryBID:
			out[1] = e
		}
	}
	return out
}

// counts taraf başına oy sayısıdır; oy almayan taraf da 0 ile döner.
func (v *VersusView) counts(votes []models.Answer) map[uuid.UUID]int {
	out := map[uuid.UUID]int{*v.Match.EntryAID: 0, *v.Match.EntryBID: 0}
	for _, a := range votes {
		out[*a.OptionID]++
	}
	return out
}

// windowSec sorunun ya da (yeniden oylamada) eşleşmenin pencere süresidir; v nil olabilir.
func (v *VersusView) windowSec(q *models.GameQuestion) int16 {
	if v != nil && v.Match.RevoteUsed {
		return revoteSeconds
	}
	return q.TimeLimitSec
}

// validAnswers görünümlerin okuduğu geçerli cevaplardır. Oylamada geçerli eşleşmenin, etapta etkin
// gruplardan gelen oyları aynı biçimde döner (OptionID = giriş).
func validAnswers(r *repository.Repo, s *models.GameSession, sq *models.SessionQuestion) ([]models.Answer, error) {
	if s.CurrentMatchID == nil {
		return r.ListValidAnswers(sq.ID)
	}
	votes, err := r.ListValidVotes(*s.CurrentMatchID)
	if err != nil {
		return nil, err
	}
	teams, err := r.ListStageTeams(s.StageID)
	if err != nil {
		return nil, err
	}
	var out []models.Answer
	for _, v := range activeVotes(votes, teams) {
		out = append(out, models.Answer{ID: v.ID, SQID: sq.ID, TeamID: v.TeamID, OptionID: &v.EntryID, Source: v.Source, AcceptedAt: v.AcceptedAt})
	}
	return out, nil
}
