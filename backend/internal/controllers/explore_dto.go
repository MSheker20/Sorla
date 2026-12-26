package controllers

import (
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
)

// Bu dosya Keşfet yanıt tipleridir. Başka hesabın içeriği gittiği için stüdyonun tipleri kullanılmaz: doğru cevap yalnız
// exploreAnswerDTO'dadır; e-posta, hesap kimliği, özel tema, medya etiketi ve oyun bilgisi hiçbirinde yoktur.
// Anahtarlar testdata/explore_allowlist.json ile birebir karşılaştırılır.

type exploreCardDTO struct {
	ID             uuid.UUID            `json:"id"`
	Title          models.LocalizedText `json:"title"`
	AccountName    string               `json:"account_name"`
	Category       *string              `json:"category"`
	Audience       *string              `json:"audience"`
	ContentLocales []string             `json:"content_locales"`
	DefaultLocale  string               `json:"default_locale"`
	QuestionCount  int                  `json:"question_count"`
	CopyCount      int                  `json:"copy_count"`
	CoverURL       *string              `json:"cover_url"`
	FirstQuestion  *cardQuestionDTO     `json:"first_question"`
	ThemeID        *uuid.UUID           `json:"theme_id"`
	SharedAt       *time.Time           `json:"shared_at"`
	Mine           bool                 `json:"mine"`
}

func toExploreCardDTO(c services.ExploreCard, me uuid.UUID) exploreCardDTO {
	out := exploreCardDTO{ID: c.ID, Title: c.Title, AccountName: c.AccountName, Category: c.Category, Audience: c.Audience,
		ContentLocales: []string(c.ContentLocales), DefaultLocale: c.DefaultLocale, QuestionCount: c.QuestionCount, CopyCount: c.CopyCount,
		CoverURL: c.CoverURL, ThemeID: c.ThemeID, SharedAt: utcPtr(c.SharedAt), Mine: c.OwnerID == me}
	if c.First != nil {
		out.FirstQuestion = &cardQuestionDTO{ThemeID: c.First.ThemeID, Text: c.First.Text, Options: c.First.Options}
	}
	return out
}

type exploreVideoDTO struct {
	ID       string `json:"id"`
	StartSec *int   `json:"start_sec"`
	EndSec   *int   `json:"end_sec"`
	Autoplay bool   `json:"autoplay"`
}

func toExploreVideoDTO(id *string, start, end *int, autoplay bool) *exploreVideoDTO {
	if id == nil {
		return nil
	}
	return &exploreVideoDTO{ID: *id, StartSec: start, EndSec: end, Autoplay: autoplay}
}

type exploreOptionDTO struct {
	ID            uuid.UUID            `json:"id"`
	Position      int16                `json:"position"`
	Text          models.LocalizedText `json:"text"`
	AudioURL      *string              `json:"audio_url"`
	AudioStartSec *int                 `json:"audio_start_sec"`
	AudioEndSec   *int                 `json:"audio_end_sec"`
}

type exploreEntryDTO struct {
	ID       uuid.UUID            `json:"id"`
	Position int16                `json:"position"`
	Text     models.LocalizedText `json:"text"`
	ImageURL *string              `json:"image_url"`
}

type exploreQuestionDTO struct {
	ID            uuid.UUID            `json:"id"`
	Position      int16                `json:"position"`
	Type          string               `json:"type"`
	Text          models.LocalizedText `json:"text"`
	Passage       models.LocalizedText `json:"passage"`
	TimeLimitSec  int16                `json:"time_limit_sec"`
	Points        int                  `json:"points"`
	ImageURL      *string              `json:"image_url"`
	ImageLayout   string               `json:"image_layout"`
	TextSize      string               `json:"text_size"`
	Font          string               `json:"font"`
	ThemeID       *uuid.UUID           `json:"theme_id"`
	AudioURL      *string              `json:"audio_url"`
	AudioStartSec *int                 `json:"audio_start_sec"`
	AudioEndSec   *int                 `json:"audio_end_sec"`
	Video         *exploreVideoDTO     `json:"video"`
	Options       []exploreOptionDTO   `json:"options"`
	Entries       []exploreEntryDTO    `json:"entries"`
}

