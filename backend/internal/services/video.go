package services

import (
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services/questiontypes"
	"github.com/google/uuid"
	"net/url"
	"regexp"
	"slices"
	"strings"
)

var youtubeID = regexp.MustCompile(`^[A-Za-z0-9_-]{11}$`)

// maxVideoSec oynatma aralığının üst sınırı (24 saat); şema CHECK'i ile aynı.
const maxVideoSec = 86400

// ParseYouTubeID bir YouTube adresinden (watch, youtu.be, shorts, embed, live) ya da çıplak
// kimlikten 11 karakterlik video kimliğini çıkarır. Yalnız YouTube alan adları kabul edilir.
func ParseYouTubeID(raw string) (string, bool) {
	raw = strings.TrimSpace(raw)
	if youtubeID.MatchString(raw) {
		return raw, true
	}
	if !strings.Contains(raw, "://") {
		raw = "https://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") {
		return "", false
	}
	host := strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
	host = strings.TrimPrefix(host, "m.")
	var id string
	switch host {
	case "youtu.be":
		id = strings.Trim(u.Path, "/")
	case "youtube.com", "music.youtube.com", "youtube-nocookie.com":
		if u.Path == "/watch" {
			id = u.Query().Get("v")
			break
		}
		for _, p := range []string{"/shorts/", "/embed/", "/live/", "/v/"} {
			if rest, ok := strings.CutPrefix(u.Path, p); ok {
				id = strings.Trim(rest, "/")
			}
		}
	default:
		return "", false
	}
	if !youtubeID.MatchString(id) {
		return "", false
	}
	return id, true
}

// validRange isteğe bağlı oynatma aralığını (video ve ses) denetler.
func validRange(start, end *int) bool {
	return (start == nil || (*start >= 0 && *start <= maxVideoSec)) && (end == nil || (*end >= 1 && *end <= maxVideoSec)) &&
		(start == nil || end == nil || *end > *start)
}

// videoInput stüdyo girdisindeki video alanlarını doğrular; boş adres = video yok.
func videoInput(rawURL string, start, end *int, autoplay bool, hasImage bool) (id *string, s, e *int, ap bool, err error) {
	if strings.TrimSpace(rawURL) == "" {
		return nil, nil, nil, false, nil
	}
	v, ok := ParseYouTubeID(rawURL)
	if !ok {
		return nil, nil, nil, false, ErrInvalidVideoURL
	}
	if hasImage {
		return nil, nil, nil, false, ErrVideoWithImage
	}
	if !validRange(start, end) {
		return nil, nil, nil, false, ErrValidation
	}
	return &v, start, end, autoplay, nil
}

// QuestionVideo display ve host'a giden video bilgisidir (play'e hiç gitmez, PC §5.1).
// Playing oturumun anlık oynatma durumudur.
type QuestionVideo struct {
	ID       string `json:"id"`
	StartSec *int   `json:"start_sec,omitempty"`
	EndSec   *int   `json:"end_sec,omitempty"`
	Autoplay bool   `json:"autoplay"`
	Playing  bool   `json:"playing"`
}

func videoOf(q *models.GameQuestion, s *models.GameSession) *QuestionVideo {
	if q.VideoID == nil {
		return nil
	}
	// slide_shown'da oynatma durumu slaydındır; soru videosu duruyor sayılır.
	return &QuestionVideo{ID: *q.VideoID, StartSec: q.VideoStartSec, EndSec: q.VideoEndSec, Autoplay: q.VideoAutoplay,
		Playing: s.VideoPlaying && s.Status != models.StatusSlideShown}
}

// QuestionAudio sorunun ses durumu: display ve host'a gider, play'e hiç gitmez. Ses adresi burada yoktur;
// yalnız display ayrıca alır (S25). Aralık soru sesinindir (şıklarınki şıktadır); Playing şık seslerini de kapsar.
type QuestionAudio struct {
	StartSec *int `json:"start_sec,omitempty"`
	EndSec   *int `json:"end_sec,omitempty"`
	Playing  bool `json:"playing"`
	// Track çalan ses: yok = soru, sonra şıklar sırayla; 0 = soru; 1-6 = şık (konum + 1).
	Track *int16 `json:"track,omitempty"`
}

// optionsHidden şıklar display'e henüz gitmiyor mu: "şıklar süreyle gelsin" açık ve süre başlamadı.
func optionsHidden(q *models.GameQuestion, s *models.GameSession) bool {
	return s.OptionsWithTimer && s.Status == models.StatusQuestionShown &&
		(q.Type == questiontypes.MultipleChoice || q.Type == questiontypes.TrueFalse)
}

// trackHasAudio istenen sesin çalınabilir olup olmadığını döner (track: QuestionAudio.Track); gizli şıkkın sesi çalınmaz.
func trackHasAudio(q *models.GameQuestion, opts []models.GameOption, track *int16, hidden bool) bool {
	switch {
	case track == nil:
		return hasAudio(q, opts)
	case *track == 0:
		return q.AudioAssetID != nil
	}
	return !hidden && slices.ContainsFunc(opts, func(o models.GameOption) bool { return o.Position == *track-1 && o.AudioAssetID != nil })
}

// hasAudio soruda ya da şıklarından birinde ses var mı.
func hasAudio(q *models.GameQuestion, opts []models.GameOption) bool {
	return q.AudioAssetID != nil || slices.ContainsFunc(opts, func(o models.GameOption) bool { return o.AudioAssetID != nil })
}

func audioOf(q *models.GameQuestion, opts []models.GameOption, s *models.GameSession) *QuestionAudio {
	if !hasAudio(q, opts) {
		return nil
	}
	return &QuestionAudio{StartSec: q.AudioStartSec, EndSec: q.AudioEndSec,
		Playing: s.AudioPlaying && s.Status != models.StatusSlideShown, Track: s.AudioTrack}
}

// SlideView ara slayt içeriğidir: display'e ekrandaki slayt, host'a ekrandaki ve sıradaki slayt.
type SlideView struct {
	ID           uuid.UUID            `json:"id"`
	Title        models.LocalizedText `json:"title"`
	ImageAssetID *uuid.UUID           `json:"image_asset_id,omitempty"`
	Video        *QuestionVideo       `json:"video,omitempty"`
	// Zoom yalnız display'de: host'un medya büyütmesi (none | media).
	Zoom string `json:"zoom,omitempty"`
}

func slideView(sl *models.GameSlide, playing bool) *SlideView {
	v := &SlideView{ID: sl.ID, Title: sl.Title, ImageAssetID: sl.ImageAssetID}
	if v.Title == nil {
		v.Title = models.LocalizedText{}
	}
	if sl.VideoID != nil {
		v.Video = &QuestionVideo{ID: *sl.VideoID, StartSec: sl.VideoStartSec, EndSec: sl.VideoEndSec, Autoplay: sl.VideoAutoplay,
			Playing: playing}
	}
	return v
}
