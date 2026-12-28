package services

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/google/uuid"
)

// Bu dosya cevap sızıntısı korumasının servis tarafıdır (PC §5, CODING_RULES §5.1).
// Host görünümü ile play/display görünümü AYRI tiplerdir. Public tiplerde doğru cevap ve
// açıklama yalnızca Reveal alanındadır; Reveal yalnızca oturum ve soru `revealed` iken doldurulur.
// Alanlar izin listesiyle doldurulur: yeni alan eklemek bu dosyada bilinçli karar gerektirir.

// ResolvedText dil çözümlemesinden geçmiş metin (PC §3.1).
type ResolvedText struct {
	Text   string `json:"text"`
	Locale string `json:"locale"`
}

func resolve(t models.LocalizedText, requested, def string) ResolvedText {
	txt, loc := t.Resolve(requested, def)
	return ResolvedText{Text: txt, Locale: loc}
}

func resolvePtr(t models.LocalizedText, requested, def string) *ResolvedText {
	if len(t) == 0 {
		return nil
	}
	r := resolve(t, requested, def)
	if r.Text == "" {
		return nil
	}
	return &r
}

// Audience play/display ayrımı.
type Audience int

const (
	AudienceDisplay Audience = iota + 1
	AudiencePlay
)

// PublicViewRequest play/display görünümü isteği.
type PublicViewRequest struct {
	SessionID uuid.UUID
	Audience  Audience
	TeamID    uuid.UUID // play: isteyen grup (kimlikten)
	Locale    string    // play: istenen dil (content_locales dışındaysa yok sayılır); display oturum dilini kullanır
}

// PublicOption şık: doğruluk alanı YOK.
type PublicOption struct {
	ID            uuid.UUID    `json:"id"`
	Position      int16        `json:"position"`
	Text          ResolvedText `json:"text"`
	AudioAssetID  *uuid.UUID   `json:"audio_asset_id,omitempty"`  // yalnızca display (S25)
	AudioStartSec *int         `json:"audio_start_sec,omitempty"` // yalnızca display
	AudioEndSec   *int         `json:"audio_end_sec,omitempty"`   // yalnızca display
}

// PublicReveal reveal sonrası açılan alanlar.
type PublicReveal struct {
	CorrectOptionID *uuid.UUID `json:"correct_option_id,omitempty"` // ilk doğru şık (geriye uyum); değer tahmininde yok
	CorrectValue    *float64   `json:"correct_value,omitempty"`     // yalnız değer tahmini
	// CorrectOptionIDs tüm doğru şıklardır; birden çok olabilir.
	CorrectOptionIDs []uuid.UUID   `json:"correct_option_ids,omitempty"`
	Explanation      *ResolvedText `json:"explanation,omitempty"`
}

// PublicQuestion play/display soru içeriği.
type PublicQuestion struct {
	SQID           uuid.UUID      `json:"sq_id"`
	GameQuestionID uuid.UUID      `json:"game_question_id"`
	Type           string         `json:"type"` // play cevap girişini seçer; sızıntı değildir
	Text           ResolvedText   `json:"text"`
	Passage        *ResolvedText  `json:"passage,omitempty"`
	ImageAssetID   *uuid.UUID     `json:"image_asset_id,omitempty"`
	ImageLayout    string         `json:"image_layout,omitempty"`
	TextSize       string         `json:"text_size,omitempty"`      // yalnızca display
	Font           string         `json:"font,omitempty"`           // yalnızca display
	Zoom           string         `json:"zoom,omitempty"`           // yalnızca display; oturumdan
	Video          *QuestionVideo `json:"video,omitempty"`          // yalnızca display
	AudioAssetID   *uuid.UUID     `json:"audio_asset_id,omitempty"` // yalnızca display (S25)
	Audio          *QuestionAudio `json:"audio,omitempty"`          // yalnızca display
	Options        []PublicOption `json:"options"`
	OptionsHidden  bool           `json:"options_hidden,omitempty"` // yalnızca display: şıklar süreyle gelecek, Options boştur
	Reveal         *PublicReveal  `json:"reveal,omitempty"`
	Versus         *VersusView    `json:"versus,omitempty"` // versus; Options geçerli eşleşmenin iki girişidir
}

// OwnAnswer play: grubun kendi cevabı; Correct yalnızca revealed'da.
type OwnAnswer struct {
	OptionID   *uuid.UUID `json:"option_id,omitempty"`
	Value      *float64   `json:"value,omitempty"` // değer tahmini
	AcceptedAt time.Time  `json:"accepted_at"`
	Correct    *bool      `json:"correct,omitempty"`
}