type exploreSlideDTO struct {
	ID              uuid.UUID            `json:"id"`
	AfterQuestionID *uuid.UUID           `json:"after_question_id"`
	Position        int16                `json:"position"`
	Title           models.LocalizedText `json:"title"`
	ImageURL        *string              `json:"image_url"`
	Video           *exploreVideoDTO     `json:"video"`
	ThemeID         *uuid.UUID           `json:"theme_id"`
}

type explorePreviewDTO struct {
	exploreCardDTO
	Description models.LocalizedText `json:"description"`
	Questions   []exploreQuestionDTO `json:"questions"`
	Slides      []exploreSlideDTO    `json:"slides"`
	// MediaBytes tam kopyanın bakan hesaba ekleyeceği bayttır: AddedMedia'nın toplamı.
	MediaBytes     int             `json:"media_bytes"`
	AddedMedia     []addedMediaDTO `json:"added_media"`
	HasCustomTheme bool            `json:"has_custom_theme"`
}

// addedMediaDTO hesaba eklenecek bir dosyadır. Seçilen soruların maliyeti, onlardan birinde ya da (yeni quizde) kapakta
// geçen öğelerin toplamıdır; dosya birden çok soruda geçebildiği için soru başına sayı toplanamazdı.
type addedMediaDTO struct {
	Bytes       int         `json:"bytes"`
	Cover       bool        `json:"cover"`
	QuestionIDs []uuid.UUID `json:"question_ids"`
}

func toExplorePreviewDTO(p *services.ExplorePreview, me uuid.UUID) explorePreviewDTO {
	out := explorePreviewDTO{exploreCardDTO: toExploreCardDTO(p.Card, me), Description: p.Card.Description,
		Questions: make([]exploreQuestionDTO, len(p.Questions)), Slides: make([]exploreSlideDTO, len(p.Slides)),
		AddedMedia: make([]addedMediaDTO, len(p.AddedMedia)), HasCustomTheme: p.HasCustomTheme}
	for i, m := range p.AddedMedia {
		out.AddedMedia[i] = addedMediaDTO(m)
		out.MediaBytes += m.Bytes
	}
	for i, q := range p.Questions {
		d := exploreQuestionDTO{ID: q.ID, Position: q.Position, Type: q.Type, Text: q.Text, Passage: q.Passage, TimeLimitSec: q.TimeLimitSec,
			Points: q.Points, ImageURL: p.URL(q.ImageAssetID), ImageLayout: q.ImageLayout, TextSize: q.TextSize, Font: q.Font, ThemeID: q.ThemeID,
			AudioURL: p.URL(q.AudioAssetID), AudioStartSec: q.AudioStartSec, AudioEndSec: q.AudioEndSec,
			Video:   toExploreVideoDTO(q.VideoID, q.VideoStartSec, q.VideoEndSec, q.VideoAutoplay),
			Options: []exploreOptionDTO{}, Entries: []exploreEntryDTO{}}
		for _, o := range p.Options[q.ID] {
			d.Options = append(d.Options, exploreOptionDTO{ID: o.ID, Position: o.Position, Text: o.Text, AudioURL: p.URL(o.AudioAssetID),
				AudioStartSec: o.AudioStartSec, AudioEndSec: o.AudioEndSec})
		}
		for _, e := range q.Entries {
			d.Entries = append(d.Entries, exploreEntryDTO{ID: e.ID, Position: e.Position, Text: e.Text, ImageURL: p.URL(e.ImageAssetID)})
		}
		out.Questions[i] = d
	}
	for i, s := range p.Slides {
		out.Slides[i] = exploreSlideDTO{ID: s.ID, AfterQuestionID: s.AfterQuestionID, Position: s.Position, Title: s.Title, ImageURL: p.URL(s.ImageAssetID),
			Video: toExploreVideoDTO(s.VideoID, s.VideoStartSec, s.VideoEndSec, s.VideoAutoplay), ThemeID: s.ThemeID}
	}
	return out
}

type exploreAnswerDTO struct {
	QuestionID       uuid.UUID            `json:"question_id"`
	CorrectOptionIDs []uuid.UUID          `json:"correct_option_ids"`
	CorrectValue     *float64             `json:"correct_value"`
	Explanation      models.LocalizedText `json:"explanation"`
}

