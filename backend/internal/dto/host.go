package dto

import (
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
)

// HostTransition son geçiş özeti.
type HostTransition struct {
	Action           string    `json:"action"`
	At               time.Time `json:"at"`
	ActorType        string    `json:"actor_type,omitempty"`
	HostSessionLabel string    `json:"host_session_label,omitempty"`
}

// HostGame HostState'teki oyun özeti; PIN ve katılım adresi yalnız açık girişte ve oyun açıkken.
type HostGame struct {
	ID       uuid.UUID `json:"id"`
	JoinMode string    `json:"join_mode"`
	Status   string    `json:"status"`
	PIN      string    `json:"pin,omitempty"`
	JoinURL  string    `json:"join_url,omitempty"`
	// JoinClosed host yeni grup katılımını kapattı (yalnız açık giriş).
	JoinClosed bool `json:"join_closed"`
}

// HostDevice oyunun geçerli host cihazlarından biridir (K4 "diğer kumanda bağlı" göstergesi).
type HostDevice struct {
	ID        uuid.UUID `json:"id"`
	Label     string    `json:"label"`
	Origin    string    `json:"origin"`
	Connected bool      `json:"connected"`
	IsSelf    bool      `json:"is_self"`
}

// HostRejoin başka telefondan gruba dönmek isteyen oyuncunun bekleyen isteği (PC §3.16a).
type HostRejoin struct {
	ID     uuid.UUID `json:"id"`
	TeamID uuid.UUID `json:"team_id"`
}

// HostSession host oturum özeti (PC §8.9).
type HostSession struct {
	ID               uuid.UUID `json:"id"`
	StageID          uuid.UUID `json:"stage_id"`
	StageCount       int       `json:"stage_count"`
	Status           string    `json:"status"`
	Version          int64     `json:"version"`
	Rev              int64     `json:"rev"`
	ContentLocale    string    `json:"content_locale"`
	DefaultLocale    string    `json:"default_locale"`
	ContentLocales   []string  `json:"content_locales"`
	PlayersEnabled   bool      `json:"players_enabled"`
	OptionsWithTimer bool      `json:"options_with_timer"`
	Zoom             string    `json:"zoom"`
	FinalView        string    `json:"final_view"`
	// GrandFinal ayarı; ScoresClosed puanlar salona kapalı; NextFinalView törende sıradaki adım (tören dışında yok).
	GrandFinal bool `json:"grand_final"`
	// GrandFinalLocked puanlar kapandıktan sonra kapatıldı; yeniden açılamaz.
	GrandFinalLocked bool            `json:"grand_final_locked,omitempty"`
	ScoresClosed     bool            `json:"scores_closed"`
	NextFinalView    string          `json:"next_final_view,omitempty"`
	DeadlineAt       *time.Time      `json:"deadline_at"`
	RemainingMS      *int            `json:"remaining_ms"`
	HostConnected    bool            `json:"host_connected"`
	LastTransition   *HostTransition `json:"last_transition"`
}

// HostOption host şıkkı: ham çok dilli metin ve doğruluk; ses adresi YOK (K4).
type HostOption struct {
	ID        uuid.UUID            `json:"id"`
	Label     string               `json:"label"`
	Text      models.LocalizedText `json:"text"`
	IsCorrect bool                 `json:"is_correct"`
	HasAudio  bool                 `json:"has_audio,omitempty"` // host şıkkın sesini display'de çalabilir
}

func hostOptions(opts []services.HostOption) []HostOption {
	out := make([]HostOption, 0, len(opts))
	for _, o := range opts {
		out = append(out, HostOption{ID: o.ID, Label: optionLabel(o.Position), Text: o.Text, IsCorrect: o.IsCorrect, HasAudio: o.HasAudio})
	}
	return out
}