// Standing toplam puan ve sıra; Rank 0 ise ikisi de kapalıdır (ScoresClosed).
type Standing struct {
	TeamID uuid.UUID `json:"team_id"`
	Total  int       `json:"total"`
	Rank   int       `json:"rank"`
}

// PublicStage etap bağlamı (PC §8.10/§8.11). Doğru cevaba dair bilgi taşımaz. TiePending yalnızca
// stage_results'ta, kesme noktasında eşitlik karar beklerken true olur; hangi grupların eşit olduğu verilmez.
type PublicStage struct {
	Name         ResolvedText `json:"name"`
	Ordinal      int          `json:"ordinal"` // Stage.position + 1
	StageCount   int          `json:"stage_count"`
	AdvanceCount *int16       `json:"advance_count"`
	CarryIn      bool         `json:"carry_in"`
	IsLast       bool         `json:"is_last"`
	TiePending   bool         `json:"tie_pending"`
}

// PublicView play/display durumu (PC §5.1).
type PublicView struct {
	ServerNow     time.Time  `json:"server_now"`
	Status        string     `json:"status"`
	Version       int64      `json:"version"`
	Rev           int64      `json:"rev"`
	DeadlineAt    *time.Time `json:"deadline_at"`
	RemainingMS   *int       `json:"remaining_ms"`
	ContentLocale string     `json:"content_locale"`
	// Locale metinlerin çözüldüğü etkin dil: display'de oturum dili, play'de izinli istek dili (PC §10.3).
	Locale          string                  `json:"-"`
	Ordinal         int16                   `json:"ordinal"`
	TotalQuestions  int64                   `json:"total_questions"`
	TimeLimitMS     *int                    `json:"time_limit_ms"`
	Stage           *PublicStage            `json:"stage,omitempty"`
	PlayersDisabled bool                    `json:"players_disabled,omitempty"`
	Question        *PublicQuestion         `json:"question,omitempty"`
	AnsweredTeamIDs []uuid.UUID             `json:"answered_team_ids,omitempty"`
	TeamChoices     map[uuid.UUID]uuid.UUID `json:"team_choices,omitempty"`
	TeamValues      map[uuid.UUID]float64   `json:"team_values,omitempty"` // değer tahmini; yalnız revealed
	OptionCounts    map[uuid.UUID]int       `json:"option_counts,omitempty"`
	QuestionDeltas  map[uuid.UUID]int       `json:"question_deltas,omitempty"`
	// CorrectTeamIDs display: açılan soruyu bilen gruplar; puanlar kapalıyken de verilir.
	CorrectTeamIDs []uuid.UUID `json:"correct_team_ids,omitempty"`
	OwnAnswer      *OwnAnswer  `json:"own_answer,omitempty"`
	// PlayerMayAnswer play: answering + oyuncular açık + mod player'a izinli + grubun geçerli cevabı yok.
	// Grubun etapta aktif olması ayrıca (rehberden) kontrol edilir; kesin karar cevap POST'undadır (PC §8.10).
	PlayerMayAnswer bool `json:"-"`
	// ThemeID geçerli sorunun kendi teması; nil ise oyunun teması (lobi, etap sonucu ve finalde hep nil).
	ThemeID *uuid.UUID `json:"-"`
	// Slide yalnız display'de ve slide_shown iken dolar (play ara slayt içeriği almaz).
	Slide     *SlideView `json:"slide,omitempty"`
	Standings []Standing `json:"standings"`
	// ScoresClosed büyük final: puan ve sıra kapalı (PC §5.1). Oyun bitince birinci açılana dek sürer.
	ScoresClosed bool `json:"scores_closed,omitempty"`
	// Oyun bitince (son etap): display'de seçili görünüm ve bulgusu, play'de kendi grubunun bulguları.
	FinalView  string         `json:"final_view,omitempty"`
	Finding    *PublicFinding `json:"finding,omitempty"`
	Race       *PublicRace    `json:"race,omitempty"` // yalnız display'de ve yarış adımında
	Won        bool           `json:"won,omitempty"`  // yalnız play'de: büyük finalli oyunun birincisi
	OwnSummary *OwnSummary    `json:"own_summary,omitempty"`
	// Tie eşit küme (PC §5.1): eşitlik sorusunda ve eşitlik bekleyen stage_results'ta dolu.
	Tie *PublicTie `json:"tie,omitempty"`
	// Champion yalnız oylamadan oluşan oyunda son etap kapanınca (stage_results, finished), yalnız display'de.
	Champion *repository.Champion `json:"champion,omitempty"`
}

// questionStates sorunun içeriğinin görünür olduğu durumlar (play/display).
var questionStates = []string{models.StatusQuestionShown, models.StatusAnswering, models.StatusPaused, models.StatusLocked, models.StatusRevealed}

