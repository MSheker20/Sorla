package services

import (
	"context"
	"encoding/json"
	"fmt"
	"strconv"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/pkg/csvsafe"
	"github.com/google/uuid"
)

// Bu dosya admin dışa aktarma servisidir (PC §8.12, §10.4). Dışa aktarma admin yüzeyidir: doğru
// şık ve açıklama görünür; play/display/host DTO'larıyla ilgisi yoktur.
//
// CSV kuralları: tüm METİN hücreleri csvsafe.Text ile yazılır (her zaman tırnaklı; `=`, `+`, `-`,
// `@`, TAB, CR ile başlayana ve `,`/`;`/TAB/satır sonu sonrası tetikleyiciyle başlayan alt alana
// `'`); gerçek sayı sütunları (total, delta, response_ms…) csvsafe.Int ile tırnaksız yazılır ve
// kaçırılmaz (negatif puan sayı kalır). Zamanlar Europe/Istanbul, `YYYY-MM-DD HH:MM:SS`.

// istanbul sabit dışa aktarma saat dilimidir (S18). tzdata yoksa Türkiye'nin kalıcı UTC+3 ofsetine düşülür.
var istanbul = func() *time.Location {
	if l, err := time.LoadLocation("Europe/Istanbul"); err == nil {
		return l
	}
	return time.FixedZone("Europe/Istanbul", 3*3600)
}()

func fmtTime(t time.Time) string { return t.In(istanbul).Format("2006-01-02 15:04:05") }

// csvFlushEvery akış sırasında kaç satırda bir tampon boşaltılır.
const csvFlushEvery = 256

// ---- sonuçlar

// ResultRow bir grubun bir etaptaki sonuç satırıdır. Rank çekilmiş (withdrawn) grupta nil'dir.
type ResultRow struct {
	TeamID       uuid.UUID
	Name         models.LocalizedText
	Total        int
	CorrectCount int
	Rank         *int
	Status       string
}

// StageResultExport bir etabın sonuçlarıdır; oturumu olmayan etapta Ranking boştur.
type StageResultExport struct {
	StageID       uuid.UUID
	Position      int16
	Title         models.LocalizedText
	Status        string
	Ranking       []ResultRow
	TieResolution json.RawMessage
}

// CompetitionResults yarışmanın etap bazlı sonuçlarıdır.
type CompetitionResults struct {
	Competition *models.Competition
	Stages      []StageResultExport
}

