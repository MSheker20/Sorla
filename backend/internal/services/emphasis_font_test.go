package services

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

func TestStripEmphasis(t *testing.T) {
	for in, want := range map[string]string{
		"Hangisi **değildir**?":   "Hangisi değildir?",
		"**a** **b** *c* ***d***": "a b c d",
		"2*3*4 ve 5 * 6 * 7":      "2*3*4 ve 5 * 6 * 7",
		"**açık kalan":            "**açık kalan",
	} {
		require.Equal(t, want, stripEmphasis(in))
	}
}

// TestQuestionFont: sorunun yazı tipi yalnız display görünümünde vardır; play almaz (PC §5.1).
func TestQuestionFont(t *testing.T) {
	e := newEnv(t, envOpts{})
	e.open(0)
	require.NoError(t, e.db.Exec(`UPDATE game_questions SET font = 'lora' WHERE id = ?`, e.qs[0][0].ID).Error)
	e.must(ActionShowQuestion)
	dv, _ := publicJSON(t, e, AudienceDisplay, 0)
	require.Equal(t, "lora", dv.Question.Font)
	_, pj := publicJSON(t, e, AudiencePlay, 0)
	require.False(t, strings.Contains(pj, `"font"`))
}