// HostQuestion host soru görünümü: doğru cevap her zaman vardır.
type HostQuestion struct {
	SQID                 uuid.UUID               `json:"sq_id"`
	GameQuestionID       uuid.UUID               `json:"game_question_id"`
	Type                 string                  `json:"type"`
	Ordinal              int16                   `json:"ordinal"`
	Total                int64                   `json:"total"`
	Status               string                  `json:"status"`
	AnswerMode           string                  `json:"answer_mode"`
	Points               int                     `json:"points"`
	TimeLimitSec         int16                   `json:"time_limit_sec"`
	Text                 models.LocalizedText    `json:"text"`
	Passage              models.LocalizedText    `json:"passage"`
	ImageURL             string                  `json:"image_url,omitempty"`
	Video                *services.QuestionVideo `json:"video,omitempty"`
	Audio                *services.QuestionAudio `json:"audio,omitempty"`     // ses adresi yoktur (S25)
	HasAudio             bool                    `json:"has_audio,omitempty"` // sorunun kendi sesi var (Audio yalnız şık sesleriyle de dolar)
	Explanation          models.LocalizedText    `json:"explanation"`
	Options              []HostOption            `json:"options"`
	CorrectOptionID      *uuid.UUID              `json:"correct_option_id"`
	CorrectValue         *float64                `json:"correct_value,omitempty"`
	ExtensionSecondsUsed int                     `json:"extension_seconds_used"`
	TiebreakTeamIDs      []uuid.UUID             `json:"tiebreak_team_ids"`
	Versus               *HostVersus             `json:"versus,omitempty"`
}

// HostNext sıradaki sorunun önizlemesi (metin, şıklar, doğru şık).
type HostNext struct {
	GameQuestionID  uuid.UUID            `json:"game_question_id"`
	Type            string               `json:"type"`
	Text            models.LocalizedText `json:"text"`
	Options         []HostOption         `json:"options"`
	CorrectOptionID *uuid.UUID           `json:"correct_option_id"`
	EntryCount      int                  `json:"entry_count,omitempty"` // versus
}

// HostAnswer grubun geçerli cevabı (canlı).
type HostAnswer struct {
	OptionID   *uuid.UUID `json:"option_id"`
	Value      *float64   `json:"value,omitempty"`
	Source     string     `json:"source"`
	AcceptedAt time.Time  `json:"accepted_at"`
	ResponseMS *int       `json:"response_ms"`
}

// HostTeam host grup satırı. Katılım kodu YOK (yalnızca admin, PC §5.1).
type HostTeam struct {
	ID               uuid.UUID            `json:"id"`
	Number           int                  `json:"number"`
	Name             models.LocalizedText `json:"name"`
	Color            string               `json:"color"`
	Shape            string               `json:"shape"`
	Fill             string               `json:"fill"`
	LogoURL          string               `json:"logo_url,omitempty"`
	Status           string               `json:"status"`
	ConnectedDevices int                  `json:"connected_devices"`
	// Offline grubun telefonundan bir süredir haber yok (PC §3.16a).
	Offline       bool        `json:"offline"`
	Answer        *HostAnswer `json:"answer"`
	Total         int         `json:"total"`
	QuestionDelta int         `json:"question_delta"`
	Rank          int         `json:"rank"`
}

// HostRank sıralama satırı.
type HostRank struct {
	TeamID       uuid.UUID `json:"team_id"`
	Total        int       `json:"total"`
	CorrectCount int       `json:"correct_count"`
	Tiebreak     int       `json:"tiebreak_points"`
	Rank         int       `json:"rank"`
}

// HostTie kesme noktasındaki eşitlik.
type HostTie struct {
	Rank    int         `json:"rank"`
	TeamIDs []uuid.UUID `json:"team_ids"`
	Slots   int         `json:"slots"`
	// Final son etapta birincilik eşitliği: finalize eşit grupların tümünü (ortak) ya da birini ister.
	Final bool `json:"final"`
}

// HostResults etap sonuçları.
type HostResults struct {
	Ranking  []HostRank    `json:"ranking"`
	Tie      *HostTie      `json:"tie"`
	Tiebreak *HostTiebreak `json:"tiebreak"`
	// Questions açılmış sorular sorulma sırasıyla; payda `ranking` uzunluğudur.
	Questions []HostQuestionStat `json:"questions"`
}

// HostQuestionStat etap özetindeki soru: metin ve doğru bilen grup sayısı.
type HostQuestionStat struct {
	Text         models.LocalizedText `json:"text"`
	CorrectCount int                  `json:"correct_count"`
}

