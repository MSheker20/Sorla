package services

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/google/uuid"
)

// Bu dosya büyük finaldir (PC §4.3, §5.1, §6.6): son sorularda puanların salona kapanması, oyun
// bitince adım adım açılış ve birincilik eşitliği. Oyun durumu eklemez; adımlar final_view'dadır.

// closedFinalViews birinci açılmadan önceki adımlardır: display yalnız açılan sıraları alır, play hiçbirini.
var closedFinalViews = []string{models.FinalCurtain, models.FinalRace, models.FinalThird, models.FinalSecond}

// finalPlaces açılış adımının açtığı en iyi sıradır; o sıra ve altı görünür.
var finalPlaces = map[string]int{models.FinalThird: 3, models.FinalSecond: 2, models.FinalFirst: 1}

func inCeremony(view string) bool {
	return view == models.FinalFirst || contains(closedFinalViews, view)
}

// scoresHidden puan ve sıranın play/display'e kapalı olup olmadığının TEK kapısıdır. last ve voteOnly
// yalnız stage_results'ta sorulur.
func scoresHidden(g *models.Game, s *models.GameSession, last, voteOnly bool) bool {
	if !g.GrandFinal {
		return false
	}
	switch s.Status {
	case models.StatusFinished:
		return contains(closedFinalViews, s.FinalView)
	case models.StatusStageResults: // etap erken bitirildiyse kapanış henüz yazılmamıştır
		return last && !voteOnly
	}
	return s.ScoresClosedAt != nil
}

// hiddenCount n puanlı sorudan kaçının sonucu gizlenir.
func hiddenCount(n int) int {
	if n >= 10 {
		return 3
	}
	return 1
}

// closesScores q gösterilince geriye yalnız gizlenecek sorular mı kalır. Oylama ve iptal edilen soru
// sayılmaz; "sonra sor" denen soru sayılır.
func closesScores(questions []models.GameQuestion, sqs map[uuid.UUID]*models.SessionQuestion, q *models.GameQuestion) bool {
	if q.Type == questiontypes.Versus {
		return false
	}
	total, left := 0, 0
	for i := range questions {
		sq := sqs[questions[i].ID]
		if questions[i].Type == questiontypes.Versus || (sq != nil && sq.Status == models.SQVoided) {
			continue
		}
		total++
		if sq == nil || sq.Status != models.SQRevealed {
			left++
		}
	}
	return left <= hiddenCount(total)
}

// closeScores kapanış anını, sorular bitmeden sonuçlara geçildiyse oynanan sorulara göre yazar.
func closeScores(t *txn) error {
	if t.s.ScoresClosedAt != nil {
		return nil
	}
	played, err := t.r.ListScoredSQs(t.s.ID)
	if err != nil {
		return err
	}
	played = slices.DeleteFunc(played, func(q repository.ScoredSQ) bool { return q.Status != models.SQRevealed })
	at := t.now
	if n := len(played); n > 0 {
		at = played[n-hiddenCount(n)].ShownAt
	}
	t.s.ScoresClosedAt = &at
	return nil
}

func isLastStage(r *repository.Repo, stage *models.GameStage) (bool, error) {
	_, err := r.FindStageByPosition(stage.GameID, stage.Position+1)
	if errors.Is(err, repository.ErrNotFound) {
		return true, nil
	}
	return false, err
}

// runSetGrandFinal oyunun büyük final ayarını değiştirir. Puanlar kapandıktan sonra kapatılırsa hemen
// görünür ve yeniden gizlenemez.
func runSetGrandFinal(t *txn) error {
	if t.req.Enabled == nil {
		return ErrValidation
	}
	g, err := t.r.FindGame(t.s.GameID)
	if err != nil {
		return err
	}
	if on := *t.req.Enabled; on != g.GrandFinal {
		if on && t.s.ScoresClosedAt != nil {
			return ErrInvalidTransition
		}
		if !on && t.s.Status == models.StatusStageResults {
			stage, err := t.r.FindStage(t.s.StageID)
			if err != nil {
				return err
			}
			last, err := isLastStage(t.r, stage)
			if err != nil {
				return err
			}
			if last {
				if err := closeScores(t); err != nil {
					return err
				}
			}
		}
		if err := t.r.SetGrandFinal(g.ID, on, t.now); err != nil {
			return fmt.Errorf("set grand final: %w", err)
		}
	}
	return t.record(ActionSetGrandFinal, t.s.Status, map[string]any{"enabled": *t.req.Enabled}, true)
}

// startCeremony kesinleşen son etapta perdeyi indirir; ayar kapalıysa ya da oyun yalnız oylamaysa podyum kalır.
func startCeremony(t *txn, res *StageResults) error {
	g, err := t.r.FindGame(t.s.GameID)
	if err != nil {
		return err
	}
	if !g.GrandFinal || len(res.Ranking) == 0 {
		return nil
	}
	champion, err := t.r.VoteOnlyChampion(g.ID)
	if err != nil || champion != nil {
		return err
	}
	t.s.FinalView = models.FinalCurtain
	return closeScores(t)
}

