package services

import (
	"sort"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// RankRow bir grubun etap sıralamasındaki satırı.
type RankRow struct {
	TeamID      uuid.UUID
	StageTeamID uuid.UUID
	Position    int16 // StageTeam.position (grup numarası = position + 1)
	Total       int
	Correct     int
	Tiebreak    int // eşitlik turu puanı (PC §6.6 3. anahtar)
	Rank        int
}

// Tie kesme noktasındaki eşitlik (PC §6.6): Slots = bu gruptan kaç tanesi ilerler.
type Tie struct {
	Rank    int
	TeamIDs []uuid.UUID
	Slots   int
	Final   bool // son etapta birincilik eşitliği: karar ortak birincilik de olabilir
}

// StageResults etap sıralaması.
type StageResults struct {
	Ranking []RankRow
	Tie     *Tie
}

// RankInput saf sıralama girdisi.
type RankInput struct {
	TeamID      uuid.UUID
	StageTeamID uuid.UUID
	Position    int16
	Total       int
	Correct     int
	Tiebreak    int
}

// Rank PC §6.6 sıralamasını hesaplar: toplam puan ↓, doğru sayısı ↓; eşitler aynı sırayı alır
// (1, 2, 2, 4); üçüncü anahtar eşitlik turu puanıdır. advanceCount verilmişse kesme noktasındaki eşitliği bildirir. Hız eşitlik
// bozucu değildir (AÇIK SORU: S08). Saf fonksiyondur.
func Rank(rows []RankInput, advanceCount *int16) StageResults {
	sorted := make([]RankInput, len(rows))
	copy(sorted, rows)
	sort.SliceStable(sorted, func(i, j int) bool {
		a, b := sorted[i], sorted[j]
		if a.Total != b.Total {
			return a.Total > b.Total
		}
		if a.Correct != b.Correct {
			return a.Correct > b.Correct
		}
		if a.Tiebreak != b.Tiebreak {
			return a.Tiebreak > b.Tiebreak
		}
		return a.Position < b.Position // yalnızca belirli çıktı için; sırayı etkilemez
	})
	out := StageResults{Ranking: make([]RankRow, len(sorted))}
	for i, r := range sorted {
		rank := i + 1
		if i > 0 && r.Total == sorted[i-1].Total && r.Correct == sorted[i-1].Correct && r.Tiebreak == sorted[i-1].Tiebreak {
			rank = out.Ranking[i-1].Rank
		}
		out.Ranking[i] = RankRow{TeamID: r.TeamID, StageTeamID: r.StageTeamID, Position: r.Position,
			Total: r.Total, Correct: r.Correct, Tiebreak: r.Tiebreak, Rank: rank}
	}
	if advanceCount == nil {
		return out
	}
	k := int(*advanceCount)
	if k >= len(out.Ranking) || k <= 0 {
		return out
	}
	// Kesme: k. grup (indeks k-1) ile k+1. grup (indeks k) aynı sıradaysa eşitlik vardır.
	if out.Ranking[k-1].Rank != out.Ranking[k].Rank {
		return out
	}
	tieRank := out.Ranking[k-1].Rank
	tie := &Tie{Rank: tieRank, Slots: k - (tieRank - 1)}
	for _, r := range out.Ranking {
		if r.Rank == tieRank {
			tie.TeamIDs = append(tie.TeamIDs, r.TeamID)
		}
	}
	out.Tie = tie
	return out
}

// computeResults oturumun etap sıralamasını veritabanından (iki toplu sorgu) hesaplar.
// withdrawn gruplar sıralamaya katılmaz.
func computeResults(r *repository.Repo, s *models.GameSession, stage *models.GameStage) (*StageResults, error) {
	sts, err := r.ListStageTeams(stage.ID)
	if err != nil {
		return nil, err
	}
	totals, err := r.StageTotals(stage.ID, s.ID)
	if err != nil {
		return nil, err
	}
	correct, err := r.CorrectCounts(s.ID)
	if err != nil {
		return nil, err
	}
	tiebreak, err := r.TiebreakTotals(s.ID)
	if err != nil {
		return nil, err
	}
	rows := make([]RankInput, 0, len(sts))
	for _, st := range sts {
		if st.Status == models.StageTeamWithdrawn {
			continue
		}
		rows = append(rows, RankInput{TeamID: st.TeamID, StageTeamID: st.ID, Position: st.Position,
			Total: totals[st.TeamID], Correct: correct[st.TeamID], Tiebreak: tiebreak[st.TeamID]})
	}
	res := Rank(rows, stage.AdvanceCount)
	return &res, applyWinner(&res, stage, s)
}

// advancingTeams ilerleyen grupları belirler. Kesme noktasında eşitlik varsa decision
// zorunludur: tam Slots adet, eşit gruptan, tekrarsız (PC §6.6).
func advancingTeams(res *StageResults, advanceCount *int16, decision []uuid.UUID) ([]uuid.UUID, error) {
	if advanceCount == nil {
		return nil, nil
	}
	k := int(*advanceCount)
	var out []uuid.UUID
	if res.Tie == nil {
		for i, row := range res.Ranking {
			if i < k {
				out = append(out, row.TeamID)
			}
		}
		return out, nil
	}
	if decision == nil {
		return nil, ErrTieUnresolved
	}
	inTie := map[uuid.UUID]bool{}
	for _, id := range res.Tie.TeamIDs {
		inTie[id] = true
	}
	if len(decision) != res.Tie.Slots {
		return nil, ErrValidation
	}
	chosen := map[uuid.UUID]bool{}
	for _, id := range decision {
		if !inTie[id] || chosen[id] {
			return nil, ErrValidation
		}
		chosen[id] = true
	}
	for _, row := range res.Ranking {
		if row.Rank < res.Tie.Rank || chosen[row.TeamID] {
			out = append(out, row.TeamID)
		}
	}
	return out, nil
}
