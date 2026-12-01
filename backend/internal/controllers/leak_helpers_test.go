package controllers_test

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/controllers"
	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

// Bu dosya sızıntı (leak_*), süre ve yarış (time_*) testlerinin ortak yardımcılarıdır.
// integration_test.go'daki world/gameCtx yardımcıları yeniden kullanılır; burada yalnızca
// zengin içerikli (medya, tema, pasaj, çok dilli açıklama) dünya kurulumu, saat enjeksiyonu
// ve sınırsız hız sınırlayıcı eklenir.

const testGraceMS = 250

// unlimitedLimiter her çağrıda saati bir saat ileri alır; kovalar hep dolu kalır, böylece
// eşzamanlı/çok istekli testler 429'a takılmaz (hız sınırı kendi testlerinde sınanır).
func unlimitedLimiter() *middleware.Limiter {
	var n atomic.Int64
	base := time.Now()
	return middleware.NewLimiter(func() time.Time { return base.Add(time.Duration(n.Add(1)) * time.Hour) })
}

// noTimerClock saati FakeClock'tan okur ama zamanlayıcı kurmaz: süre dolsa bile otomatik
// kapanış tetiklenmez; yalnızca tembel kontrol (PC §4.5) pencereyi kapatabilir.
type noTimerClock struct{ *services.FakeClock }

type deadTimer struct{}

func (deadTimer) Stop() bool { return true }

func (noTimerClock) AfterFunc(time.Duration, func()) services.Timer { return deadTimer{} }

// startTime DB'nin mikro saniye hassasiyetiyle yuvarlama farkı olmasın diye ms'ye kırpılır.
func startTime() time.Time { return time.Now().UTC().Truncate(time.Millisecond) }

func randHex(n int) string {
	b := make([]byte, (n+1)/2)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)[:n]
}

// worldCfg zengin dünya ayarları.
type worldCfg struct {
	clock      services.Clock // nil: gerçek saat
	mode       string         // yarışma cevap modu; boşsa players
	timeLimit  int16          // saniye; 0 ise 20
	requestLog bool           // middleware.RequestLog zincire eklenir (L7)
}

// rich zengin dünya: world + sızıntı taramasında kullanılan gizli değerler.
type rich struct {
	*world
	secret   map[uuid.UUID][]string // soru → doğru şık metinleri ve açıklamalar (tüm diller)
	urls     map[uuid.UUID][]string // soru → soru/şık medya URL'leri
	audio    map[uuid.UUID][]string // soru → ses URL'leri (soru + şık)
	optIDs   map[uuid.UUID][]string // soru → tüm şık kimlikleri
	texts    map[uuid.UUID][]string // soru → soru ve şık metinleri (tüm diller)
	themeSnd string                 // temanın ses varlığı URL'si (yalnızca display)
	origName string                 // doğru şık sesinin özgün dosya adı: hiçbir yanıtta geçmemeli
}

func mediaURLOf(key string) string { return "/uploads/" + key[:2] + "/" + key }

// newMedia rastgele storage_key'li medya kaydı yazar ve URL'sini döner.
func (w *world) newMedia(kind, original string) (uuid.UUID, string) {
	w.t.Helper()
	mime := "image/png"
	switch kind {
	case "audio":
		mime = "audio/mpeg"
	case "font":
		mime = "font/woff2"
	}
	m := models.MediaAsset{Kind: kind, Mime: mime, StorageKey: randHex(32), SizeBytes: 1, SHA256: randHex(64), OriginalName: original}
	w.create(&m)
	return m.ID, mediaURLOf(m.StorageKey)
}

