package services

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
	"github.com/xuri/excelize/v2"
)

// Bu dosya yarışmanın hazır gruplarını Excel/CSV ile eklemektir (PC §8.4). Dosyada yalnız grup adları
// vardır (dil başına bir sütun); renk, şekil ve giriş kodu tek tek eklemedeki gibi atanır.

var (
	teamNameLabel = [2]string{"Grup adı", "Team name"}
	teamSheetName = [2]string{"Gruplar", "Teams"}
	// teamLocaleNames sütun başlığında parantez içindeki dil adıdır: ilki şablona yazılır.
	teamLocaleNames = map[string][]string{models.LocaleTR: {"Türkçe", "Turkish", "tr"}, models.LocaleEN: {"English", "İngilizce", "en"}}
)

// teamColumn "Grup adı (English)" başlığının dilini döner; parantezsiz başlık varsayılan dildedir.
func teamColumn(header, def string) (string, bool) {
	if !matchesAny(header, teamNameLabel) && !matchesAny(header, [2]string{"Grup", "Team"}) {
		return "", false
	}
	_, lang, ok := strings.Cut(header, "(")
	if !ok {
		return def, true
	}
	lang = normLabel(strings.TrimSuffix(strings.TrimSpace(lang), ")"))
	for l, names := range teamLocaleNames {
		if slices.ContainsFunc(names, func(n string) bool { return normLabel(n) == lang }) {
			return l, true
		}
	}
	return "", false
}

// TeamTemplateXLSX yarışmanın dillerine göre boş grup şablonudur.
func TeamTemplateXLSX(q *models.Competition, lang string) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()
	head, text, _, err := templateStyles(f)
	if err != nil {
		return nil, err
	}
	sheet := pick(lang, teamSheetName[0], teamSheetName[1])
	if err := f.SetSheetName("Sheet1", sheet); err != nil {
		return nil, fmt.Errorf("team template: %w", err)
	}
	locales := []string{q.DefaultLocale}
	for _, l := range q.ContentLocales {
		if l != q.DefaultLocale {
			locales = append(locales, l)
		}
	}
	for i, l := range locales {
		col := string(rune('A' + i))
		title := pick(lang, teamNameLabel[0], teamNameLabel[1])
		if len(locales) > 1 {
			title += " (" + teamLocaleNames[l][0] + ")"
		}
		dv := excelize.NewDataValidation(true)
		dv.Sqref = fmt.Sprintf("%s2:%s%d", col, col, maxTeamsPerCompetition+1)
		if err := dv.SetRange(0, ruleTitle.max, excelize.DataValidationTypeTextLength, excelize.DataValidationOperatorBetween); err != nil {
			return nil, fmt.Errorf("team template: %w", err)
		}
		for _, step := range []error{
			f.SetColWidth(sheet, col, col, 40), f.SetColStyle(sheet, col, text), f.AddDataValidation(sheet, dv),
			f.SetCellStr(sheet, col+"1", title), f.SetCellStyle(sheet, col+"1", col+"1", head),
		} {
			if step != nil {
				return nil, fmt.Errorf("team template: %w", step)
			}
		}
	}
	if err := f.SetPanes(sheet, &excelize.Panes{Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft"}); err != nil {
		return nil, fmt.Errorf("team template: %w", err)
	}
	buf, err := f.WriteToBuffer()
	if err != nil {
		return nil, fmt.Errorf("write team template: %w", err)
	}
	return buf.Bytes(), nil
}

