package services

import (
	"context"
	"fmt"
	"slices"
	"strconv"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"
)

// Bu dosya oyunun tek Excel sonuç dosyasıdır (PC §8.12): Sıralama, Soru analizi, Cevaplar, Puan
// hareketleri ve oynandıysa Oylamalar. Metinler dize hücresi olarak yazılır; "=" ile başlayan grup adı formül olmaz.

// sheetWriter bir sayfaya sırayla satır yazar (akış: büyük oyunda bellek sabit kalır).
type sheetWriter struct {
	sw  *excelize.StreamWriter
	row int
}

func newSheet(f *excelize.File, name string, head int, widths []float64, header ...any) (*sheetWriter, error) {
	if _, err := f.NewSheet(name); err != nil {
		return nil, fmt.Errorf("new sheet: %w", err)
	}
	sw, err := f.NewStreamWriter(name)
	if err != nil {
		return nil, fmt.Errorf("sheet writer: %w", err)
	}
	for i, w := range widths {
		if err := sw.SetColWidth(i+1, i+1, w); err != nil {
			return nil, fmt.Errorf("sheet width: %w", err)
		}
	}
	if err := sw.SetPanes(&excelize.Panes{Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft"}); err != nil {
		return nil, fmt.Errorf("sheet panes: %w", err)
	}
	for i, h := range header {
		header[i] = excelize.Cell{StyleID: head, Value: h}
	}
	w := &sheetWriter{sw: sw}
	return w, w.add(header...)
}

func (w *sheetWriter) add(cells ...any) error {
	w.row++
	if err := w.sw.SetRow("A"+strconv.Itoa(w.row), cells); err != nil {
		return fmt.Errorf("sheet row: %w", err)
	}
	return nil
}

func optionLabel(pos *int) string {
	if pos == nil || *pos < 0 || *pos > 25 {
		return ""
	}
	return string(rune('A' + *pos))
}

// answerLabel şık harfi ya da değer tahmini sayısıdır.
func answerLabel(x repository.AnswerExportRow) string {
	if x.Value != nil {
		return strconv.FormatFloat(*x.Value, 'f', -1, 64)
	}
	return optionLabel(x.OptionPos)
}

// stageExport bir etabın sonuç dosyası için okunmuş verisidir.
type stageExport struct {
	StageResultExport
	name      string
	sessionID uuid.UUID
	questions []repository.QuestionExportRow // "O mu bu mu" hariç
	versus    []repository.VersusExportRow
	answers   map[uuid.UUID]map[int]repository.AnswerExportRow // grup → soru sırası
}

func loadStageExports(r *repository.Repo, res *GameResults, lang string) ([]stageExport, error) {
	out := make([]stageExport, 0, len(res.Stages))
	for _, st := range res.Stages {
		e := stageExport{StageResultExport: st, answers: map[uuid.UUID]map[int]repository.AnswerExportRow{}}
		if e.name, _ = st.Title.Resolve(lang, res.Game.DefaultLocale); e.name == "" {
			e.name = strconv.Itoa(int(st.Position) + 1)
		}
		sess, err := r.LatestSessionOfStage(st.StageID)
		switch {
		case err != nil && mapRepoErr(err) == ErrNotFound:
			out = append(out, e)
			continue
		case err != nil:
			return nil, err
		}
		e.sessionID = sess.ID
		if e.questions, err = r.SessionQuestionsExport(sess.ID); err != nil {
			return nil, err
		}
		all := len(e.questions)
		e.questions = slices.DeleteFunc(e.questions, func(q repository.QuestionExportRow) bool { return q.Type == questiontypes.Versus })
		if len(e.questions) < all {
			if e.versus, err = r.SessionVersusExport(sess.ID); err != nil {
				return nil, err
			}
		}
		err = r.StreamAnswers(sess.ID, func(x repository.AnswerExportRow) error {
			if e.answers[x.TeamID] == nil {
				e.answers[x.TeamID] = map[int]repository.AnswerExportRow{}
			}
			e.answers[x.TeamID][x.Ordinal] = x
			return nil
		})
		if err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, nil
}

// ResultsXLSX oyunun sonuç dosyasını üretir. lang başlıkların ve içeriğin dilidir; boşsa oyunun
// varsayılan dili. Her etabın iptal edilmemiş en son oturumu kullanılır (GameResults ile aynı).
func (s *Studio) ResultsXLSX(ctx context.Context, gameID uuid.UUID, lang string) ([]byte, error) {
	res, err := s.GameResults(ctx, gameID)
	if err != nil {
		return nil, err
	}
	if lang == "" {
		lang = res.Game.DefaultLocale
	}
	r := s.store.Repo(ctx)
	stages, err := loadStageExports(r, res, lang)
	if err != nil {
		return nil, err
	}

	f := excelize.NewFile()
	defer f.Close()
	style := func(st excelize.Style) int {
		if err != nil {
			return 0
		}
		var id int
		id, err = f.NewStyle(&st)
		return id
	}
	head := style(excelize.Style{Font: &excelize.Font{Bold: true}, Fill: excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"E8E3D5"}}})
	okCell := style(excelize.Style{Font: &excelize.Font{Color: "1F6B3A"}})
	badCell := style(excelize.Style{Font: &excelize.Font{Color: "A3262A"}})
	percent := style(excelize.Style{NumFmt: 9})
	if err != nil {
		return nil, fmt.Errorf("results style: %w", err)
	}

	for _, write := range []func() error{
		func() error { return writeRanking(f, lang, res.Game.DefaultLocale, head, stages) },
		func() error { return writeAnalysis(f, lang, res.Game.DefaultLocale, head, percent, stages) },
		func() error { return writeAnswerGrid(f, lang, res.Game.DefaultLocale, head, okCell, badCell, stages) },
		func() error { return writeScoreEvents(r, f, lang, res.Game.DefaultLocale, head, stages) },
		func() error { return writeVersus(f, lang, res.Game.DefaultLocale, head, stages) },
	} {
		if err := write(); err != nil {
			return nil, err
		}
	}
	if err := f.DeleteSheet("Sheet1"); err != nil {
		return nil, fmt.Errorf("results sheet: %w", err)
	}
	f.SetActiveSheet(0)
	buf, err := f.WriteToBuffer()
	if err != nil {
		return nil, fmt.Errorf("write results: %w", err)
	}
	return buf.Bytes(), nil
}

