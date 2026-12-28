package dto

import (
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
)

// PlayTeam grubun görünür kimliği.
type PlayTeam struct {
	ID      uuid.UUID `json:"id"`
	Number  int       `json:"number,omitempty"`
	Name    Text      `json:"name"`
	Color   string    `json:"color"`
	Shape   string    `json:"shape"`
	Fill    string    `json:"fill"`
	LogoURL string    `json:"logo_url,omitempty"`
}

// PlaySession play oturum özeti (PC §8.10).
type PlaySession struct {
	Status          string     `json:"status"`
	Version         int64      `json:"version"`
	Rev             int64      `json:"rev"`
	DeadlineAt      *time.Time `json:"deadline_at"`
	RemainingMS     *int       `json:"remaining_ms"`
	HostConnected   bool       `json:"host_connected"`
	PlayersDisabled bool       `json:"players_disabled,omitempty"`
	ContentLocale   string     `json:"content_locale"`
	Ordinal         int16      `json:"ordinal"`
	TotalQuestions  int64      `json:"total_questions"`
	TimeLimitMS     *int       `json:"time_limit_ms"`
	ScoresClosed    bool       `json:"scores_closed,omitempty"`
}

// PlayStage play'e yalnızca etap adı, sırası ve toplam etap sayısı verilir (PC §8.10).
type PlayStage struct {
	Name       Text `json:"name"`
	Ordinal    int  `json:"ordinal"`
	StageCount int  `json:"stage_count"`
}

// PlayOption play şıkkı: yalnızca kimlik ve harf. Metin, doğruluk ve ses alanı YOKTUR (K3, PC §5.1);
// play_guard_test.go bu tipin alan kümesini sabitler.
type PlayOption struct {
	ID    uuid.UUID `json:"id"`
	Label string    `json:"label"`
}

// PlayQuestion play soru bağlamı: soru metni, pasaj, açıklama ve medya taşıyabilecek alan YOKTUR
// (K3, PC §5.1). CorrectOptionID yalnızca revealed iken dolar.
type PlayQuestion struct {
	SQID            uuid.UUID    `json:"sq_id"`
	Ordinal         int16        `json:"ordinal"`
	Total           int64        `json:"total"`
	Type            string       `json:"type"`
	Options         []PlayOption `json:"options"`
	CanAnswer       bool         `json:"can_answer"`
	CorrectOptionID *uuid.UUID   `json:"correct_option_id,omitempty"`
	// CorrectOptionIDs tüm doğru şıklar; yalnızca revealed.
	CorrectOptionIDs []uuid.UUID `json:"correct_option_ids,omitempty"`
	CorrectValue     *float64    `json:"correct_value,omitempty"`
	Versus           *PlayVersus `json:"versus,omitempty"`
}

// PlayAnswer grubun kendi cevabı; Correct yalnızca revealed iken dolar.
type PlayAnswer struct {
	OptionID   *uuid.UUID `json:"option_id,omitempty"`
	Value      *float64   `json:"value,omitempty"`
	AcceptedAt time.Time  `json:"accepted_at"`
	Correct    *bool      `json:"correct,omitempty"`
}

// ScoreRow puan tablosu satırı.
type ScoreRow struct {
	TeamID uuid.UUID `json:"team_id"`
	Number int       `json:"number"`
	Name   Text      `json:"name"`
	Color  string    `json:"color"`
	Shape  string    `json:"shape"`
	Fill   string    `json:"fill"`
	Total  int       `json:"total"`
	Rank   int       `json:"rank"`
}

// PlayGame oyunun başlığı ve katılım modudur.
type PlayGame struct {
	Title    Text   `json:"title"`
	JoinMode string `json:"join_mode"`
	// JoinClosed host yeni katılımı kapattı: çıkan grup yeniden giremez.
	JoinClosed bool `json:"join_closed,omitempty"`
}