// nextFinalView törende sıradaki adımdır. Olmayan sıra atlanır; tören bittiyse boş döner.
func nextFinalView(r *repository.Repo, s *models.GameSession, ranking []RankRow) (string, error) {
	switch s.FinalView {
	case models.FinalCurtain:
		played, err := racedSQs(r, s)
		if err != nil {
			return "", err
		}
		if len(played) > 0 {
			return models.FinalRace, nil
		}
	case models.FinalRace, models.FinalThird, models.FinalSecond:
	case models.FinalFirst:
		return models.FinalPodium, nil
	default:
		return "", nil
	}
	place, ok := finalPlaces[s.FinalView]
	if !ok {
		place = 4
	}
	for _, v := range []string{models.FinalThird, models.FinalSecond} {
		p := finalPlaces[v]
		if p < place && slices.ContainsFunc(ranking, func(row RankRow) bool { return row.Rank == p }) {
			return v, nil
		}
	}
	return models.FinalFirst, nil
}

// publicStandings kapalı puanda play/display'in alabileceği satırlardır. Tören sırasında yalnız açılmış
// sıralar, ondan önce puansız ve sırasız (grup numarasına göre dizili) gruplar; ikisi de yalnız display'e.
func publicStandings(s *models.GameSession, ranking []RankRow, aud Audience) []Standing {
	if aud != AudienceDisplay {
		return nil
	}
	var out []Standing
	if s.Status == models.StatusFinished {
		place, open := finalPlaces[s.FinalView]
		for _, row := range ranking {
			if open && row.Rank >= place {
				out = append(out, Standing{TeamID: row.TeamID, Total: row.Total, Rank: row.Rank})
			}
		}
		return out
	}
	for _, row := range byNumber(ranking) {
		out = append(out, Standing{TeamID: row.TeamID})
	}
	return out
}

// ---- birincilik eşitliği

// hostResults etap sıralaması; son etapta ilk sırayı paylaşan gruplar da eşitlik sayılır (PC §6.6).
// Bu eşitliği yalnız host ve eylemler görür, play/display computeResults kullanır.
func hostResults(r *repository.Repo, s *models.GameSession, stage *models.GameStage) (*StageResults, error) {
	res, err := computeResults(r, s, stage)
	if err != nil || stage.AdvanceCount != nil || s.Status == models.StatusFinished {
		return res, err
	}
	if len(res.Ranking) < 2 || res.Ranking[1].Rank != 1 {
		return res, nil
	}
	if last, err := isLastStage(r, stage); err != nil || !last {
		return res, err
	}
	champion, err := r.VoteOnlyChampion(s.GameID)
	if err != nil || champion != nil {
		return res, err
	}
	res.Tie = &Tie{Rank: 1, Slots: 1, Final: true}
	for _, row := range res.Ranking {
		if row.Rank == 1 {
			res.Tie.TeamIDs = append(res.Tie.TeamIDs, row.TeamID)
		}
	}
	return res, nil
}

// validWinners birincilik kararını denetler: eşit grupların tümü (ortak birincilik) ya da biri.
func validWinners(tie *Tie, decision []uuid.UUID) error {
	if decision == nil {
		return ErrTieUnresolved
	}
	if len(decision) != 1 && len(decision) != len(tie.TeamIDs) {
		return ErrValidation
	}
	seen := map[uuid.UUID]bool{}
	for _, id := range decision {
		if seen[id] || !slices.Contains(tie.TeamIDs, id) {
			return ErrValidation
		}
		seen[id] = true
	}
	return nil
}

// applyWinner elle seçilen tek birinciyi sıralamaya yazar: seçilen 1., öteki eşitler 2. olur. Karar
// yalnız kesinleşmiş son etapta bulunur; ortak birincilikte sıralama değişmez.
func applyWinner(res *StageResults, stage *models.GameStage, s *models.GameSession) error {
	if stage.AdvanceCount != nil || len(s.TieResolution) == 0 {
		return nil
	}
	var doc tieResolutionDoc
	if err := json.Unmarshal(s.TieResolution, &doc); err != nil {
		return fmt.Errorf("tie resolution: %w", err)
	}
	if len(doc.AdvancingTeamIDs) != 1 {
		return nil
	}
	i := slices.IndexFunc(res.Ranking, func(row RankRow) bool { return row.TeamID == doc.AdvancingTeamIDs[0] && row.Rank == 1 })
	if i < 0 {
		return nil
	}
	winner := res.Ranking[i]
	copy(res.Ranking[1:i+1], res.Ranking[:i])
	res.Ranking[0] = winner
	for j := 1; j < len(res.Ranking) && res.Ranking[j].Rank == 1; j++ {
		res.Ranking[j].Rank = 2
	}
	return nil
}

// ---- puan yarışı

const (
	raceFrames = 20 // başlangıç dahil en çok kare
	raceBars   = 8
)