func flushSheet(w *sheetWriter) error {
	if err := w.sw.Flush(); err != nil {
		return fmt.Errorf("flush sheet: %w", err)
	}
	return nil
}

func writeRanking(f *excelize.File, lang, def string, head int, stages []stageExport) error {
	w, err := newSheet(f, pick(lang, "Sıralama", "Ranking"), head, []float64{22, 8, 30, 10, 10, 16, 14},
		pick(lang, "Etap", "Stage"), pick(lang, "Sıra", "Rank"), pick(lang, "Grup", "Team"), pick(lang, "Puan", "Points"),
		pick(lang, "Doğru", "Correct"), pick(lang, "Eşitlik puanı", "Tiebreak points"), pick(lang, "Durum", "Status"))
	if err != nil {
		return err
	}
	for _, st := range stages {
		for _, row := range st.Ranking {
			name, _ := row.Name.Resolve(lang, def)
			var rank any
			status := ""
			if row.Rank != nil {
				rank = *row.Rank
			} else {
				status = pick(lang, "Çekildi", "Withdrawn")
			}
			if err := w.add(st.name, rank, name, row.Total, row.CorrectCount, row.Tiebreak, status); err != nil {
				return err
			}
		}
	}
	return flushSheet(w)
}

func writeAnalysis(f *excelize.File, lang, def string, head, percent int, stages []stageExport) error {
	header := []any{pick(lang, "Etap", "Stage"), pick(lang, "Soru no", "No"), pick(lang, "Soru", "Question"), pick(lang, "Doğru cevap", "Correct answer"),
		pick(lang, "Cevap veren", "Answered"), pick(lang, "Doğru", "Correct"), pick(lang, "Başarı", "Success"),
		pick(lang, "Ort. süre (sn)", "Avg. time (s)"), pick(lang, "Durum", "Status")}
	widths := []float64{22, 9, 60, 14, 12, 9, 9, 14, 16}
	for i := range importMaxOptions {
		header, widths = append(header, optionLabel(&i)), append(widths, 6)
	}
	w, err := newSheet(f, pick(lang, "Soru analizi", "Question analysis"), head, widths, header...)
	if err != nil {
		return err
	}
	for _, st := range stages {
		for _, q := range st.questions {
			text, _ := q.Text.Resolve(lang, def)
			correct := q.CorrectLetters
			if q.Type == questiontypes.TrueFalse {
				for i, l := range questiontypes.TrueFalseLabels {
					if correct == optionLabel(&i) {
						correct += " (" + pick(lang, l[models.LocaleTR], l[models.LocaleEN]) + ")"
						break
					}
				}
			}
			if q.CorrectValue != nil {
				correct = strconv.FormatFloat(*q.CorrectValue, 'f', -1, 64)
			}
			var stats answerStats
			for _, byOrdinal := range st.answers {
				if a, ok := byOrdinal[q.Ordinal]; ok {
					stats.add(a)
				}
			}
			row := []any{st.name, q.Ordinal, stripEmphasis(text), correct, stats.Answered, nil, nil, nil, questionStatus(lang, q)}
			if q.Status == models.SQRevealed {
				row[5] = stats.Correct
				if stats.Answered > 0 {
					row[6] = excelize.Cell{StyleID: percent, Value: float64(stats.Correct) / float64(stats.Answered)}
				}
			}
			if ms := stats.AvgMS(); ms != nil {
				row[7] = float64(*ms/100) / 10
			}
			if q.CorrectValue == nil {
				for _, n := range stats.Picks {
					row = append(row, n)
				}
			}
			if err := w.add(row...); err != nil {
				return err
			}
		}
	}
	return flushSheet(w)
}

