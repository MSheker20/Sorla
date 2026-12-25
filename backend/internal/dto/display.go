package dto

import (
	"slices"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
)

// DisplaySession display oturum özeti.
type DisplaySession struct {
	Status         string     `json:"status"`
	Version        int64      `json:"version"`
	Rev            int64      `json:"rev"`
	DeadlineAt     *time.Time `json:"deadline_at"`
	RemainingMS    *int       `json:"remaining_ms"`
	HostConnected  bool       `json:"host_connected"`
	ContentLocale  string     `json:"content_locale"`
	Ordinal        int16      `json:"ordinal"`
	TotalQuestions int64      `json:"total_questions"`
	TimeLimitMS    *int       `json:"time_limit_ms"`
	ScoresClosed   bool       `json:"scores_closed,omitempty"`
}

// DisplayStage etap bağlamı (PC §8.11): ilerleme kuralı ve eşitlik karar bekliyor mu.
type DisplayStage struct {
	Name         Text   `json:"name"`
	Ordinal      int    `json:"ordinal"`
	StageCount   int    `json:"stage_count"`
	AdvanceCount *int16 `json:"advance_count"`
	CarryIn      bool   `json:"carry_in"`
	IsLast       bool   `json:"is_last"`
	TiePending   bool   `json:"tie_pending"`
}

// DisplayOption display şıkkı: doğruluk alanı YOK; ses yalnızca display'dedir (S25).
type DisplayOption struct {
	ID            uuid.UUID `json:"id"`
	Label         string    `json:"label"`
	Text          Text      `json:"text"`
	AudioURL      string    `json:"audio_url,omitempty"`
	AudioStartSec *int      `json:"audio_start_sec,omitempty"`
	AudioEndSec   *int      `json:"audio_end_sec,omitempty"`
}

// DisplayQuestion display soru içeriği. CorrectOptionID ve Explanation yalnızca revealed iken dolar.
type DisplayQuestion struct {
	SQID        uuid.UUID `json:"sq_id"`
	Ordinal     int16     `json:"ordinal"`
	Total       int64     `json:"total"`
	Type        string    `json:"type"`
	Text        Text      `json:"text"`
	Passage     *Text     `json:"passage,omitempty"`
	ImageURL    string    `json:"image_url,omitempty"`
	ImageLayout string    `json:"image_layout,omitempty"`
	TextSize    string    `json:"text_size,omitempty"`
	Font        string    `json:"font,omitempty"`
	// Zoom host'un canlı büyütmesi: none | text | media.
	Zoom     string        `json:"zoom,omitempty"`
	Video    *DisplayVideo `json:"video,omitempty"`
	AudioURL string        `json:"audio_url,omitempty"`
	// Audio soru sesinin aralığı ve host'un çal/durdur durumu; soruda ya da şıklarda ses varsa dolu.
	Audio   *services.QuestionAudio `json:"audio,omitempty"`
	Options []DisplayOption         `json:"options"`
	// OptionsHidden: şıklar süre başlayınca gelecek (Options boş).
	OptionsHidden   bool       `json:"options_hidden,omitempty"`
	CorrectOptionID *uuid.UUID `json:"correct_option_id,omitempty"`
	// CorrectOptionIDs tüm doğru şıklar (birden çok olabilir); yalnızca revealed.
	CorrectOptionIDs []uuid.UUID `json:"correct_option_ids,omitempty"`
	// CorrectValue değer tahmininin doğru değeri; yalnızca revealed.
	CorrectValue *float64       `json:"correct_value,omitempty"`
	Explanation  *Text          `json:"explanation,omitempty"`
	Versus       *DisplayVersus `json:"versus,omitempty"`
}

// DisplayVideo YouTube videosu: kimlik, isteğe bağlı aralık ve host'un oynat/durdur durumu.
type DisplayVideo struct {
	ID       string `json:"id"`
	StartSec *int   `json:"start_sec,omitempty"`
	EndSec   *int   `json:"end_sec,omitempty"`
	Playing  bool   `json:"playing"`
}