// buildRich 3 gruplu, 3 soruluk, tek etaplı, tüm opsiyonel alanları dolu (pasaj, görsel, ses,
// tema, logo, iki dilde açıklama) bir dünya kurar. Doğru şık konum 1'dedir (B); w.opts[q][0]
// yine doğru şıktır.
func buildRich(t *testing.T, cfg worldCfg) *rich {
	t.Helper()
	if cfg.mode == "" {
		cfg.mode = models.ModePlayers
	}
	if cfg.timeLimit == 0 {
		cfg.timeLimit = 20
	}
	store := repository.New(testDB)
	game := services.NewGame(services.GameOptions{Store: store, Clock: cfg.clock, AnswerGrace: testGraceMS * time.Millisecond})
	t.Cleanup(game.Close)
	access := services.NewAccess(store, cfg.clock)
	r := gin.New()
	r.Use(middleware.RequestID())
	if cfg.requestLog {
		r.Use(middleware.RequestLog())
	}
	r.Use(middleware.Recovery(), middleware.BodyLimit(middleware.DefaultBodyLimit))
	auth := newAuthSvc(t, cfg.clock)
	studio := services.NewStudio(services.StudioOptions{Store: store, Access: access})
	routes := controllers.Register(r.Group("/api/v1"), controllers.Deps{Game: game, Access: access, Auth: auth, Studio: studio, Limiter: unlimitedLimiter()})
	w := &world{t: t, r: r, routes: routes, game: game, access: access, auth: auth, opts: map[uuid.UUID][]models.Option{}, expl: map[uuid.UUID]string{}}
	rw := &rich{world: w, secret: map[uuid.UUID][]string{}, urls: map[uuid.UUID][]string{}, audio: map[uuid.UUID][]string{},
		optIDs: map[uuid.UUID][]string{}, texts: map[uuid.UUID][]string{}, origName: "DOGRU-SIK-" + randHex(6) + ".mp3"}

	theme := models.Theme{Name: "tema-" + randHex(8), Colors: models.JSON(`{"bg":"#101010"}`), FontFamily: "system"}
	w.create(&theme)
	logoID, _ := w.newMedia("image", "logo.png")
	sndID, sndURL := w.newMedia("audio", "soru.mp3")
	rw.themeSnd = sndURL
	w.create(&models.ThemeAsset{ThemeID: theme.ID, Kind: "logo", MediaAssetID: logoID})
	w.create(&models.ThemeAsset{ThemeID: theme.ID, Kind: "sound_question", MediaAssetID: sndID})

	w.comp = models.Competition{Title: models.LocalizedText{"tr": "Yarışma", "en": "Contest"}, Status: models.CompetitionReady,
		ContentLocales: models.StringArray{"tr", "en"}, DefaultLocale: "tr", AnswerMode: cfg.mode, PlayersEnabled: true, ThemeID: &theme.ID}
	w.create(&w.comp)
	require.NoError(t, access.SetHostPIN(t.Context(), w.comp.ID, testPIN))
	w.stage = models.Stage{CompetitionID: w.comp.ID, Position: 0, Title: models.LocalizedText{"tr": "Etap 1"}}
	w.create(&w.stage)

	for j := 0; j < 3; j++ {
		tag := randHex(8)
		explTR, explEN := "ACIKLAMA-TR-"+tag, "EXPLANATION-EN-"+tag
		imgID, imgURL := w.newMedia("image", "gorsel.png")
		qaID, qaURL := w.newMedia("audio", "soru-sesi.mp3")
		q := models.Question{StageID: w.stage.ID, Position: int16(j), TimeLimitSec: cfg.timeLimit, Points: 10,
			Text:        models.LocalizedText{"tr": fmt.Sprintf("SORU-%d-TR-%s", j+1, tag), "en": fmt.Sprintf("QUESTION-%d-EN-%s", j+1, tag)},
			Passage:     models.LocalizedText{"tr": "PASAJ-TR-" + tag, "en": "PASSAGE-EN-" + tag},
			Explanation: models.LocalizedText{"tr": explTR, "en": explEN}, ImageAssetID: &imgID, AudioAssetID: &qaID}
		w.create(&q)
		w.qs = append(w.qs, q)
		w.expl[q.ID] = explTR
		rw.secret[q.ID] = append(rw.secret[q.ID], explTR, explEN)
		rw.urls[q.ID] = append(rw.urls[q.ID], imgURL, qaURL)
		rw.audio[q.ID] = append(rw.audio[q.ID], qaURL)
		rw.texts[q.ID] = append(rw.texts[q.ID], q.Text["tr"], q.Text["en"], "PASAJ-TR-"+tag, "PASSAGE-EN-"+tag)
		var correct models.Option
		var others []models.Option
		for k := 0; k < 3; k++ {
			orig := "sik.mp3"
			if k == 1 {
				orig = rw.origName
			}
			oaID, oaURL := w.newMedia("audio", orig)
			o := models.Option{QuestionID: q.ID, Position: int16(k), IsCorrect: k == 1, AudioAssetID: &oaID,
				Text: models.LocalizedText{"tr": fmt.Sprintf("SIK-%d-%d-TR-%s", j+1, k, tag), "en": fmt.Sprintf("OPT-%d-%d-EN-%s", j+1, k, tag)}}
			w.create(&o)
			rw.urls[q.ID] = append(rw.urls[q.ID], oaURL)
			rw.audio[q.ID] = append(rw.audio[q.ID], oaURL)
			rw.optIDs[q.ID] = append(rw.optIDs[q.ID], o.ID.String())
			rw.texts[q.ID] = append(rw.texts[q.ID], o.Text["tr"], o.Text["en"])
			if o.IsCorrect {
				correct = o
				rw.secret[q.ID] = append(rw.secret[q.ID], o.Text["tr"], o.Text["en"])
			} else {
				others = append(others, o)
			}
		}
		w.opts[q.ID] = append([]models.Option{correct}, others...)
	}
	shapes := []string{"circle", "square", "triangle"}
	for i := 0; i < 3; i++ {
		code, err := services.GenerateJoinCode()
		require.NoError(t, err)
		lg, _ := w.newMedia("image", "takim.png")
		tm := models.Team{CompetitionID: w.comp.ID, Name: models.LocalizedText{"tr": fmt.Sprintf("Grup %d", i+1), "en": fmt.Sprintf("Team %d", i+1)},
			Color: fmt.Sprintf("team-%d", i+1), Shape: shapes[i], JoinCode: code, LogoAssetID: &lg}
		w.create(&tm)
		w.teams = append(w.teams, tm)
		w.create(&models.StageTeam{StageID: w.stage.ID, TeamID: tm.ID, Position: int16(i)})
	}
	return rw
}

