package services

import (
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestBuildBracket(t *testing.T) {
	for _, tc := range []struct{ n, matches, rounds, byes int }{
		{2, 1, 1, 0}, {3, 2, 2, 1}, {4, 3, 2, 0}, {5, 4, 3, 3}, {6, 5, 3, 2}, {7, 6, 3, 1},
		{8, 7, 3, 0}, {9, 8, 4, 7}, {12, 11, 4, 4}, {15, 14, 4, 1}, {16, 15, 4, 0},
	} {
		ids := make([]uuid.UUID, tc.n)
		for i := range ids {
			ids[i] = uuid.New()
		}
		ms := buildBracket(uuid.New(), ids)
		var byes, rounds int
		seen := map[uuid.UUID]int{}
		for _, m := range ms {
			rounds = max(rounds, int(m.Round))
			if m.DecidedBy != nil {
				require.Equal(t, models.DecidedBye, *m.DecidedBy)
				require.Nil(t, m.EntryBID)
				require.Equal(t, ids[byes], *m.EntryAID, "bay'i ilk girişler alır")
				byes++
			}
			if m.Round == 1 {
				seen[*m.EntryAID]++
				if m.EntryBID != nil {
					seen[*m.EntryBID]++
				}
			}
		}
		require.Equal(t, tc.byes, byes, tc.n)
		require.Equal(t, tc.rounds, rounds, tc.n)
		require.Len(t, ms, tc.matches+tc.byes, tc.n)
		require.Len(t, seen, tc.n, "her giriş 1. turda tam bir kez")

		// Oynat: her eşleşmede B (yoksa hata) kazanır; N−1 eşleşmede tek şampiyon kalır, elenen geri dönmez.
		out, played, last := map[uuid.UUID]bool{}, 0, -1
		for i := nextMatch(ms); i >= 0; i = nextMatch(ms) {
			m := ms[i]
			require.NotNil(t, m.EntryAID)
			require.NotNil(t, m.EntryBID)
			require.False(t, out[*m.EntryAID] || out[*m.EntryBID])
			out[*m.EntryAID] = true
			last = decideMatch(ms, i, *m.EntryBID, models.DecidedVotes)
			played++
		}
		require.Equal(t, tc.matches, played, tc.n)
		require.Equal(t, -1, last, "son eşleşme finaldir")
		require.Len(t, out, tc.n-1)
		require.Equal(t, ids[tc.n-1], *ms[len(ms)-1].WinnerEntryID)
	}
}