// DisplaySlide ekrandaki ara slayt (slide_shown): isteğe bağlı başlık ve görsel ya da video.
type DisplaySlide struct {
	ID       uuid.UUID     `json:"id"`
	Title    *Text         `json:"title,omitempty"`
	ImageURL string        `json:"image_url,omitempty"`
	Video    *DisplayVideo `json:"video,omitempty"`
	Zoom     string        `json:"zoom,omitempty"`
}

// DisplayTeam display grup satırı. İşaretçi alanlar yalnızca izinli durumlarda dolar:
// Connected (lobby), Answered (answering/paused/locked/revealed), OptionID ve QuestionDelta (revealed
// ya da son sorunun puanı için scoreboard/stage_results/finished).
type DisplayTeam struct {
	ID            uuid.UUID  `json:"id"`
	Number        int        `json:"number"`
	Name          Text       `json:"name"`
	Color         string     `json:"color"`
	Shape         string     `json:"shape"`
	Fill          string     `json:"fill"`
	LogoURL       string     `json:"logo_url,omitempty"`
	Total         *int       `json:"total,omitempty"` // puanlar kapalıyken Rank ile birlikte yok
	Rank          int        `json:"rank,omitempty"`
	Connected     *bool      `json:"connected,omitempty"`
	Answered      *bool      `json:"answered,omitempty"`
	Offline       bool       `json:"offline,omitempty"`      // telefonundan haber yok: beklenen cevaplara girmez
	AnswerOrder   int        `json:"answer_order,omitempty"` // kaçıncı cevap verdi (1…); yalnızca revealed
	OptionID      *uuid.UUID `json:"option_id,omitempty"`
	Value         *float64   `json:"value,omitempty"`   // değer tahmini; yalnızca revealed
	Correct       bool       `json:"correct,omitempty"` // açılan soruyu bildi; yalnızca revealed
	QuestionDelta *int       `json:"question_delta,omitempty"`
}

// DisplayState GET /display/state yanıtı (PC §8.11, §5.1 Display sütunları).
type DisplayState struct {
	ServerNow    time.Time        `json:"server_now"`
	Session      *DisplaySession  `json:"session"`
	Join         *DisplayJoin     `json:"join,omitempty"`
	JoinClosed   bool             `json:"join_closed,omitempty"` // host katılımı kapattı: PIN ve QR gönderilmez
	Stage        *DisplayStage    `json:"stage,omitempty"`
	Question     *DisplayQuestion `json:"question,omitempty"`
	Slide        *DisplaySlide    `json:"slide,omitempty"`
	Teams        []DisplayTeam    `json:"teams"`
	OptionCounts map[string]int   `json:"option_counts,omitempty"`
	Tie          *Tie             `json:"tie,omitempty"`
	// FinalView ve Summary yalnız oyun bitince: seçili görünüm ve (podyum dışında) ekrandaki bulgu.
	FinalView string           `json:"final_view,omitempty"`
	Summary   *DisplayFinding  `json:"summary,omitempty"`
	Race      *DisplayRace     `json:"race,omitempty"`
	Champion  *DisplayChampion `json:"champion,omitempty"`
	Theme     *Theme           `json:"theme,omitempty"`
}

// DisplayRace puan yarışı (final_view=race): kareler puanların kapandığı yerde biter. Teams yalnız
// çubuğu görünen gruplardır. Ekran, yarıştaki yerini started_at ile server_now farkından bulur.
type DisplayRace struct {
	StartedAt time.Time            `json:"started_at"`
	Teams     []DisplayFindingTeam `json:"teams"`
	Frames    []DisplayRaceFrame   `json:"frames"`
}