// correctID / wrongID dünyadaki doğru ve yanlış şık kimlikleri.
func (w *world) correctID(q int) string { return w.opts[w.qs[q].ID][0].ID.String() }
func (w *world) wrongID(q int) string   { return w.opts[w.qs[q].ID][1].ID.String() }

// callH başlıklarla istek çalıştırır.
func (w *world) callH(method, path, token string, body any, headers map[string]string) *httptest.ResponseRecorder {
	w.t.Helper()
	var raw []byte
	switch b := body.(type) {
	case nil:
	case string:
		raw = []byte(b)
	default:
		var err error
		raw, err = json.Marshal(b)
		require.NoError(w.t, err)
	}
	req := httptest.NewRequest(method, "/api/v1"+path, bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	w.r.ServeHTTP(rec, req)
	return rec
}

// hostAnswer host'un grup adına cevap girmesi.
func (g *gameCtx) hostAnswer(team int, sq, option string) *httptest.ResponseRecorder {
	return g.w.call(http.MethodPost, "/host/game/"+g.sid+"/answers", g.host,
		obj{"sq_id": sq, "team_id": g.w.teams[team].ID, "option_id": option, "request_id": uuid.NewString()})
}

// keyPaths JSON nesnesinin anahtar yollarını üretir: nesne anahtarı "a.b", dizi elemanı "a[]",
// UUID biçimli harita anahtarı "{id}" olarak normalleştirilir.
func keyPaths(v any, prefix string, out map[string]bool) {
	switch x := v.(type) {
	case map[string]any:
		for k, c := range x {
			kk := k
			if _, err := uuid.Parse(k); err == nil {
				kk = "{id}"
			}
			p := kk
			if prefix != "" {
				p = prefix + "." + kk
			}
			out[p] = true
			keyPaths(c, p, out)
		}
	case []any:
		for _, c := range x {
			keyPaths(c, prefix+"[]", out)
		}
	}
}

// dataPaths başarı zarfının data nesnesinin anahtar yollarını sıralı döner.
func dataPaths(t *testing.T, rec *httptest.ResponseRecorder) []string {
	t.Helper()
	var env struct {
		Success bool `json:"success"`
		Data    any  `json:"data"`
	}
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &env), rec.Body.String())
	require.True(t, env.Success, rec.Body.String())
	set := map[string]bool{}
	keyPaths(env.Data, "", set)
	out := make([]string, 0, len(set))
	for k := range set {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// syncBuffer eşzamanlı log yazımı için kilitli tampon.
type syncBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (s *syncBuffer) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.Write(p)
}

func (s *syncBuffer) String() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.String()
}

// containsAny body içinde geçen yasak dizgeleri döner.
func containsAny(body string, banned []string) []string {
	var hit []string
	for _, b := range banned {
		if b != "" && strings.Contains(body, b) {
			hit = append(hit, b)
		}
	}
	return hit
}
