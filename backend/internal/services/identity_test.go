package services

import (
	"fmt"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// 400 kimliğin hepsi tekrarsızdır; ilk 20 grup eski kuralla (renk ve şekil+dolgu ayrı) aynıdır.
func TestIdentityAtCoversPaletteWithoutRepeats(t *testing.T) {
	seen := map[identity]bool{}
	for i := range identityCount {
		id := identityAt(i)
		require.False(t, seen[id], "kimlik %d tekrar etti: %+v", i, id)
		seen[id] = true
		require.NoError(t, validateIdentity(&id.Color, &id.Shape, &id.Fill))
	}
	for i := range 20 {
		fill := fillSolid
		if i >= 10 {
			fill = fillRing
		}
		assert.Equal(t, identity{fmt.Sprintf("team-%d", i+1), teamShapes[i%10], fill}, identityAt(i))
	}
}

func TestSuggestIdentityFor100Teams(t *testing.T) {
	var teams []models.GameTeam
	for range maxOpenTeams {
		c, sh, f := suggestIdentity(teams)
		require.NoError(t, identityClash(identities(teams), identity{c, sh, f}))
		teams = append(teams, models.GameTeam{Color: c, Shape: sh, Fill: f})
	}
	assert.Len(t, teams, 100)
}