// PublicTie display ve play'e açık eşit küme; Round oynanmış/oynanan eşitlik turu sayısıdır.
type PublicTie struct {
	TeamIDs []uuid.UUID `json:"team_ids"`
	Round   int         `json:"round"`
}

// revealVisible doğru cevabın play/display'e açılabileceği TEK kapıdır.
func parseUUIDs(in models.StringArray) ([]uuid.UUID, error) {
	out := make([]uuid.UUID, len(in))
	for i, s := range in {
		id, err := uuid.Parse(s)
		if err != nil {
			return nil, fmt.Errorf("parse tiebreak team id: %w", err)
		}
		out[i] = id
	}
	return out, nil
}

func revealVisible(s *models.GameSession, sq *models.SessionQuestion) bool {
	return s.Status == models.StatusRevealed && sq != nil && sq.Status == models.SQRevealed && sq.RevealedAt != nil
}

func remainingMS(s *models.GameSession, now time.Time) *int {
	switch {
	case s.Status == models.StatusPaused && s.PausedRemainingMS != nil:
		v := *s.PausedRemainingMS
		return &v
	case s.Status == models.StatusAnswering && s.DeadlineAt != nil:
		v := int(s.DeadlineAt.Sub(now).Milliseconds())
		if v < 0 {
			v = 0
		}
		return &v
	}
	return nil
}

// PublicCorrectAnswer play/display için doğru şıkkı döner; yalnızca oturum ve geçerli soru
// revealed iken. Diğer her durumda ErrNotRevealed.
func (g *Game) PublicCorrectAnswer(ctx context.Context, sessionID uuid.UUID) (uuid.UUID, error) {
	s, err := g.closeIfExpired(ctx, sessionID)
	if err != nil {
		return uuid.Nil, err
	}
	if s.CurrentSQID == nil {
		return uuid.Nil, ErrNotRevealed
	}
	sq, err := g.store.Repo(ctx).FindSQ(*s.CurrentSQID)
	if err != nil {
		return uuid.Nil, mapRepoErr(err)
	}
	if !revealVisible(s, sq) {
		return uuid.Nil, ErrNotRevealed
	}
	if sq.CorrectOptionID == nil {
		return uuid.Nil, nil
	}
	return *sq.CorrectOptionID, nil
}

// publicStage etap bağlamını üretir: sıra, etap sayısı, ilerleme kuralı ve önceki etaptan puan taşıma.
func publicStage(r *repository.Repo, stage *models.GameStage, comp *models.Game, locale string, tiePending bool) (*PublicStage, error) {
	count, err := r.CountStages(stage.GameID)
	if err != nil {
		return nil, err
	}
	ps := &PublicStage{Name: resolve(stage.Title, locale, comp.DefaultLocale), Ordinal: int(stage.Position) + 1,
		StageCount: int(count), AdvanceCount: stage.AdvanceCount, TiePending: tiePending}
	ps.IsLast = ps.Ordinal >= ps.StageCount
	if stage.Position > 0 {
		prev, err := r.FindStageByPosition(stage.GameID, stage.Position-1)
		if err != nil && !errors.Is(err, repository.ErrNotFound) {
			return nil, err
		}
		if err == nil {
			ps.CarryIn = prev.CarryPoints && prev.AdvanceCount != nil
		}
	}
	return ps, nil
}

// PublicState play/display görünümünü PC §5.1 tablosuna göre üretir.
func (g *Game) PublicState(ctx context.Context, req PublicViewRequest) (*PublicView, error) {
	switch req.Audience {
	case AudienceDisplay:
		return g.publicState(ctx, req.SessionID, req.Audience, req.Locale, nil)
	case AudiencePlay:
		p, err := g.PlayShared(ctx, req.SessionID, req.Locale)
		if err != nil {
			return nil, err
		}
		return p.ForTeam(req.TeamID), nil
	}
	return nil, ErrValidation
}