func toExploreAnswerDTOs(as []services.ExploreAnswer) []exploreAnswerDTO {
	out := make([]exploreAnswerDTO, len(as))
	for i, a := range as {
		out[i] = exploreAnswerDTO{QuestionID: a.QuestionID, CorrectOptionIDs: a.Correct, CorrectValue: a.CorrectValue, Explanation: a.Explanation}
	}
	return out
}

// lockedQuizDTO site sahibinin kilitli quiz önizlemesidir; cevaplar da içindedir.
type lockedQuizDTO struct {
	explorePreviewDTO
	Answers []exploreAnswerDTO `json:"answers"`
}

// sharingDTO quiz'in Keşfet durumudur; yalnız sahibine gider. Kaldıranın ve bildirenin kimliği yoktur.
type sharingDTO struct {
	Status        string     `json:"status"` // private | public | hidden | removed
	Category      *string    `json:"category"`
	Audience      *string    `json:"audience"`
	SharedAt      *time.Time `json:"shared_at"`
	CopyCount     int        `json:"copy_count"`
	RemovedAt     *time.Time `json:"removed_at"`
	RemovedReason *string    `json:"removed_reason"`
	RemovedNote   *string    `json:"removed_note"`
}

func toSharingDTO(q repository.QuizListRow, shareAllowed bool) sharingDTO {
	status := models.VisibilityPrivate
	switch {
	case q.RemovedAt != nil:
		status = "removed"
	case q.Visibility == models.VisibilityPublic && !shareAllowed:
		status = "hidden"
	case q.Visibility == models.VisibilityPublic:
		status = models.VisibilityPublic
	}
	return sharingDTO{Status: status, Category: q.Category, Audience: q.Audience, SharedAt: utcPtr(q.SharedAt), CopyCount: q.CopyCount,
		RemovedAt: utcPtr(q.RemovedAt), RemovedReason: q.RemovedReason, RemovedNote: q.RemovedNote}
}

// reportedQuizDTO moderatörün bildirim listesi öğesidir; hesap kimliği ve e-posta yoktur.
type reportedQuizDTO struct {
	QuizID        uuid.UUID            `json:"quiz_id"`
	Title         models.LocalizedText `json:"title"` // son bildirim anındaki başlık
	DefaultLocale string               `json:"default_locale"`
	// ConfirmTitle silme onayının beklediği güncel addır: yalnız site sahibine ve quiz silinebiliyorsa gider.
	ConfirmTitle        *string         `json:"confirm_title,omitempty"`
	ShareSuspendedUntil *time.Time      `json:"share_suspended_until"`
	AccountName         string          `json:"account_name"`
	Mine                bool            `json:"mine"` // bakan hesabın kendi quizi
	Visible             bool            `json:"visible"`
	Locked              bool            `json:"locked"`
	ReportCount         int             `json:"report_count"`
	Reports             []quizReportDTO `json:"reports"`
}

type quizReportDTO struct {
	Reason    string    `json:"reason"`
	Note      *string   `json:"note"`
	CreatedAt time.Time `json:"created_at"`
	Outcome   *string   `json:"outcome"`
	// ReporterName yalnız site sahibine gider; moderatörün yanıtında alan hiç yoktur.
	ReporterName *string `json:"reporter_name,omitempty"`
}

func toReportedQuizDTO(q services.ReportedQuiz, me uuid.UUID, owner bool) reportedQuizDTO {
	out := reportedQuizDTO{QuizID: q.ID, Title: q.Title, AccountName: q.AccountName, Mine: q.OwnerID == me, Visible: q.Visible, Locked: q.Locked, ReportCount: q.ReportCount,
		DefaultLocale: q.DefaultLocale, ShareSuspendedUntil: utcPtr(q.ShareSuspendedUntil), Reports: make([]quizReportDTO, len(q.Reports))}
	if owner && q.CurrentTitle != nil {
		confirm := services.ConfirmTitle(q.CurrentTitle, q.DefaultLocale)
		out.ConfirmTitle = &confirm
	}
	for i, r := range q.Reports {
		out.Reports[i] = quizReportDTO{Reason: r.Reason, Note: r.Note, CreatedAt: r.CreatedAt.UTC(), Outcome: r.Outcome}
		if owner {
			out.Reports[i].ReporterName = &r.ReporterName
		}
	}
	return out
}