func questionStatus(lang string, q repository.QuestionExportRow) string {
	switch {
	case q.Status == models.SQSkipped:
		return pick(lang, "Atlandı", "Skipped")
	case q.Status == models.SQVoided:
		return pick(lang, "İptal edildi", "Voided")
	case q.Status != models.SQRevealed:
		return pick(lang, "Sürüyor", "In progress")
	case q.Tiebreak:
		return pick(lang, "Eşitlik turu", "Tiebreak")
	}
	return ""
}

// writeAnswerGrid grup × soru tablosudur. Yalnız açılmış soruda ✓/✗ vardır; cevapsız soru "–".
func writeAnswerGrid(f *excelize.File, lang, def string, head, okCell, badCell int, stages []stageExport) error {
	// Sütunlar soru sırasıyla adlanır; aradaki oylamanın sütunu yoktur.
	var ordinals []int
	for _, st := range stages {
		for _, q := range st.questions {
			ordinals = append(ordinals, q.Ordinal)
		}
	}
	slices.Sort(ordinals)
	ordinals = slices.Compact(ordinals)
	header, widths := []any{pick(lang, "Etap", "Stage"), pick(lang, "Grup", "Team")}, []float64{22, 30}
	for _, n := range ordinals {
		header, widths = append(header, pick(lang, "S", "Q")+strconv.Itoa(n)), append(widths, 8)
	}
	header, widths = append(header, pick(lang, "Doğru", "Correct"), pick(lang, "Puan", "Points")), append(widths, 9, 9)
	w, err := newSheet(f, pick(lang, "Cevaplar", "Answers"), head, widths, header...)
	if err != nil {
		return err
	}
	for _, st := range stages {
		for _, team := range st.Ranking {
			name, _ := team.Name.Resolve(lang, def)
			row := []any{st.name, name}
			for _, n := range ordinals {
				i := slices.IndexFunc(st.questions, func(q repository.QuestionExportRow) bool { return q.Ordinal == n })
				if i < 0 {
					row = append(row, nil)
					continue
				}
				q := st.questions[i]
				a, ok := st.answers[team.TeamID][q.Ordinal]
				switch {
				case !ok:
					row = append(row, "–")
				case q.Status != models.SQRevealed:
					row = append(row, answerLabel(a))
				case a.Correct:
					row = append(row, excelize.Cell{StyleID: okCell, Value: answerLabel(a) + " ✓"})
				default:
					row = append(row, excelize.Cell{StyleID: badCell, Value: answerLabel(a) + " ✗"})
				}
			}
			if err := w.add(append(row, team.CorrectCount, team.Total)...); err != nil {
				return err
			}
		}
	}
	return flushSheet(w)
}