// parseTeams dosyadaki grup adlarını okur ve doğrular. existing aynı adın ikinci kez eklenmesini önler
// (dosya yanlışlıkla iki kez yüklenirse gruplar çoğalmasın).
func parseTeams(q *models.Competition, existing []models.CompetitionTeam, data []byte) ([]models.LocalizedText, *importCtx) {
	ic := &importCtx{comp: &models.Quiz{ContentLocales: q.ContentLocales, DefaultLocale: q.DefaultLocale}}
	sheets := ic.read(data)
	if ic.errsAll > 0 {
		return nil, ic
	}
	for _, extra := range sheets[1:] {
		ic.addAt(extra.name, 0, "", CodeUnknownSheet)
	}
	sh := &sheets[0]
	cols := map[string]int{}
	for i, h := range sh.header {
		filled := slices.ContainsFunc(sh.rows, func(r importRow) bool { return i < len(r.cells) && strings.TrimSpace(r.cells[i]) != "" })
		if strings.TrimSpace(h) == "" && !filled {
			continue
		}
		l, ok := teamColumn(h, q.DefaultLocale)
		if !ok {
			ic.addAt(sh.name, sh.headerLine, fmt.Sprintf("#%d", i+1), CodeUnknownColumn)
			continue
		}
		if _, dup := cols[l]; dup {
			ic.addAt(sh.name, sh.headerLine, strings.TrimSpace(h), CodeDuplicateColumn)
		}
		cols[l] = i
	}
	def, ok := cols[q.DefaultLocale]
	if !ok && ic.errsAll == 0 {
		ic.addAt(sh.name, sh.headerLine, teamNameLabel[0], CodeMissingColumn)
	}
	if ic.errsAll > 0 {
		return nil, ic
	}

	seen := map[string]bool{}
	for _, t := range existing {
		seen[strings.ToLower(t.Name[q.DefaultLocale])] = true
	}
	var names []models.LocalizedText
	for _, row := range sh.rows {
		if len(row.cells) > len(sh.header) {
			ic.addAt(sh.name, row.line, "", CodeTooManyColumns)
			continue
		}
		raw, col := models.LocalizedText{}, def
		for l, i := range cols {
			if i < len(row.cells) && strings.TrimSpace(row.cells[i]) != "" {
				raw[l] = row.cells[i]
				if len([]rune(strings.TrimSpace(row.cells[i]))) > ruleTitle.max {
					col = i
				}
			}
		}
		name, err := normalizeText(raw, ruleTitle, q.ContentLocales, q.DefaultLocale)
		code := ""
		switch {
		case err != nil && col != def, err != nil && len([]rune(strings.TrimSpace(raw[q.DefaultLocale]))) > ruleTitle.max:
			code = CodeTooLong
		case err != nil:
			code = Code(err)
		case seen[strings.ToLower(name[q.DefaultLocale])]:
			code = ErrTeamNameTaken.Code
		}
		if code != "" {
			ic.addAt(sh.name, row.line, strings.TrimSpace(sh.header[col]), code)
			continue
		}
		seen[strings.ToLower(name[q.DefaultLocale])] = true
		names = append(names, name)
	}
	if len(sh.rows) == 0 {
		ic.add(0, "", CodeEmptyFile)
	}
	if ic.errsAll == 0 && len(existing)+len(names) > maxTeamsPerCompetition {
		ic.add(0, "", ErrTeamLimit.Code)
	}
	return names, ic
}

// ImportCompetitionTeams dosyadaki grupları listenin sonuna ekler. commit=false önizlemedir; commit=true
// tek transaction'dadır: tek hata varsa hiçbir grup yazılmaz.
func (s *Studio) ImportCompetitionTeams(ctx context.Context, competitionID uuid.UUID, data []byte, commit bool) (*ImportResult, error) {
	if !commit {
		r := s.store.Repo(ctx)
		q, err := r.FindCompetition(competitionID)
		if err != nil {
			return nil, mapRepoErr(err)
		}
		existing, err := r.ListCompetitionTeams(competitionID)
		if err != nil {
			return nil, err
		}
		names, ic := parseTeams(&q.Competition, existing, data)
		return ic.result(len(names)), nil
	}
	var res *ImportResult
	err := s.teamTx(ctx, competitionID, func(r *repository.Repo, q *models.Competition) error {
		existing, err := r.ListCompetitionTeams(competitionID)
		if err != nil {
			return err
		}
		names, ic := parseTeams(q, existing, data)
		res = ic.result(len(names))
		if res.ErrorCount > 0 {
			return nil
		}
		for _, name := range names {
			t, err := s.addTeam(r, q, TeamInput{Name: name})
			if err != nil {
				return err
			}
			res.Imported = append(res.Imported, t.ID)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return res, nil
}