// PlayState GET /play/state yanıtı (PC §8.10, §5.1 Play sütunları).
type PlayState struct {
	ServerNow time.Time     `json:"server_now"`
	Team      PlayTeam      `json:"team"`
	Game      PlayGame      `json:"game"`
	Session   *PlaySession  `json:"session"`
	Stage     *PlayStage    `json:"stage,omitempty"`
	Question  *PlayQuestion `json:"question,omitempty"`
	MyAnswer  *PlayAnswer   `json:"my_answer"`
	MyDelta   *int          `json:"my_delta,omitempty"`
	// Scoreboard sıralama ekranlarında bütün gruplar, diğerlerinde yalnız isteyen grubun satırıdır.
	Scoreboard       []ScoreRow   `json:"scoreboard"`
	Tie              *Tie         `json:"tie,omitempty"`
	Summary          *PlaySummary `json:"summary,omitempty"`
	Won              bool         `json:"won,omitempty"` // büyük finalli oyunun birincisi; birinci açılınca
	AvailableLocales []string     `json:"available_locales"`
	Theme            *Theme       `json:"theme,omitempty"`
}

// PlaySummary oyun bitince isteyen grubun kendi bulguları (PC §5.1). Soru yalnız sıra numarasıyla
// anılır; en hızlı grup ve en uzun seri display'deki sürprizi bozmasın diye verilmez.
type PlaySummary struct {
	Rank          *int       `json:"rank"` // oyunun genel sırası; çekilmiş grupta null
	TeamCount     int        `json:"team_count"`
	Total         int        `json:"total"` // elenen grup sıralamada yoktur; puanı buradan gelir
	Correct       int        `json:"correct"`
	Questions     int        `json:"questions"`
	AvgMS         *int       `json:"avg_ms"`
	LongestStreak int        `json:"longest_streak"`
	FinishedAt    *time.Time `json:"finished_at"`
	// Hardest yalnız grup en zor soruyu bildiyse dolar.
	Hardest *PlayHardest `json:"hardest"`
}

// PlayHardest en zor sorunun sırası ve onu bilen grup sayısı.
type PlayHardest struct {
	Ordinal int `json:"ordinal"`
	Correct int `json:"correct"`
}

// PlayInput PlayState üretimi için servis çıktılarıdır.
type PlayInput struct {
	Now           time.Time
	View          *services.PublicView // oturum yoksa nil
	Dir           *services.Directory
	Self          services.TeamInfo // isteyen grubun kimliği
	Media         map[uuid.UUID]string
	TeamID        uuid.UUID
	CanAnswer     bool
	HostConnected bool
	// Lang play'in istediği içerik dili (?lang=); oturum yokken grup adlarında kullanılır.
	Lang string
}