func writeScoreEvents(r *repository.Repo, f *excelize.File, lang, def string, head int, stages []stageExport) error {
	w, err := newSheet(f, pick(lang, "Puan hareketleri", "Score changes"), head, []float64{8, 20, 22, 30, 14, 8, 9, 40, 12, 14},
		pick(lang, "No", "No"), pick(lang, "Zaman", "Time"), pick(lang, "Etap", "Stage"), pick(lang, "Grup", "Team"), pick(lang, "Tür", "Type"),
		pick(lang, "Puan", "Points"), pick(lang, "Soru no", "Question"), pick(lang, "Gerekçe", "Reason"), pick(lang, "Yapan", "By"),
		pick(lang, "Geri alınan no", "Reverses no"))
	if err != nil {
		return err
	}
	kinds := map[string]string{models.ScoreKindAnswer: pick(lang, "Cevap", "Answer"), models.ScoreKindManual: pick(lang, "Elle", "Manual"),
		models.ScoreKindReversal: pick(lang, "Geri alma", "Reversal"), models.ScoreKindCarryIn: pick(lang, "Devreden", "Carried over")}
	actors := map[string]string{models.ActorSystem: pick(lang, "Sistem", "System"), models.ActorHost: pick(lang, "Sunucu", "Host"),
		models.ActorAdmin: pick(lang, "Yönetici", "Admin")}
	for _, st := range stages {
		if st.sessionID == uuid.Nil {
			continue
		}
		err := r.StreamScoreEvents(st.sessionID, func(x repository.ScoreEventExportRow) error {
			team, _ := x.TeamName.Resolve(lang, def)
			row := []any{x.Seq, fmtTime(x.CreatedAt), st.name, team, kinds[x.Kind], x.Delta, nil, nil, actors[x.ActorType], nil}
			if x.QuestionOrdinal != nil {
				row[6] = *x.QuestionOrdinal
			}
			if x.Reason != nil {
				row[7] = *x.Reason
			}
			if x.ReversesSeq != nil {
				row[9] = *x.ReversesSeq
			}
			return w.add(row...)
		})
		if err != nil {
			return err
		}
	}
	return flushSheet(w)
}

// writeVersus "O mu bu mu" eşleşmelerini yazar; oylama oynanmadıysa sayfa yoktur.
func writeVersus(f *excelize.File, lang, def string, head int, stages []stageExport) error {
	if !slices.ContainsFunc(stages, func(st stageExport) bool { return len(st.versus) > 0 }) {
		return nil
	}
	w, err := newSheet(f, pick(lang, "Oylamalar", "Votes"), head, []float64{22, 9, 40, 7, 10, 30, 30, 9, 9, 30, 18},
		pick(lang, "Etap", "Stage"), pick(lang, "Soru no", "No"), pick(lang, "Soru", "Question"), pick(lang, "Tur", "Round"), pick(lang, "Eşleşme", "Match"),
		pick(lang, "Giriş A", "Entry A"), pick(lang, "Giriş B", "Entry B"), pick(lang, "A oyu", "Votes A"), pick(lang, "B oyu", "Votes B"),
		pick(lang, "Kazanan", "Winner"), pick(lang, "Karar", "Decided by"))
	if err != nil {
		return err
	}
	decided := map[string]string{models.DecidedVotes: pick(lang, "Oylama", "Votes"), models.DecidedCoin: pick(lang, "Kura", "Coin toss"),
		models.DecidedHost: pick(lang, "Sunucu", "Host"), models.DecidedBye: pick(lang, "Tur atladı", "Bye")}
	for _, st := range stages {
		n, ordinal := 0, 0
		for _, m := range st.versus {
			if m.Ordinal != ordinal {
				n, ordinal = 0, m.Ordinal
			}
			question, _ := m.Question.Resolve(lang, def)
			a, _ := m.EntryA.Resolve(lang, def)
			b, _ := m.EntryB.Resolve(lang, def)
			winner, _ := m.Winner.Resolve(lang, def)
			row := []any{st.name, m.Ordinal, stripEmphasis(question), m.Round, nil, a, nil, nil, nil, winner, decided[m.DecidedBy]}
			if m.DecidedBy != models.DecidedBye { // tur atlayan oylanmadı: eşleşme numarası ve oyu yok
				n++
				row[4], row[6], row[7], row[8] = n, b, m.VotesA, m.VotesB
			}
			if err := w.add(row...); err != nil {
				return err
			}
		}
	}
	return flushSheet(w)
}