// HostTiebreak eşitlik havuzunun durumu; oyunun havuzu yoksa null.
type HostTiebreak struct {
	RoundsPlayed  int `json:"rounds_played"`
	QuestionsLeft int `json:"questions_left"`
}

// HostState GET /host/game/state ve eylem yanıtlarındaki durum (PC §8.9).
type HostState struct {
	ServerNow        time.Time     `json:"server_now"`
	Game             HostGame      `json:"game"`
	HostDevices      []HostDevice  `json:"host_devices"`
	Rejoins          []HostRejoin  `json:"rejoins,omitempty"`
	DisplayConnected bool          `json:"display_connected"`
	Session          *HostSession  `json:"session"`
	Question         *HostQuestion `json:"question,omitempty"`
	NextQuestion     *HostNext     `json:"next_question,omitempty"`
	// Slide ekrandaki ara slayt (slide_shown); NextSlide "İleri"nin açacağı slayt.
	Slide        *HostSlide     `json:"slide,omitempty"`
	NextSlide    *HostSlide     `json:"next_slide,omitempty"`
	Teams        []HostTeam     `json:"teams"`
	OptionCounts map[string]int `json:"option_counts"`
	Results      *HostResults   `json:"results,omitempty"`
	// Summary yalnız oyun bitince (son etap `finished`).
	Summary  *GameSummary  `json:"summary,omitempty"`
	Champion *HostChampion `json:"champion,omitempty"`
	Theme    *Theme        `json:"theme,omitempty"`
}

// HostInput HostState üretimi için servis çıktılarıdır.
type HostInput struct {
	Now           time.Time
	View          *services.HostView // açık oturum yoksa nil
	Dir           *services.Directory
	Media         map[uuid.UUID]string
	Total         int64 // etaptaki toplam soru sayısı
	HostConnected bool
	// Devices oyunun geçerli host cihazları (is_self dahil); DisplayConnected en az bir display bağlı mı.
	Devices          []HostDevice
	DisplayConnected bool
	// PublicOrigin katılım adresinin kökü (ör. https://sorla.msheker.dev).
	PublicOrigin string
	Rejoins      []services.RejoinInfo
}

