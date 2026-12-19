package services

import (
	"bytes"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/require"
	"github.com/xuri/excelize/v2"
)

func (e *env) workbook(lang string) *excelize.File {
	e.t.Helper()
	b, err := NewStudio(StudioOptions{Store: testStore, Clock: e.clock}).ResultsXLSX(e.ctx, e.game.ID, lang)
	require.NoError(e.t, err)
	x, err := excelize.OpenReader(bytes.NewReader(b))
	require.NoError(e.t, err)
	return x
}

// TestVersusResults: oylama soru istatistiğine ve ilk üç sayfaya girmez; kendi sayfası ve özet satırı vardır.
func TestVersusResults(t *testing.T) {
	e := summaryEnv(t, envOpts{})
	makeVersus(e, e.qs[0][0].ID, 3)
	e.open(0)
	e.must(ActionShowQuestion)
	e.playMatch(1) // 1-2
	e.must(ActionNextMatch)
	e.must(ActionStartTimer)
	e.must(ActionReveal)
	e.must(ActionResolveTie, tieMode("coin", nil))
	champion := ""
	for _, g := range e.entriesOf(e.qs[0][0].ID) {
		if g.ID == *e.match().WinnerEntryID {
			champion = g.Text["tr"]
		}
	}
	playTimed(t, e, [2]int{0, 0}, [2]int{1, 1})
	sum := e.finish()

	require.Len(t, sum.VersusWinners, 1)
	require.Equal(t, champion, sum.VersusWinners[0].Winner["tr"])
	require.Equal(t, 1, sum.VersusWinners[0].Ordinal)
	require.Equal(t, 2, sum.Hardest.Ordinal, "oylama soru bulgusu olmaz")
	require.Equal(t, 1, e.finding(sum, 0).Questions)
	require.Equal(t, 1, sum.Correct)

	x := e.workbook("tr")
	require.Equal(t, []string{"Sıralama", "Soru analizi", "Cevaplar", "Puan hareketleri", "Oylamalar"}, x.GetSheetList())
	rows := func(sheet string) [][]string {
		out, err := x.GetRows(sheet)
		require.NoError(t, err)
		return out
	}
	require.Len(t, rows("Soru analizi"), 2)
	require.Equal(t, []string{"Etap", "Grup", "S2", "Doğru", "Puan"}, rows("Cevaplar")[0])
	votes := rows("Oylamalar")
	require.Len(t, votes, 4, "başlık, 2 eşleşme, 1 tur atlayan")
	decided := map[string][]string{}
	for _, r := range votes[1:] {
		decided[r[10]] = r[3:10]
	}
	require.Len(t, decided["Oylama"], 7)
	require.Equal(t, []string{"1", "1"}, decided["Oylama"][:2])
	require.Equal(t, []string{"1", "2"}, decided["Oylama"][4:6])
	require.Equal(t, decided["Oylama"][3], decided["Oylama"][6], "B kazandı")
	require.Equal(t, []string{"2", "2"}, decided["Kura"][:2])
	require.Equal(t, []string{"0", "0", champion}, decided["Kura"][4:7])
	require.Equal(t, []string{"1", "", "GIRIS-A", "", "", "", "GIRIS-A"}, decided["Tur atladı"])
}

// TestVersusResultsSkipped: yarıda bırakılan oylamanın kazananı yoktur; sonuçlanan eşleşmesi dosyada kalır.
func TestVersusResultsSkipped(t *testing.T) {
	e := summaryEnv(t, envOpts{})
	makeVersus(e, e.qs[0][0].ID, 4)
	e.open(0)
	e.must(ActionShowQuestion)
	e.playMatch(0)
	e.must(ActionSkip)
	playTimed(t, e, [2]int{0, 0})
	sum := e.finish()
	require.Empty(t, sum.VersusWinners)
	rows, err := e.workbook("en").GetRows("Votes")
	require.NoError(t, err)
	require.Len(t, rows, 2)
}

func (e *env) entriesOf(qid any) []models.GameEntry {
	e.t.Helper()
	var out []models.GameEntry
	require.NoError(e.t, e.db.Where("game_question_id = ?", qid).Order("position").Find(&out).Error)
	return out
}