// PublicRace puan yarışıdır: taşınan puandan başlar, puanların kapandığı yerde durur.
type PublicRace struct {
	StartedAt time.Time   `json:"started_at"`
	Frames    []RaceFrame `json:"frames"`
}

// RaceFrame bir andaki ilk gruplardır; Ordinal karenin son sorusu, başlangıçta 0.
type RaceFrame struct {
	Ordinal int       `json:"ordinal"`
	Bars    []RaceBar `json:"bars"`
}

// RaceBar grubun o andaki toplamıdır.
type RaceBar struct {
	TeamID uuid.UUID `json:"team_id"`
	Total  int       `json:"total"`
}

// racedSQs puan yarışında yeri olan sorulardır: kapanıştan önce açılmış puanlı sorular, gösterilme
// sırasıyla. Sonradan iptal edilen soru da oynandığı anda yarışa girer; hepsi iptalse yarış yoktur.
func racedSQs(r *repository.Repo, s *models.GameSession) ([]repository.ScoredSQ, error) {
	if s.ScoresClosedAt == nil {
		return nil, nil
	}
	sqs, err := r.ListScoredSQs(s.ID)
	if err != nil {
		return nil, err
	}
	sqs = slices.DeleteFunc(sqs, func(q repository.ScoredSQ) bool { return !q.ShownAt.Before(*s.ScoresClosedAt) })
	if !slices.ContainsFunc(sqs, func(q repository.ScoredSQ) bool { return q.Status == models.SQRevealed }) {
		return nil, nil
	}
	return sqs, nil
}

// fillGrandFinal host görünümünün büyük final alanlarını doldurur; host gerçek sıralamayı hep ayrıca görür.
func fillGrandFinal(r *repository.Repo, s *models.GameSession, stage *models.GameStage, res *StageResults, v *HostView) error {
	g, err := r.FindGame(s.GameID)
	if err != nil {
		return mapRepoErr(err)
	}
	v.GrandFinal, v.GrandFinalLocked = g.GrandFinal, !g.GrandFinal && s.ScoresClosedAt != nil
	count, err := r.CountStages(g.ID)
	if err != nil {
		return err
	}
	v.StageCount = int(count)
	last, voteOnly := false, false
	if s.Status == models.StatusStageResults && g.GrandFinal {
		if last, err = isLastStage(r, stage); err != nil {
			return err
		}
		champion, err := r.VoteOnlyChampion(g.ID)
		if err != nil {
			return err
		}
		voteOnly = champion != nil
	}
	v.ScoresClosed = scoresHidden(g, s, last, voteOnly)
	if s.Status == models.StatusFinished {
		v.NextFinalView, err = nextFinalView(r, s, res.Ranking)
	}
	return err
}

// publicRace yarışın karelerini üretir. Her puan olayı yazıldığı anda ekranda olan sorunun karesine
// girer (düzeltme ve iptal dahil); çok soru varsa ardışık sorular aynı kareye toplanır.
func publicRace(r *repository.Repo, s *models.GameSession, ranking []RankRow) (*PublicRace, error) {
	sqs, err := racedSQs(r, s)
	if err != nil || len(sqs) == 0 {
		return nil, err
	}
	// Bitmiş oturumda son geçiş, yarışı başlatan set_final_view'dır.
	tr, err := r.LastTransition(s.ID)
	if err != nil {
		return nil, fmt.Errorf("race start: %w", err)
	}
	steps := min(len(sqs), raceFrames-1)
	out := &PublicRace{StartedAt: tr.CreatedAt, Frames: make([]RaceFrame, steps+1)}
	starts := make([]time.Time, steps)
	for i := range steps {
		starts[i] = sqs[i*len(sqs)/steps].ShownAt
		out.Frames[i+1].Ordinal = sqs[(i+1)*len(sqs)/steps-1].Ordinal
	}
	rows, err := r.RaceDeltas(s.StageID, s.ID, starts, *s.ScoresClosedAt)
	if err != nil {
		return nil, err
	}
	deltas := make([]map[uuid.UUID]int, steps+1)
	for i := range deltas {
		deltas[i] = map[uuid.UUID]int{}
	}
	for _, d := range rows {
		deltas[d.Step][d.TeamID] = d.N
	}
	// Çekilen grup sıralamada yoktur, yarışa da girmez. Grup numarası yalnız eşit puanda düzeni sabitler.
	bars := make([]RaceBar, len(ranking))
	for i, row := range byNumber(ranking) {
		bars[i].TeamID = row.TeamID
	}
	for i := range out.Frames {
		for j := range bars {
			bars[j].Total += deltas[i][bars[j].TeamID]
		}
		sorted := slices.Clone(bars)
		slices.SortStableFunc(sorted, func(a, b RaceBar) int { return b.Total - a.Total })
		out.Frames[i].Bars = sorted[:min(len(sorted), raceBars)]
	}
	return out, nil
}

func byNumber(ranking []RankRow) []RankRow {
	rows := slices.Clone(ranking)
	slices.SortFunc(rows, func(a, b RankRow) int { return int(a.Position) - int(b.Position) })
	return rows
}