// NewHostState HostView'i host DTO'suna çevirir. Host'a ses URL'si verilmez (K4/S25).
func NewHostState(in HostInput) *HostState {
	st := &HostState{ServerNow: in.Now, Teams: []HostTeam{}, OptionCounts: map[string]int{},
		Theme: buildTheme(in.Dir, in.Media, false), HostDevices: in.Devices, DisplayConnected: in.DisplayConnected,
		Game: HostGame{ID: in.Dir.GameID, JoinMode: in.Dir.JoinMode, Status: in.Dir.Status, PIN: in.Dir.PIN,
			JoinURL: JoinURL(in.PublicOrigin, in.Dir.PIN), JoinClosed: in.Dir.JoinClosed}}
	for _, rj := range in.Rejoins {
		st.Rejoins = append(st.Rejoins, HostRejoin{ID: rj.ID, TeamID: rj.TeamID})
	}
	if st.HostDevices == nil {
		st.HostDevices = []HostDevice{}
	}
	if in.View == nil {
		return st
	}
	v := in.View
	st.ServerNow = v.ServerNow
	s := v.Session
	hs := &HostSession{ID: s.ID, StageID: s.StageID, StageCount: v.StageCount, Status: s.Status, Version: s.Version, Rev: s.Rev,
		ContentLocale: s.ContentLocale, DefaultLocale: in.Dir.DefaultLocale, ContentLocales: contentLocales(in.Dir.ContentLocales),
		PlayersEnabled: s.PlayersEnabled, OptionsWithTimer: s.OptionsWithTimer, Zoom: s.Zoom, FinalView: s.FinalView, GrandFinal: v.GrandFinal, GrandFinalLocked: v.GrandFinalLocked,
		ScoresClosed: v.ScoresClosed, NextFinalView: v.NextFinalView, DeadlineAt: s.DeadlineAt,
		RemainingMS: v.RemainingMS, HostConnected: in.HostConnected}
	if lt := v.LastTransition; lt != nil {
		t := &HostTransition{Action: lt.Action, At: lt.CreatedAt, HostSessionLabel: v.LastTransitionLabel}
		if lt.ActorType != nil {
			t.ActorType = *lt.ActorType
		}
		hs.LastTransition = t
	}
	st.Session = hs

	if q := v.Question; q != nil {
		hq := &HostQuestion{SQID: q.SQID, GameQuestionID: q.GameQuestionID, Type: q.Type, CorrectValue: q.CorrectValue, Ordinal: q.Ordinal, Total: in.Total, Status: q.Status,
			AnswerMode: q.AnswerMode, Points: q.Points, TimeLimitSec: q.TimeLimitSec, Text: q.Text, Passage: q.Passage,
			Explanation: q.Explanation, ImageURL: mediaURL(in.Media, q.ImageAssetID), Video: q.Video, Audio: q.Audio, HasAudio: q.HasAudio,
			CorrectOptionID: q.CorrectOptionID, ExtensionSecondsUsed: q.ExtensionSecondsUsed, TiebreakTeamIDs: q.TiebreakTeamIDs}
		hq.Options = hostOptions(q.Options)
		hq.Versus = newHostVersus(q.Versus, in.Media)
		st.Question = hq
	}
	st.Slide = hostSlide(v.Slide, in.Media)
	st.NextSlide = hostSlide(v.NextSlide, in.Media)
	if n := v.NextQuestion; n != nil {
		st.NextQuestion = &HostNext{GameQuestionID: n.GameQuestionID, Type: n.Type, Text: n.Text, Options: hostOptions(n.Options), CorrectOptionID: n.CorrectOptionID, EntryCount: n.EntryCount}
	}

	byTeam := map[uuid.UUID]services.HostTeamRow{}
	for _, r := range v.Teams {
		byTeam[r.TeamID] = r
	}
	for _, t := range in.Dir.Teams {
		row := byTeam[t.ID]
		ht := HostTeam{ID: t.ID, Number: t.Number, Name: t.Name, Color: t.Color, Shape: t.Shape, Fill: t.Fill,
			LogoURL: mediaURL(in.Media, t.LogoAssetID), Status: t.Status, ConnectedDevices: t.ConnectedDevices, Offline: t.Offline,
			Total: row.Total, QuestionDelta: row.QuestionDelta, Rank: row.Rank}
		if a := row.Answer; a != nil {
			ht.Answer = &HostAnswer{OptionID: a.OptionID, Value: a.NumericValue, Source: a.Source, AcceptedAt: a.AcceptedAt, ResponseMS: a.ResponseMS}
		}
		st.Teams = append(st.Teams, ht)
	}
	for id, n := range v.OptionCounts {
		st.OptionCounts[id.String()] = n
	}
	if res := v.Results; res != nil {
		hr := &HostResults{Ranking: []HostRank{}, Questions: []HostQuestionStat{}}
		for _, q := range v.QuestionStats {
			hr.Questions = append(hr.Questions, HostQuestionStat{Text: q.Text, CorrectCount: q.Correct})
		}
		for _, r := range res.Ranking {
			hr.Ranking = append(hr.Ranking, HostRank{TeamID: r.TeamID, Total: r.Total, CorrectCount: r.Correct, Tiebreak: r.Tiebreak, Rank: r.Rank})
		}
		if res.Tie != nil {
			hr.Tie = &HostTie{Rank: res.Tie.Rank, TeamIDs: res.Tie.TeamIDs, Slots: res.Tie.Slots, Final: res.Tie.Final}
		}
		if tb := v.Tiebreak; tb != nil {
			hr.Tiebreak = &HostTiebreak{RoundsPlayed: tb.RoundsPlayed, QuestionsLeft: tb.QuestionsLeft}
		}
		st.Results = hr
	}
	st.Summary = NewGameSummary(v.Summary)
	if c := v.Champion; c != nil {
		st.Champion = &HostChampion{Question: c.Question, Text: c.Text, ImageURL: mediaURL(in.Media, c.ImageAssetID)}
	}
	return st
}