// publicState görünümü üretir. Play'de gruba özel hiçbir alan doldurulmaz; onların verisi own'a yazılır
// ve görünüme yalnız PlayShared.ForTeam ile girer. Display'de own nil'dir.
func (g *Game) publicState(ctx context.Context, sessionID uuid.UUID, aud Audience, lang string, own *playOwn) (*PublicView, error) {
	s, err := g.closeIfExpired(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	r := g.store.Repo(ctx)
	now := g.clock.Now()
	comp, err := r.FindGame(s.GameID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	total, err := r.CountGameQuestions(s.StageID)
	if err != nil {
		return nil, err
	}
	v := &PublicView{ServerNow: now, Status: s.Status, Version: s.Version, Rev: s.Rev, DeadlineAt: s.DeadlineAt,
		RemainingMS: remainingMS(s, now), ContentLocale: s.ContentLocale, TotalQuestions: total}
	// Soru görünmeyen durumlarda da (lobi, skor tablosu) play, yarışmacı ekranının kapalı olduğunu bilmeli.
	if aud == AudiencePlay && !s.PlayersEnabled {
		v.PlayersDisabled = true
	}

	stage, err := r.FindStage(s.StageID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	res, err := computeResults(r, s, stage)
	if err != nil {
		return nil, err
	}
	v.Locale = s.ContentLocale
	if aud == AudiencePlay {
		v.Locale = models.EffectiveLocale(lang, s.ContentLocale, comp.ContentLocales)
	}
	if v.Stage, err = publicStage(r, stage, comp, v.Locale, s.Status == models.StatusStageResults && res.Tie != nil); err != nil {
		return nil, err
	}
	// Yalnız oylama oynandıysa etap sonucunda da 0 puanlı tablo yerine şampiyon görünür.
	var champion *repository.Champion
	if s.Status == models.StatusStageResults && v.Stage.IsLast {
		if champion, err = r.VoteOnlyChampion(s.GameID); err != nil {
			return nil, err
		}
		if aud == AudienceDisplay {
			v.Champion = champion
		}
	}
	if v.ScoresClosed = scoresHidden(comp, s, v.Stage.IsLast, champion != nil); v.ScoresClosed {
		v.Standings = publicStandings(s, res.Ranking, aud)
	} else {
		for _, row := range res.Ranking {
			v.Standings = append(v.Standings, Standing{TeamID: row.TeamID, Total: row.Total, Rank: row.Rank})
		}
	}

	var sq *models.SessionQuestion
	var q *models.GameQuestion // soru ekrandayken ve ardından gelen puan tablosu/ara slaytta dolu
	if s.CurrentSQID != nil {
		sq, err = r.FindSQ(*s.CurrentSQID)
		if err != nil {
			return nil, mapRepoErr(err)
		}
		v.Ordinal = sq.Ordinal
		if contains(questionStates, s.Status) || s.Status == models.StatusScoreboard || s.Status == models.StatusSlideShown {
			if q, err = r.FindGameQuestion(sq.GameQuestionID); err != nil {
				return nil, mapRepoErr(err)
			}
			v.ThemeID = q.ThemeID
		}
	}
	var slide *models.GameSlide
	if s.Status == models.StatusSlideShown && s.CurrentSlideID != nil {
		if slide, err = r.FindGameSlide(*s.CurrentSlideID); err != nil {
			return nil, mapRepoErr(err)
		}
		v.ThemeID = slide.ThemeID // önceki sorunun teması slayda taşınmaz
	}
	tiebreakSQ := sq != nil && sq.TiebreakTeamIDs != nil && contains(questionStates, s.Status)
	if tiebreakSQ || (s.Status == models.StatusStageResults && res.Tie != nil) {
		rounds, err := r.CountTiebreakSQs(s.ID)
		if err != nil {
			return nil, err
		}
		v.Tie = &PublicTie{Round: int(rounds)}
		if tiebreakSQ {
			if v.Tie.TeamIDs, err = parseUUIDs(sq.TiebreakTeamIDs); err != nil {
				return nil, err
			}
		} else {
			v.Tie.TeamIDs = res.Tie.TeamIDs
		}
	}
	if s.Status == models.StatusFinished && v.Stage.IsLast {
		if err := g.fillFinal(r, s, res.Ranking, v, aud, own, comp); err != nil {
			return nil, err
		}
	}
	if sq == nil || !contains(questionStates, s.Status) || sq.Status == models.SQSkipped || sq.Status == models.SQVoided {
		if aud == AudienceDisplay && slide != nil {
			v.Slide = slideView(slide, s.VideoPlaying)
			v.Slide.Zoom = s.Zoom
		}
		// Soru dışı durumlar: display son revealed sorunun puanlarını görebilir (§5.1 "son soru").
		if aud == AudienceDisplay && !v.ScoresClosed && sq != nil && sq.Status == models.SQRevealed &&
			(s.Status == models.StatusScoreboard || s.Status == models.StatusStageResults || s.Status == models.StatusFinished) {
			if v.QuestionDeltas, err = r.QuestionDeltas(sq.ID); err != nil {
				return nil, err
			}
		}
		return v, nil
	}
	locale := v.Locale
	versus, err := versusView(r, s, sq)
	if err != nil {
		return nil, err
	}
	// Oylamada soru finale kadar açılmış sayılmaz; görünürlüğü eşleşmenin sonucu belirler.
	revealed := revealVisible(s, sq) || (versus != nil && s.Status == models.StatusRevealed)

	answers, err := validAnswers(r, s, sq)
	if err != nil {
		return nil, err
	}

	if aud == AudiencePlay {
		own.answers = answers
		own.open = s.Status == models.StatusAnswering && s.PlayersEnabled && sq.AnswerMode != models.ModeHost
		own.tiebreak = sq.TiebreakTeamIDs
		if revealed {
			if !v.ScoresClosed {
				if own.deltas, err = r.QuestionDeltas(sq.ID); err != nil {
					return nil, err
				}
			}
			if versus == nil {
				if own.correct, err = correctAnswers(r, sq, answers); err != nil {
					return nil, err
				}
			}
		}
		if !s.PlayersEnabled {
			v.PlayersDisabled = true
			return v, nil
		}
	} else {
		for _, a := range answers {
			v.AnsweredTeamIDs = append(v.AnsweredTeamIDs, a.TeamID)
		}
		if revealed {
			v.TeamChoices = map[uuid.UUID]uuid.UUID{}
			v.TeamValues = map[uuid.UUID]float64{}
			v.OptionCounts = map[uuid.UUID]int{}
			for _, a := range answers {
				if a.OptionID != nil {
					v.TeamChoices[a.TeamID] = *a.OptionID
					v.OptionCounts[*a.OptionID]++
				} else if a.NumericValue != nil {
					v.TeamValues[a.TeamID] = *a.NumericValue
				}
			}
			if v.QuestionDeltas, err = r.QuestionDeltas(sq.ID); err != nil {
				return nil, err
			}
		}
	}

	opts, err := r.ListGameOptions(q.ID)
	if err != nil {
		return nil, err
	}
	if revealed && versus == nil && aud == AudienceDisplay {
		v.CorrectTeamIDs = correctTeams(answers, opts, v.QuestionDeltas)
		if v.ScoresClosed {
			v.QuestionDeltas = nil
		}
	}
	// Süre halkası oranı için sorunun toplam süresi (uzatmalar dahil); sızıntı değildir.
	used, err := r.SumExtensionSeconds(s.ID, windowID(s, sq))
	if err != nil {
		return nil, err
	}
	limitMS := (int(versus.windowSec(q)) + used) * 1000
	v.TimeLimitMS = &limitMS
	// Play hiçbir durumda soru/şık metni, pasaj, açıklama ya da soru medyası almaz (PC §5.1, K3):
	// bu alanlar yalnızca display için doldurulur.
	display := aud == AudienceDisplay
	pq := &PublicQuestion{SQID: sq.ID, GameQuestionID: q.ID, Type: q.Type}
	if display {
		pq.Text = resolve(q.Text, locale, comp.DefaultLocale)
		pq.Passage = resolvePtr(q.Passage, locale, comp.DefaultLocale)
		pq.ImageAssetID, pq.AudioAssetID, pq.ImageLayout = q.ImageAssetID, q.AudioAssetID, q.ImageLayout
		pq.TextSize, pq.Font, pq.Zoom = q.TextSize, q.Font, s.Zoom
		pq.Video = videoOf(q, s)
		pq.Audio = audioOf(q, opts, s)
		if pq.OptionsHidden = optionsHidden(q, s); pq.OptionsHidden {
			opts = nil
		}
	}
	for _, o := range opts {
		po := PublicOption{ID: o.ID, Position: o.Position}
		if display {
			po.Text = resolve(o.Text, locale, comp.DefaultLocale)
			po.AudioAssetID, po.AudioStartSec, po.AudioEndSec = o.AudioAssetID, o.AudioStartSec, o.AudioEndSec
		}
		pq.Options = append(pq.Options, po)
	}
	if versus != nil {
		pq.Versus = versus
		for i, e := range versus.sides() {
			po := PublicOption{ID: e.ID, Position: int16(i)}
			if display {
				po.Text = resolve(e.Text, locale, comp.DefaultLocale)
			}
			pq.Options = append(pq.Options, po)
		}
		if display && (revealed || (q.LiveTally && s.Status != models.StatusQuestionShown)) {
			v.OptionCounts = versus.counts(answers)
		}
		if !display {
			versus.Entries, versus.Matches = nil, nil // K5: girişler ve tablo telefona gitmez
		}
	} else if revealed {
		pq.Reveal = &PublicReveal{CorrectOptionID: sq.CorrectOptionID, CorrectValue: q.CorrectValue}
		for _, o := range opts {
			if o.IsCorrect {
				pq.Reveal.CorrectOptionIDs = append(pq.Reveal.CorrectOptionIDs, o.ID)
			}
		}
		if display {
			pq.Reveal.Explanation = resolvePtr(q.Explanation, locale, comp.DefaultLocale)
		}
	}
	v.Question = pq
	return v, nil
}

// ---- host görünümü (her durumda doğru cevabı içerir; PC §5.1 son sütun)

// HostOption şık + doğruluk.
type HostOption struct {
	ID        uuid.UUID
	Position  int16
	Text      models.LocalizedText
	IsCorrect bool
	HasAudio  bool // ses adresi verilmez (S25)
}

// HostQuestion host'un gördüğü soru (ham çok dilli metin, doğru şık, açıklama).
type HostQuestion struct {
	SQID                 uuid.UUID
	GameQuestionID       uuid.UUID
	Type                 string
	Ordinal              int16
	Status               string
	AnswerMode           string
	Points               int
	TimeLimitSec         int16
	Text                 models.LocalizedText
	Passage              models.LocalizedText
	Explanation          models.LocalizedText
	ImageAssetID         *uuid.UUID
	ImageLayout          string
	Video                *QuestionVideo
	Audio                *QuestionAudio
	HasAudio             bool // sorunun kendi sesi var mı (yalnız şıklarda ses olabilir)
	Options              []HostOption
	CorrectOptionID      *uuid.UUID
	CorrectValue         *float64
	ExtensionSecondsUsed int
	TiebreakTeamIDs      []uuid.UUID // eşitlik turu sorusunda eşit küme; normal soruda nil
	Versus               *VersusView // versus; Options geçerli eşleşmenin iki girişidir
}

// HostNextQuestion sıradaki sorunun önizlemesi (metin, şıklar, doğru şık); yalnız host görür.
type HostNextQuestion struct {
	GameQuestionID  uuid.UUID
	Type            string
	Text            models.LocalizedText
	Options         []HostOption
	CorrectOptionID *uuid.UUID
	EntryCount      int // versus
}

// HostTeamRow grup satırı.
type HostTeamRow struct {
	TeamID        uuid.UUID
	Number        int
	Status        string
	Answer        *models.Answer
	Total         int
	QuestionDelta int
	Rank          int
}

// HostView host durumu.
type HostView struct {
	ServerNow      time.Time
	Session        models.GameSession
	RemainingMS    *int
	LastTransition *models.SessionTransition
	// LastTransitionLabel son geçişi yapan host cihazının etiketi (host aktörü değilse ya da etiket yoksa boş).
	LastTransitionLabel string
	Question            *HostQuestion
	QuestionStats       []repository.QuestionCorrect // yalnız Results doluyken
	NextQuestion        *HostNextQuestion
	// Slide ekrandaki ara slayt (slide_shown); NextSlide şimdi sırası gelen gösterilmemiş slayt.
	Slide        *SlideView
	NextSlide    *SlideView
	Teams        []HostTeamRow
	OptionCounts map[uuid.UUID]int
	Results      *StageResults
	// Tiebreak oyunun eşitlik havuzu varsa ve sonuç ekranındaysa dolu (PC §8.9 results.tiebreak).
	Tiebreak *TiebreakInfo
	// Summary oyunun özeti; yalnız son etap kesinleşince.
	Summary *GameSummary
	// Champion yalnız oylamadan oluşan oyun bitince.
	Champion *repository.Champion
	// GrandFinal oyunun ayarı; GrandFinalLocked kapandıktan sonra kapatıldı, yeniden açılamaz; ScoresClosed
	// puanlar şu an salona kapalı mı; NextFinalView törenin sıradaki adımı.
	GrandFinal       bool
	GrandFinalLocked bool
	ScoresClosed     bool
	NextFinalView    string
	// StageCount oyunun etap sayısı; tek etaplı oyunda host "etap" adımlarını görmez.
	StageCount int
}

// TiebreakInfo eşitlik havuzunun durumu.
type TiebreakInfo struct {
	RoundsPlayed  int
	QuestionsLeft int
}

// HostState host görünümünü üretir.
func (g *Game) HostState(ctx context.Context, sessionID uuid.UUID) (*HostView, error) {
	s, err := g.closeIfExpired(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	r := g.store.Repo(ctx)
	now := g.clock.Now()
	v := &HostView{ServerNow: now, Session: *s, RemainingMS: remainingMS(s, now), OptionCounts: map[uuid.UUID]int{}}
	if tr, err := r.LastTransition(s.ID); err == nil {
		v.LastTransition = tr
		if tr.ActorID != nil && tr.ActorType != nil && *tr.ActorType != models.ActorAdmin {
			hs, err := r.FindHostSession(*tr.ActorID)
			if err != nil && !errors.Is(err, repository.ErrNotFound) {
				return nil, err
			}
			if err == nil && hs.Label != nil {
				v.LastTransitionLabel = *hs.Label
			}
		}
	} else if !errors.Is(err, repository.ErrNotFound) {
		return nil, err
	}
	stage, err := r.FindStage(s.StageID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	res, err := hostResults(r, s, stage)
	if err != nil {
		return nil, err
	}
	if err := fillGrandFinal(r, s, stage, res, v); err != nil {
		return nil, err
	}
	if s.Status == models.StatusStageResults || s.Status == models.StatusFinished {
		v.Results = res
		if v.QuestionStats, err = r.QuestionCorrectCounts(s.ID); err != nil {
			return nil, err
		}
		if v.Tiebreak, err = tiebreakInfo(r, s); err != nil {
			return nil, err
		}
	}
	if s.Status == models.StatusFinished {
		if v.Summary, err = g.finalSummary(r, s); err != nil {
			return nil, err
		}
		if v.Summary != nil {
			if v.Champion, err = r.VoteOnlyChampion(s.GameID); err != nil {
				return nil, err
			}
		}
	}
	byTeam := map[uuid.UUID]RankRow{}
	for _, row := range res.Ranking {
		byTeam[row.TeamID] = row
	}
	answers := map[uuid.UUID]*models.Answer{}
	deltas := map[uuid.UUID]int{}
	if s.CurrentSQID != nil {
		sq, err := r.FindSQ(*s.CurrentSQID)
		if err != nil {
			return nil, mapRepoErr(err)
		}
		hq, err := hostQuestion(r, s, sq)
		if err != nil {
			return nil, err
		}
		v.Question = hq
		list, err := validAnswers(r, s, sq)
		if err != nil {
			return nil, err
		}
		for i := range list {
			answers[list[i].TeamID] = &list[i]
			if list[i].OptionID != nil {
				v.OptionCounts[*list[i].OptionID]++
			}
		}
		if deltas, err = r.QuestionDeltas(sq.ID); err != nil {
			return nil, err
		}
	}
	if s.Status == models.StatusSlideShown && s.CurrentSlideID != nil {
		sl, err := r.FindGameSlide(*s.CurrentSlideID)
		if err != nil {
			return nil, mapRepoErr(err)
		}
		v.Slide = slideView(sl, s.VideoPlaying)
	}
	if !s.IsTerminal() && s.Status != models.StatusStageResults {
		next, err := nextSlide(r, s)
		if err != nil {
			return nil, err
		}
		if next != nil {
			v.NextSlide = slideView(next, false)
		}
	}
	if s.Status == models.StatusStageResults && res.Tie != nil && v.Tiebreak != nil && v.Tiebreak.QuestionsLeft > 0 {
		v.NextQuestion, err = nextPoolQuestion(r, s.GameID) // §5.1: yalnız eşitlik varken sıradaki havuz sorusu
	} else {
		v.NextQuestion, err = nextQuestion(r, s)
	}
	if err != nil {
		return nil, err
	}
	sts, err := r.ListStageTeams(s.StageID)
	if err != nil {
		return nil, err
	}
	for _, st := range sts {
		row := byTeam[st.TeamID]
		v.Teams = append(v.Teams, HostTeamRow{TeamID: st.TeamID, Number: int(st.Position) + 1, Status: st.Status,
			Answer: answers[st.TeamID], Total: row.Total, QuestionDelta: deltas[st.TeamID], Rank: row.Rank})
	}
	return v, nil
}

func hostQuestion(r *repository.Repo, s *models.GameSession, sq *models.SessionQuestion) (*HostQuestion, error) {
	q, err := r.FindGameQuestion(sq.GameQuestionID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	opts, err := r.ListGameOptions(q.ID)
	if err != nil {
		return nil, err
	}
	used, err := r.SumExtensionSeconds(s.ID, windowID(s, sq))
	if err != nil {
		return nil, err
	}
	hq := &HostQuestion{SQID: sq.ID, GameQuestionID: q.ID, Type: q.Type, Ordinal: sq.Ordinal, Status: sq.Status, AnswerMode: sq.AnswerMode,
		Points: sq.Points, TimeLimitSec: q.TimeLimitSec, Text: q.Text, Passage: q.Passage, Explanation: q.Explanation,
		ImageAssetID: q.ImageAssetID, ImageLayout: q.ImageLayout, Video: videoOf(q, s), Audio: audioOf(q, opts, s), HasAudio: q.AudioAssetID != nil, CorrectOptionID: sq.CorrectOptionID, CorrectValue: q.CorrectValue,
		ExtensionSecondsUsed: used}
	for _, o := range opts {
		hq.Options = append(hq.Options, HostOption{ID: o.ID, Position: o.Position, Text: o.Text, IsCorrect: o.IsCorrect, HasAudio: o.AudioAssetID != nil})
	}
	if hq.Versus, err = versusView(r, s, sq); err != nil {
		return nil, err
	}
	if hq.Versus != nil {
		hq.TimeLimitSec = hq.Versus.windowSec(q)
		for i, e := range hq.Versus.sides() {
			hq.Options = append(hq.Options, HostOption{ID: e.ID, Position: int16(i), Text: e.Text})
		}
	}
	if sq.TiebreakTeamIDs != nil {
		if hq.TiebreakTeamIDs, err = parseUUIDs(sq.TiebreakTeamIDs); err != nil {
			return nil, err
		}
	}
	return hq, nil
}

func tiebreakInfo(r *repository.Repo, s *models.GameSession) (*TiebreakInfo, error) {
	has, err := r.HasPool(s.GameID)
	if err != nil || !has {
		return nil, err
	}
	left, err := r.PoolLeft(s.GameID)
	if err != nil {
		return nil, err
	}
	rounds, err := r.CountTiebreakSQs(s.ID)
	if err != nil {
		return nil, err
	}
	return &TiebreakInfo{RoundsPlayed: int(rounds), QuestionsLeft: int(left)}, nil
}

func nextPoolQuestion(r *repository.Repo, gameID uuid.UUID) (*HostNextQuestion, error) {
	q, err := r.NextPoolQuestion(gameID)
	if err != nil {
		return nil, err
	}
	return previewOf(r, q)
}

// nextQuestion show_question'ın parametresiz seçeceği soruyu önizler.
func nextQuestion(r *repository.Repo, s *models.GameSession) (*HostNextQuestion, error) {
	if s.IsTerminal() {
		return nil, nil
	}
	questions, err := r.ListGameQuestions(s.StageID)
	if err != nil {
		return nil, err
	}
	sqs, err := r.ListSQs(s.ID)
	if err != nil {
		return nil, err
	}
	played := map[uuid.UUID]string{}
	for _, sq := range sqs {
		played[sq.GameQuestionID] = sq.Status
	}
	var pick *models.GameQuestion
	for i := range questions {
		if _, ok := played[questions[i].ID]; !ok {
			pick = &questions[i]
			break
		}
	}
	if pick == nil {
		for i := range questions {
			if played[questions[i].ID] == models.SQSkipped {
				pick = &questions[i]
				break
			}
		}
	}
	if pick == nil {
		return nil, nil
	}
	return previewOf(r, pick)
}

func previewOf(r *repository.Repo, pick *models.GameQuestion) (*HostNextQuestion, error) {
	opts, err := r.ListGameOptions(pick.ID)
	if err != nil {
		return nil, err
	}
	nq := &HostNextQuestion{GameQuestionID: pick.ID, Type: pick.Type, Text: pick.Text}
	for i := range opts {
		nq.Options = append(nq.Options, HostOption{ID: opts[i].ID, Position: opts[i].Position, Text: opts[i].Text, IsCorrect: opts[i].IsCorrect})
		if opts[i].IsCorrect && nq.CorrectOptionID == nil {
			id := opts[i].ID
			nq.CorrectOptionID = &id
		}
	}
	if pick.Type == questiontypes.Versus {
		entries, err := r.ListGameEntries(pick.ID)
		if err != nil {
			return nil, err
		}
		nq.EntryCount = len(entries)
	}
	return nq, nil
}

// correctTeams açılan soruyu bilen gruplardır; değer tahmininde puan alan bilmiş sayılır.
func correctTeams(answers []models.Answer, opts []models.GameOption, deltas map[uuid.UUID]int) []uuid.UUID {
	var out []uuid.UUID
	for _, a := range answers {
		if a.OptionID == nil {
			if deltas[a.TeamID] > 0 {
				out = append(out, a.TeamID)
			}
		} else if slices.ContainsFunc(opts, func(o models.GameOption) bool { return o.ID == *a.OptionID && o.IsCorrect }) {
			out = append(out, a.TeamID)
		}
	}
	return out
}

// correctAnswers cevapların (kimliğiyle) doğru sayılıp sayılmadığını söyler: şıklı soruda doğru kümesinde mi,
// değer tahmininde puan aldı mı (en yakın grup(lar)).
func correctAnswers(r *repository.Repo, sq *models.SessionQuestion, answers []models.Answer) (map[uuid.UUID]bool, error) {
	out := make(map[uuid.UUID]bool, len(answers))
	if len(answers) == 0 {
		return out, nil
	}
	correct, err := correctOptionIDs(r, sq.GameQuestionID)
	if err != nil {
		return nil, err
	}
	var deltas map[uuid.UUID]int
	if slices.ContainsFunc(answers, func(a models.Answer) bool { return a.OptionID == nil }) {
		if deltas, err = r.QuestionDeltas(sq.ID); err != nil {
			return nil, err
		}
	}
	for _, a := range answers {
		if a.OptionID == nil {
			out[a.ID] = deltas[a.TeamID] > 0
		} else {
			out[a.ID] = slices.Contains(correct, *a.OptionID)
		}
	}
	return out, nil
}