// DisplayRaceFrame bir andaki ilk 8 gruptur; Ordinal karenin son sorusudur, başlangıçta 0.
type DisplayRaceFrame struct {
	Ordinal int              `json:"ordinal"`
	Bars    []DisplayRaceBar `json:"bars"`
}

// DisplayRaceBar grubun o andaki toplamı.
type DisplayRaceBar struct {
	TeamID uuid.UUID `json:"team_id"`
	Total  int       `json:"total"`
}

func newDisplayRace(r *services.PublicRace, teams map[uuid.UUID]services.TeamInfo, locale, def string) *DisplayRace {
	if r == nil {
		return nil
	}
	out := &DisplayRace{StartedAt: r.StartedAt, Teams: []DisplayFindingTeam{}, Frames: make([]DisplayRaceFrame, len(r.Frames))}
	seen := map[uuid.UUID]bool{}
	for i, f := range r.Frames {
		out.Frames[i] = DisplayRaceFrame{Ordinal: f.Ordinal, Bars: make([]DisplayRaceBar, len(f.Bars))}
		for j, b := range f.Bars {
			out.Frames[i].Bars[j] = DisplayRaceBar(b)
			if t, ok := teams[b.TeamID]; ok && !seen[t.ID] {
				seen[t.ID] = true
				out.Teams = append(out.Teams, DisplayFindingTeam{ID: t.ID, Name: ResolveText(t.Name, locale, def), Color: t.Color, Shape: t.Shape, Fill: t.Fill})
			}
		}
	}
	return out
}

// DisplayFinding ekrandaki özet bulgusu: hardest'ta question, fastest/streak'te teams.
type DisplayFinding struct {
	Question *DisplayFindingQuestion `json:"question,omitempty"`
	Teams    []DisplayFindingTeam    `json:"teams,omitempty"`
	AvgMS    *int                    `json:"avg_ms,omitempty"`
	Length   int                     `json:"length,omitempty"`
}

// DisplayFindingQuestion en zor soru; oyun bittiği ve soru açıldığı için doğru cevabı taşır.
type DisplayFindingQuestion struct {
	Text         Text                   `json:"text"`
	Options      []DisplayFindingOption `json:"options"`
	CorrectValue *float64               `json:"correct_value,omitempty"`
	Correct      int                    `json:"correct"`
	Teams        int                    `json:"teams"`
	TopWrong     *WrongPick             `json:"top_wrong"`
}

// DisplayFindingOption şık ve onu seçen grup sayısı.
type DisplayFindingOption struct {
	Label   string `json:"label"`
	Text    Text   `json:"text"`
	Count   int    `json:"count"`
	Correct bool   `json:"correct"`
}

// DisplayFindingTeam bulgunun grubu; etap listesinde olmayabilir (önceki etapta elenmiş).
type DisplayFindingTeam struct {
	ID    uuid.UUID `json:"id"`
	Name  Text      `json:"name"`
	Color string    `json:"color"`
	Shape string    `json:"shape"`
	Fill  string    `json:"fill"`
}

func newDisplayFinding(f *services.PublicFinding, locale, def string) *DisplayFinding {
	if f == nil {
		return nil
	}
	out := &DisplayFinding{AvgMS: f.AvgMS, Length: f.Length}
	for _, t := range f.Teams {
		out.Teams = append(out.Teams, DisplayFindingTeam{ID: t.ID, Name: ResolveText(t.Name, locale, def), Color: t.Color, Shape: t.Shape, Fill: t.Fill})
	}
	if q := f.Question; q != nil {
		dq := &DisplayFindingQuestion{Text: fromResolved(q.Text), Options: []DisplayFindingOption{}, CorrectValue: q.CorrectValue,
			Correct: q.Correct, Teams: q.Teams, TopWrong: (*WrongPick)(q.TopWrong)}
		for _, o := range q.Options {
			dq.Options = append(dq.Options, DisplayFindingOption{Label: optionLabel(o.Position), Text: fromResolved(o.Text), Count: o.Count, Correct: o.Correct})
		}
		out.Question = dq
	}
	return out
}