// ActionResponse POST /host/game/:sid/actions/:action yanıtı. LastTransition, applied=false iken
// "zaten yapıldı / başka cihazdan değişti" notu için state.session.last_transition'ın kopyasıdır (E8).
type ActionResponse struct {
	Applied        bool            `json:"applied"`
	LastTransition *HostTransition `json:"last_transition"`
	State          *HostState      `json:"state"`
}

// NewActionResponse eylem yanıtını üretir.
func NewActionResponse(applied bool, st *HostState) ActionResponse {
	out := ActionResponse{Applied: applied, State: st}
	if st != nil && st.Session != nil {
		out.LastTransition = st.Session.LastTransition
	}
	return out
}

// ScoreEvent puan olayı (yalnızca host).
type ScoreEvent struct {
	ID              uuid.UUID  `json:"id"`
	Seq             int64      `json:"seq"`
	TeamID          uuid.UUID  `json:"team_id"`
	SQID            *uuid.UUID `json:"sq_id"`
	Kind            string     `json:"kind"`
	Delta           int        `json:"delta"`
	ReversesEventID *uuid.UUID `json:"reverses_event_id"`
	Reason          *string    `json:"reason"`
	ActorType       string     `json:"actor_type"`
	CreatedAt       time.Time  `json:"created_at"`
}

// NewScoreEvent puan olayını DTO'ya çevirir.
func NewScoreEvent(e models.ScoreEvent) ScoreEvent {
	return ScoreEvent{ID: e.ID, Seq: e.Seq, TeamID: e.TeamID, SQID: e.SQID, Kind: e.Kind, Delta: e.Delta,
		ReversesEventID: e.ReversesEventID, Reason: e.Reason, ActorType: e.ActorType, CreatedAt: e.CreatedAt}
}

// HostAnswerResponse host cevap yanıtı.
type HostAnswerResponse struct {
	ID         uuid.UUID  `json:"id"`
	SQID       uuid.UUID  `json:"sq_id"`
	TeamID     uuid.UUID  `json:"team_id"`
	OptionID   *uuid.UUID `json:"option_id"`
	Value      *float64   `json:"value,omitempty"`
	Source     string     `json:"source"`
	AcceptedAt time.Time  `json:"accepted_at"`
	ResponseMS *int       `json:"response_ms"`
}

// NewHostAnswer cevabı DTO'ya çevirir.
func NewHostAnswer(a models.Answer) HostAnswerResponse {
	return HostAnswerResponse{ID: a.ID, SQID: a.SQID, TeamID: a.TeamID, OptionID: a.OptionID, Value: a.NumericValue, Source: a.Source,
		AcceptedAt: a.AcceptedAt, ResponseMS: a.ResponseMS}
}

// PlayAnswerResponse POST /play/answers yanıtı: yalnızca grubun kendi bilgisi.
type PlayAnswerResponse struct {
	OptionID   *uuid.UUID `json:"option_id,omitempty"`
	Value      *float64   `json:"value,omitempty"`
	AcceptedAt time.Time  `json:"accepted_at"`
}

// PlayVoteResponse POST /play/vote yanıtıdır.
type PlayVoteResponse struct {
	EntryID    uuid.UUID `json:"entry_id"`
	AcceptedAt time.Time `json:"accepted_at"`
}

// HostVote host'un gördüğü grup oyudur.
type HostVote struct {
	TeamID     uuid.UUID `json:"team_id"`
	EntryID    uuid.UUID `json:"entry_id"`
	Source     string    `json:"source"`
	AcceptedAt time.Time `json:"accepted_at"`
}

// contentLocales nil dilimi JSON'da null yerine [] yazar.
func contentLocales(l []string) []string {
	if l == nil {
		return []string{}
	}
	return l
}

// HostSlide ara slayt (başlık tüm dillerde, görsel adresi, video).
type HostSlide struct {
	ID       uuid.UUID               `json:"id"`
	Title    models.LocalizedText    `json:"title"`
	ImageURL string                  `json:"image_url,omitempty"`
	Video    *services.QuestionVideo `json:"video,omitempty"`
}

func hostSlide(v *services.SlideView, media map[uuid.UUID]string) *HostSlide {
	if v == nil {
		return nil
	}
	return &HostSlide{ID: v.ID, Title: v.Title, ImageURL: mediaURL(media, v.ImageAssetID), Video: v.Video}
}
