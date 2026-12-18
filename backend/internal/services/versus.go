package services

import (
	"crypto/rand"
	"fmt"
	"math/big"
	"slices"

	"github.com/MSheker20/Sorla/backend/internal/models"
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