// NewPlayState PC §5.1 Play sütunlarına göre PlayState üretir.
func NewPlayState(in PlayInput) *PlayState {
	// Grup adları play'in etkin içerik diline çözülür (PC §10.3); eksik çeviri varsayılan dile düşer.
	locale := models.EffectiveLocale(in.Lang, in.Dir.DefaultLocale, in.Dir.ContentLocales)
	if in.View != nil {
		locale = in.View.ContentLocale
		if in.View.Locale != "" {
			locale = in.View.Locale
		}
	}
	st := &PlayState{ServerNow: in.Now, Scoreboard: []ScoreRow{}, AvailableLocales: in.Dir.ContentLocales,
		Theme: buildTheme(in.Dir, in.Media, false)}
	st.Team = PlayTeam{ID: in.Self.ID, Number: in.Self.Number, Name: ResolveText(in.Self.Name, locale, in.Dir.DefaultLocale),
		Color: in.Self.Color, Shape: in.Self.Shape, Fill: in.Self.Fill, LogoURL: mediaURL(in.Media, in.Self.LogoAssetID)}
	st.Game = PlayGame{Title: ResolveText(in.Dir.Title, locale, in.Dir.DefaultLocale), JoinMode: in.Dir.JoinMode, JoinClosed: in.Dir.JoinClosed}
	if in.View == nil {
		return st
	}
	v := in.View
	st.ServerNow = v.ServerNow
	st.Session = &PlaySession{Status: v.Status, Version: v.Version, Rev: v.Rev, DeadlineAt: v.DeadlineAt, RemainingMS: v.RemainingMS,
		HostConnected: in.HostConnected, PlayersDisabled: v.PlayersDisabled, ContentLocale: v.ContentLocale,
		Ordinal: v.Ordinal, TotalQuestions: v.TotalQuestions, TimeLimitMS: v.TimeLimitMS, ScoresClosed: v.ScoresClosed}
	if v.Stage != nil {
		st.Stage = &PlayStage{Name: fromResolved(v.Stage.Name), Ordinal: v.Stage.Ordinal, StageCount: v.Stage.StageCount}
	}
	st.Tie, st.Won = newTie(v.Tie), v.Won

	if o := v.OwnSummary; o != nil {
		st.Summary = &PlaySummary{Rank: o.Rank, TeamCount: o.TeamCount, Total: o.Total, FinishedAt: o.FinishedAt, Correct: o.Correct, Questions: o.Questions, AvgMS: o.AvgMS, LongestStreak: o.LongestStreak}
		if o.KnewHardest {
			st.Summary.Hardest = &PlayHardest{Ordinal: o.HardestOrdinal, Correct: o.HardestCorrect}
		}
	}

	teams := map[uuid.UUID]services.TeamInfo{}
	for _, t := range in.Dir.Teams {
		teams[t.ID] = t
	}
	// Sıralama ekranı dışında telefona yalnız kendi satırı gider: 100 grupta tablo her yanıtta ~17 KB'dir.
	full := services.PhoneShowsStandings(v.Status, v.PlayersDisabled)
	for _, s := range v.Standings {
		t, ok := teams[s.TeamID]
		if !ok || (!full && s.TeamID != in.TeamID) {
			continue
		}
		st.Scoreboard = append(st.Scoreboard, ScoreRow{TeamID: t.ID, Number: t.Number,
			Name: ResolveText(t.Name, locale, in.Dir.DefaultLocale), Color: t.Color, Shape: t.Shape, Fill: t.Fill,
			Total: s.Total, Rank: s.Rank})
	}

	if v.OwnAnswer != nil {
		a := &PlayAnswer{OptionID: v.OwnAnswer.OptionID, Value: v.OwnAnswer.Value, AcceptedAt: v.OwnAnswer.AcceptedAt}
		if v.Status == models.StatusRevealed {
			a.Correct = v.OwnAnswer.Correct
		}
		st.MyAnswer = a
	}
	if v.Status == models.StatusRevealed {
		if d, ok := v.QuestionDeltas[in.TeamID]; ok {
			st.MyDelta = &d
		}
	}
	if v.Question == nil {
		return st
	}
	q := v.Question
	pq := &PlayQuestion{SQID: q.SQID, Ordinal: v.Ordinal, Total: v.TotalQuestions, Type: q.Type, Options: []PlayOption{},
		CanAnswer: in.CanAnswer}
	for _, o := range q.Options {
		pq.Options = append(pq.Options, PlayOption{ID: o.ID, Label: optionLabel(o.Position)})
	}
	// Tek kapı: doğru cevap yalnızca servis Reveal döndürdüyse VE oturum revealed ise.
	if q.Reveal != nil && v.Status == models.StatusRevealed {
		pq.CorrectOptionID = q.Reveal.CorrectOptionID
		pq.CorrectValue = q.Reveal.CorrectValue
		pq.CorrectOptionIDs = q.Reveal.CorrectOptionIDs
	}
	pq.Versus = newPlayVersus(q.Versus, v.Status == models.StatusRevealed)
	st.Question = pq
	return st
}