// DisplayJoin açık girişte lobi QR kartı ve köşe kartı içindir (PC §8.11).
type DisplayJoin struct {
	PIN string `json:"pin"`
	URL string `json:"url"`
}

// DisplayInput DisplayState üretimi için servis çıktılarıdır.
type DisplayInput struct {
	Now           time.Time
	View          *services.PublicView // oturum yoksa nil
	Dir           *services.Directory
	Media         map[uuid.UUID]string
	HostConnected bool
	// PublicOrigin katılım adresinin kökü (ör. https://sorla.msheker.dev).
	PublicOrigin string
}

// NewDisplayState PC §5.1 Display sütunlarına göre DisplayState üretir.
func NewDisplayState(in DisplayInput) *DisplayState {
	st := &DisplayState{ServerNow: in.Now, Teams: []DisplayTeam{}, Theme: buildTheme(in.Dir, in.Media, true)}
	if in.Dir.JoinMode == models.JoinOpen && in.Dir.PIN != "" {
		if st.JoinClosed = in.Dir.JoinClosed; !st.JoinClosed {
			st.Join = &DisplayJoin{PIN: in.Dir.PIN, URL: JoinURL(in.PublicOrigin, in.Dir.PIN)}
		}
	}
	if in.View == nil {
		return st
	}
	v := in.View
	st.ServerNow = v.ServerNow
	st.Session = &DisplaySession{Status: v.Status, Version: v.Version, Rev: v.Rev, DeadlineAt: v.DeadlineAt,
		RemainingMS: v.RemainingMS, HostConnected: in.HostConnected, ContentLocale: v.ContentLocale,
		Ordinal: v.Ordinal, TotalQuestions: v.TotalQuestions, TimeLimitMS: v.TimeLimitMS, ScoresClosed: v.ScoresClosed}
	if sg := v.Stage; sg != nil {
		st.Stage = &DisplayStage{Name: fromResolved(sg.Name), Ordinal: sg.Ordinal, StageCount: sg.StageCount,
			AdvanceCount: sg.AdvanceCount, CarryIn: sg.CarryIn, IsLast: sg.IsLast, TiePending: sg.TiePending}
	}
	st.Tie = newTie(v.Tie)
	st.FinalView, st.Summary = v.FinalView, newDisplayFinding(v.Finding, v.ContentLocale, in.Dir.DefaultLocale)
	if c := v.Champion; c != nil {
		st.Champion = &DisplayChampion{Question: ResolveText(c.Question, v.ContentLocale, in.Dir.DefaultLocale),
			Text: ResolveText(c.Text, v.ContentLocale, in.Dir.DefaultLocale), ImageURL: mediaURL(in.Media, c.ImageAssetID)}
	}

	revealed := v.Status == models.StatusRevealed
	answeredStates := revealed || v.Status == models.StatusAnswering || v.Status == models.StatusPaused || v.Status == models.StatusLocked
	// AnsweredTeamIDs kabul zamanına göre sıralıdır; değer 1'den başlayan cevap sırasıdır.
	answered := map[uuid.UUID]int{}
	for i, id := range v.AnsweredTeamIDs {
		answered[id] = i + 1
	}
	teams := map[uuid.UUID]services.TeamInfo{}
	for _, t := range in.Dir.Teams {
		teams[t.ID] = t
	}
	st.Race = newDisplayRace(v.Race, teams, v.ContentLocale, in.Dir.DefaultLocale)
	for _, s := range v.Standings {
		t, ok := teams[s.TeamID]
		if !ok {
			continue
		}
		dt := DisplayTeam{ID: t.ID, Number: t.Number, Name: ResolveText(t.Name, v.ContentLocale, in.Dir.DefaultLocale),
			Color: t.Color, Shape: t.Shape, Fill: t.Fill, LogoURL: mediaURL(in.Media, t.LogoAssetID), Rank: s.Rank, Offline: t.Offline}
		if s.Rank > 0 {
			dt.Total = &s.Total
		}
		if v.Status == models.StatusLobby {
			c := t.ConnectedDevices > 0
			dt.Connected = &c
		}
		if answeredStates && v.Question != nil {
			a := answered[t.ID] > 0
			dt.Answered = &a
		}
		if revealed {
			dt.AnswerOrder = answered[t.ID]
			dt.Correct = slices.Contains(v.CorrectTeamIDs, t.ID)
			if opt, ok := v.TeamChoices[t.ID]; ok {
				o := opt
				dt.OptionID = &o
			}
			if val, ok := v.TeamValues[t.ID]; ok {
				dt.Value = &val
			}
		}
		if d, ok := v.QuestionDeltas[t.ID]; ok {
			d := d
			dt.QuestionDelta = &d
		}
		st.Teams = append(st.Teams, dt)
	}

	// Oylamada servis canlı sayımı yalnız live_tally açıkken doldurur (S47).
	if (revealed || (v.Question != nil && v.Question.Versus != nil)) && len(v.OptionCounts) > 0 {
		st.OptionCounts = map[string]int{}
		for id, n := range v.OptionCounts {
			st.OptionCounts[id.String()] = n
		}
	}
	if sl := v.Slide; sl != nil {
		ds := &DisplaySlide{ID: sl.ID, ImageURL: mediaURL(in.Media, sl.ImageAssetID), Zoom: sl.Zoom}
		if len(sl.Title) > 0 {
			t := ResolveText(sl.Title, v.ContentLocale, in.Dir.DefaultLocale)
			ds.Title = &t
		}
		if sl.Video != nil {
			ds.Video = &DisplayVideo{ID: sl.Video.ID, StartSec: sl.Video.StartSec, EndSec: sl.Video.EndSec, Playing: sl.Video.Playing}
		}
		st.Slide = ds
	}
	if v.Question == nil {
		return st
	}
	q := v.Question
	dq := &DisplayQuestion{SQID: q.SQID, Ordinal: v.Ordinal, Total: v.TotalQuestions, Type: q.Type, Text: fromResolved(q.Text),
		Passage: fromResolvedPtr(q.Passage), ImageURL: mediaURL(in.Media, q.ImageAssetID),
		AudioURL: mediaURL(in.Media, q.AudioAssetID), Audio: q.Audio, TextSize: q.TextSize, Font: q.Font, Zoom: q.Zoom, Options: []DisplayOption{}, OptionsHidden: q.OptionsHidden}
	if q.Video != nil {
		dq.Video = &DisplayVideo{ID: q.Video.ID, StartSec: q.Video.StartSec, EndSec: q.Video.EndSec, Playing: q.Video.Playing}
	}
	if dq.ImageURL != "" || dq.Video != nil {
		dq.ImageLayout = q.ImageLayout // yalnız görsel/video varken anlamlı
	}
	for _, o := range q.Options {
		dq.Options = append(dq.Options, DisplayOption{ID: o.ID, Label: optionLabel(o.Position), Text: fromResolved(o.Text),
			AudioURL: mediaURL(in.Media, o.AudioAssetID), AudioStartSec: o.AudioStartSec, AudioEndSec: o.AudioEndSec})
	}
	if q.Reveal != nil && revealed {
		dq.CorrectOptionID = q.Reveal.CorrectOptionID
		dq.CorrectValue = q.Reveal.CorrectValue
		dq.CorrectOptionIDs = q.Reveal.CorrectOptionIDs
		dq.Explanation = fromResolvedPtr(q.Reveal.Explanation)
	}
	dq.Versus = newDisplayVersus(q.Versus, in.Media, v.ContentLocale, in.Dir.DefaultLocale)
	st.Question = dq
	return st
}
