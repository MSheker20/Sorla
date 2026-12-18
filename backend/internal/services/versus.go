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