// Results yarışmanın etap sonuçlarını hesaplar. Her etap için kesinleşmiş ya da açık en son oturum
// kullanılır (puanlar her seferinde olaylardan hesaplanır, S07).
func (s *Studio) CompetitionResults(ctx context.Context, competitionID uuid.UUID) (*CompetitionResults, error) {
	r := s.store.Repo(ctx)
	c, err := r.FindCompetition(competitionID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	stages, err := r.ListStages(competitionID)
	if err != nil {
		return nil, fmt.Errorf("list stages: %w", err)
	}
	teams, err := r.ListCompetitionTeams(competitionID)
	if err != nil {
		return nil, fmt.Errorf("list teams: %w", err)
	}
	names := make(map[uuid.UUID]models.LocalizedText, len(teams))
	for _, t := range teams {
		names[t.ID] = t.Name
	}
	out := &CompetitionResults{Competition: c, Stages: make([]StageResultExport, 0, len(stages))}
	for _, st := range stages {
		row := StageResultExport{StageID: st.ID, Position: st.Position, Title: st.Title, Status: st.Status, Ranking: []ResultRow{}}
		sess, err := r.LatestSessionOfStage(st.ID)
		if err != nil {
			if mapRepoErr(err) == ErrNotFound {
				out.Stages = append(out.Stages, row)
				continue
			}
			return nil, err
		}
		if len(sess.TieResolution) > 0 {
			row.TieResolution = json.RawMessage(sess.TieResolution)
		}
		sts, err := r.ListStageTeams(st.ID)
		if err != nil {
			return nil, err
		}
		totals, err := r.StageTotals(st.ID, sess.ID)
		if err != nil {
			return nil, err
		}
		correct, err := r.CorrectCounts(sess.ID)
		if err != nil {
			return nil, err
		}
		var in []RankInput
		var withdrawn []StageTeamLite
		for _, t := range sts {
			if t.Status == models.StageTeamWithdrawn {
				withdrawn = append(withdrawn, StageTeamLite{TeamID: t.TeamID, Status: t.Status})
				continue
			}
			in = append(in, RankInput{TeamID: t.TeamID, StageTeamID: t.ID, Position: t.Position, Total: totals[t.TeamID], Correct: correct[t.TeamID]})
		}
		for _, rr := range Rank(in, nil).Ranking {
			rank := rr.Rank
			row.Ranking = append(row.Ranking, ResultRow{TeamID: rr.TeamID, Name: names[rr.TeamID], Total: rr.Total,
				CorrectCount: rr.Correct, Rank: &rank, Status: models.StageTeamActive})
		}
		for _, w := range withdrawn {
			row.Ranking = append(row.Ranking, ResultRow{TeamID: w.TeamID, Name: names[w.TeamID], Total: totals[w.TeamID],
				CorrectCount: correct[w.TeamID], Status: w.Status})
		}
		out.Stages = append(out.Stages, row)
	}
	return out, nil
}

// StageTeamLite çekilmiş grubun özetidir.
type StageTeamLite struct {
	TeamID uuid.UUID
	Status string
}

func flushEvery(w *csvsafe.Writer, n int) error {
	if n%csvFlushEvery == 0 {
		w.Flush()
	}
	return w.Error()
}

// WriteResultsCSV results.csv gövdesini (başlık dahil) yazar. Metinler yarışmanın varsayılan dilindedir.
func WriteResultsCSV(w *csvsafe.Writer, res *CompetitionResults) error {
	def := res.Competition.DefaultLocale
	if err := w.Write(header("stage_position", "stage_title", "rank", "team_name", "total", "correct_count", "status")...); err != nil {
		return err
	}
	n := 0
	for _, st := range res.Stages {
		title, _ := st.Title.Resolve(def, def)
		for _, r := range st.Ranking {
			name, _ := r.Name.Resolve(def, def)
			rank := csvsafe.Empty()
			if r.Rank != nil {
				rank = csvsafe.Int(*r.Rank)
			}
			n++
			if err := w.Write(csvsafe.Int(int(st.Position)+1), csvsafe.Text(title), rank, csvsafe.Text(name),
				csvsafe.Int(r.Total), csvsafe.Int(r.CorrectCount), csvsafe.Text(r.Status)); err != nil {
				return err
			}
			if err := flushEvery(w, n); err != nil {
				return err
			}
		}
	}
	w.Flush()
	return w.Error()
}

func itoa(n int) string { return strconv.Itoa(n) }

// header başlık satırını metin hücreleri olarak döner.
func header(names ...string) []csvsafe.Field {
	out := make([]csvsafe.Field, len(names))
	for i, n := range names {
		out[i] = csvsafe.Text(n)
	}
	return out
}

// ---- oturum CSV'leri

// SessionExport oturum CSV'lerinin bağlamıdır.
type SessionExport struct {
	Session     *models.GameSession
	Competition *models.Competition
}

// SessionForExport oturumu ve yarışmasını doğrular (yoksa ErrNotFound); akış başlamadan önce çağrılır.
func (s *Studio) SessionForExport(ctx context.Context, sessionID uuid.UUID) (*SessionExport, error) {
	r := s.store.Repo(ctx)
	sess, err := r.FindSession(sessionID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	c, err := r.FindCompetition(sess.CompetitionID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	return &SessionExport{Session: sess, Competition: c}, nil
}

func optionLabel(pos *int) string {
	if pos == nil || *pos < 0 || *pos > 25 {
		return ""
	}
	return string(rune('A' + *pos))
}

// StreamAnswersCSV answers.csv gövdesini (başlık dahil) satır satır yazar.
func (s *Studio) StreamAnswersCSV(ctx context.Context, se *SessionExport, w *csvsafe.Writer) error {
	def := se.Competition.DefaultLocale
	if err := w.Write(header("ordinal", "question_text", "team_name", "option_label", "correct", "source", "accepted_at", "response_ms", "voided")...); err != nil {
		return err
	}
	n := 0
	err := s.store.Repo(ctx).StreamAnswers(se.Session.ID, func(x repository.AnswerExportRow) error {
		q, _ := x.QuestionText.Resolve(def, def)
		t, _ := x.TeamName.Resolve(def, def)
		ms := csvsafe.Empty()
		if x.ResponseMS != nil {
			ms = csvsafe.Int(*x.ResponseMS)
		}
		n++
		if err := w.Write(csvsafe.Int(x.Ordinal), csvsafe.Text(q), csvsafe.Text(t), csvsafe.Text(optionLabel(x.OptionPos)),
			csvsafe.Text(strconv.FormatBool(x.Correct)), csvsafe.Text(x.Source), csvsafe.Text(fmtTime(x.AcceptedAt)), ms,
			csvsafe.Text(strconv.FormatBool(x.Voided))); err != nil {
			return err
		}
		return flushEvery(w, n)
	})
	if err != nil {
		return err
	}
	w.Flush()
	return w.Error()
}

// StreamScoreEventsCSV score-events.csv gövdesini (başlık dahil) satır satır yazar.
func (s *Studio) StreamScoreEventsCSV(ctx context.Context, se *SessionExport, w *csvsafe.Writer) error {
	def := se.Competition.DefaultLocale
	if err := w.Write(header("seq", "created_at", "team_name", "kind", "delta", "question_ordinal", "reason", "actor_type", "reverses_seq")...); err != nil {
		return err
	}
	n := 0
	err := s.store.Repo(ctx).StreamScoreEvents(se.Session.ID, func(x repository.ScoreEventExportRow) error {
		t, _ := x.TeamName.Resolve(def, def)
		ord, reason, rev := csvsafe.Empty(), csvsafe.Text(""), csvsafe.Empty()
		if x.QuestionOrdinal != nil {
			ord = csvsafe.Int(*x.QuestionOrdinal)
		}
		if x.Reason != nil {
			reason = csvsafe.Text(*x.Reason)
		}
		if x.ReversesSeq != nil {
			rev = csvsafe.Int64(*x.ReversesSeq)
		}
		n++
		if err := w.Write(csvsafe.Int64(x.Seq), csvsafe.Text(fmtTime(x.CreatedAt)), csvsafe.Text(t), csvsafe.Text(x.Kind),
			csvsafe.Int(x.Delta), ord, reason, csvsafe.Text(x.ActorType), rev); err != nil {
			return err
		}
		return flushEvery(w, n)
	})
	if err != nil {
		return err
	}
	w.Flush()
	return w.Error()
}

// ---- export.json

// ExportOption dışa aktarılan şıktır (doğru şık görünür: admin yüzeyi).
type ExportOption struct {
	Position        int                  `json:"position"`
	Text            models.LocalizedText `json:"text"`
	IsCorrect       bool                 `json:"is_correct"`
	AudioStorageKey *string              `json:"audio_storage_key"`
}

// ExportQuestion dışa aktarılan sorudur.
type ExportQuestion struct {
	Position        int                  `json:"position"`
	Type            string               `json:"type"`
	Text            models.LocalizedText `json:"text"`
	Passage         models.LocalizedText `json:"passage"`
	Explanation     models.LocalizedText `json:"explanation"`
	TimeLimitSec    int                  `json:"time_limit_sec"`
	Points          int                  `json:"points"`
	AnswerMode      *string              `json:"answer_mode"`
	AudioStorageKey *string              `json:"audio_storage_key"`
	ImageStorageKey *string              `json:"image_storage_key"`
	Options         []ExportOption       `json:"options"`
}

// ExportStageTeam etaptaki grup kaydıdır; TeamRef teams listesindeki ref'e işaret eder.
type ExportStageTeam struct {
	TeamRef  int    `json:"team_ref"`
	Position int    `json:"position"`
	Status   string `json:"status"`
	Entry    string `json:"entry"`
}

// ExportStage dışa aktarılan etaptır.
type ExportStage struct {
	Position     int                  `json:"position"`
	Title        models.LocalizedText `json:"title"`
	Status       string               `json:"status"`
	AnswerMode   *string              `json:"answer_mode"`
	ScoringRule  string               `json:"scoring_rule"`
	AdvanceCount *int                 `json:"advance_count"`
	CarryPoints  bool                 `json:"carry_points"`
	Teams        []ExportStageTeam    `json:"teams"`
	Questions    []ExportQuestion     `json:"questions"`
}

// ExportTeam dışa aktarılan gruptur (katılım kodu yoktur).
type ExportTeam struct {
	Ref            int                  `json:"ref"`
	Name           models.LocalizedText `json:"name"`
	Color          string               `json:"color"`
	Shape          string               `json:"shape"`
	Fill           string               `json:"fill"`
	LogoStorageKey *string              `json:"logo_storage_key"`
}

// ExportCompetition yarışma ayarlarıdır (host PIN'i, kimlikler yok).
type ExportCompetition struct {
	Title          models.LocalizedText `json:"title"`
	Description    models.LocalizedText `json:"description"`
	Status         string               `json:"status"`
	ContentLocales []string             `json:"content_locales"`
	DefaultLocale  string               `json:"default_locale"`
	AnswerMode     string               `json:"answer_mode"`
	PlayersEnabled bool                 `json:"players_enabled"`
	ThemeName      *string              `json:"theme_name"`
}

// CompetitionExport export.json gövdesidir.
type CompetitionExport struct {
	Version     int               `json:"version"`
	ExportedAt  time.Time         `json:"exported_at"`
	Competition ExportCompetition `json:"competition"`
	Teams       []ExportTeam      `json:"teams"`
	Stages      []ExportStage     `json:"stages"`
}

// ExportCompetition yarışmanın tam içeriğini (etap, soru, şık, grup) toplar. Yarışma başına
// sınırlar (en çok 10 etap, 200 soru/etap) bellekteki boyutu sınırlar.
func (s *Studio) ExportCompetition(ctx context.Context, competitionID uuid.UUID) (*CompetitionExport, error) {
	r := s.store.Repo(ctx)
	c, err := r.FindCompetition(competitionID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	stages, err := r.ListStages(competitionID)
	if err != nil {
		return nil, fmt.Errorf("list stages: %w", err)
	}
	teams, err := r.ListCompetitionTeams(competitionID)
	if err != nil {
		return nil, fmt.Errorf("list teams: %w", err)
	}
	qs, err := r.ListQuestionsByCompetition(competitionID)
	if err != nil {
		return nil, err
	}
	opts, err := r.ListOptionsByCompetition(competitionID)
	if err != nil {
		return nil, err
	}
	sts, err := r.ListStageTeamsByCompetition(competitionID)
	if err != nil {
		return nil, err
	}

	var mediaIDs []uuid.UUID
	add := func(id *uuid.UUID) {
		if id != nil {
			mediaIDs = append(mediaIDs, *id)
		}
	}
	for _, t := range teams {
		add(t.LogoAssetID)
	}
	for _, q := range qs {
		add(q.AudioAssetID)
		add(q.ImageAssetID)
	}
	for _, o := range opts {
		add(o.AudioAssetID)
	}
	keys, err := r.MediaStorageKeys(mediaIDs)
	if err != nil {
		return nil, err
	}
	key := func(id *uuid.UUID) *string {
		if id == nil {
			return nil
		}
		if k, ok := keys[*id]; ok {
			return &k
		}
		return nil
	}

	out := &CompetitionExport{Version: 1, ExportedAt: s.clock.Now().UTC(), Teams: make([]ExportTeam, 0, len(teams)), Stages: make([]ExportStage, 0, len(stages))}
	out.Competition = ExportCompetition{Title: c.Title, Description: c.Description, Status: c.Status,
		ContentLocales: []string(c.ContentLocales), DefaultLocale: c.DefaultLocale, AnswerMode: c.AnswerMode, PlayersEnabled: c.PlayersEnabled}
	if c.ThemeID != nil {
		name, err := r.ThemeName(*c.ThemeID)
		if err != nil {
			return nil, err
		}
		if name != "" {
			out.Competition.ThemeName = &name
		}
	}
	teamRef := make(map[uuid.UUID]int, len(teams))
	for i, t := range teams {
		teamRef[t.ID] = i + 1
		out.Teams = append(out.Teams, ExportTeam{Ref: i + 1, Name: t.Name, Color: t.Color, Shape: t.Shape, Fill: t.Fill, LogoStorageKey: key(t.LogoAssetID)})
	}
	optsByQ := map[uuid.UUID][]ExportOption{}
	for _, o := range opts {
		optsByQ[o.QuestionID] = append(optsByQ[o.QuestionID], ExportOption{Position: int(o.Position), Text: o.Text, IsCorrect: o.IsCorrect, AudioStorageKey: key(o.AudioAssetID)})
	}
	qsByStage := map[uuid.UUID][]ExportQuestion{}
	for _, q := range qs {
		o := optsByQ[q.ID]
		if o == nil {
			o = []ExportOption{}
		}
		qsByStage[q.StageID] = append(qsByStage[q.StageID], ExportQuestion{Position: int(q.Position), Type: q.Type, Text: q.Text, Passage: q.Passage,
			Explanation: q.Explanation, TimeLimitSec: int(q.TimeLimitSec), Points: q.Points, AnswerMode: q.AnswerMode,
			AudioStorageKey: key(q.AudioAssetID), ImageStorageKey: key(q.ImageAssetID), Options: o})
	}
	stByStage := map[uuid.UUID][]ExportStageTeam{}
	for _, st := range sts {
		ref, ok := teamRef[st.TeamID]
		if !ok {
			continue
		}
		stByStage[st.StageID] = append(stByStage[st.StageID], ExportStageTeam{TeamRef: ref, Position: int(st.Position), Status: st.Status, Entry: st.Entry})
	}
	for _, st := range stages {
		es := ExportStage{Position: int(st.Position), Title: st.Title, Status: st.Status, AnswerMode: st.AnswerMode, ScoringRule: st.ScoringRule,
			CarryPoints: st.CarryPoints, Teams: stByStage[st.ID], Questions: qsByStage[st.ID]}
		if st.AdvanceCount != nil {
			a := int(*st.AdvanceCount)
			es.AdvanceCount = &a
		}
		if es.Teams == nil {
			es.Teams = []ExportStageTeam{}
		}
		if es.Questions == nil {
			es.Questions = []ExportQuestion{}
		}
		out.Stages = append(out.Stages, es)
	}
	return out, nil
}
