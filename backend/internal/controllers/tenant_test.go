package controllers_test

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/controllers"
	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/MSheker20/Sorla/backend/pkg/mediaproc"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// tenantEnv tüm admin uçlarını (stüdyo + medya) aynı yönlendiricide kurar. A = testOwner (dünya
// içeriğinin sahibi), B = boş yeni hesap.
type tenantEnv struct {
	*rich
	r      *gin.Engine
	files  *mediaproc.Storage
	routes []controllers.RouteInfo
	ids    map[string]uuid.UUID // kaynak türü → A'nın kaydı
	tokA   string
	tokB   string
	userB  models.User
}

func newTenantEnv(t *testing.T) *tenantEnv {
	t.Helper()
	rw := buildRich(t, worldCfg{})
	st, err := mediaproc.NewStorage(t.TempDir())
	require.NoError(t, err)
	media := services.NewMedia(services.MediaOptions{Store: repository.New(testDB), Storage: st})
	var tick atomic.Int64 // her istek sınırlayıcı saatini 1 sn ilerletir: tarama hız sınırına takılmaz
	base := time.Now()
	lim := middleware.NewLimiter(func() time.Time { return base.Add(time.Duration(tick.Add(1)) * time.Second) })
	r := gin.New()
	r.Use(middleware.RequestID(), middleware.Recovery(), middleware.BodyLimit(middleware.DefaultBodyLimit))
	routes := controllers.Register(r.Group("/api/v1"), controllers.Deps{Game: rw.game, Access: rw.access, Auth: rw.auth,
		Studio: rw.studio, Media: media, Accounts: services.NewAccounts(repository.New(testDB), nil), Limiter: lim, PublicOrigin: "https://sorla.test"})

	q := models.Question{QuizID: rw.quiz.ID, Type: "multiple_choice", Text: models.LocalizedText{"tr": "A'nın sorusu"},
		TimeLimitSec: 20, Points: 10, Position: 0}
	rw.create(&q)
	rw.create(&models.Option{QuestionID: q.ID, Position: 0, IsCorrect: true, Text: models.LocalizedText{"tr": "A"}})
	rw.create(&models.Option{QuestionID: q.ID, Position: 1, Text: models.LocalizedText{"tr": "B"}})
	mediaID, _ := rw.newMedia("image", "a.png")
	slide := models.QuizSlide{QuizID: rw.quiz.ID, SlideContent: models.SlideContent{Title: models.LocalizedText{"tr": "A'nın slaytı"}}}
	rw.create(&slide)
	comp := models.Competition{OwnerID: rw.quiz.OwnerID, Title: rw.quiz.Title, ContentLocales: rw.quiz.ContentLocales, DefaultLocale: rw.quiz.DefaultLocale}
	rw.create(&comp)
	sess := rw.startGame(rw.hostLogin())

	e := &tenantEnv{rich: rw, r: r, files: st, routes: routes, ids: map[string]uuid.UUID{
		repository.OwnedCompetition:     comp.ID,
		repository.OwnedQuiz:            rw.quiz.ID,
		repository.OwnedCompetitionTeam: rw.qteams[0].ID,
		repository.OwnedQuestion:        q.ID,
		repository.OwnedGame:            rw.gm.ID,
		repository.OwnedSession:         uuid.MustParse(sess.sid),
		repository.OwnedTheme:           *rw.gm.ThemeID,
		repository.OwnedMedia:           mediaID,
		repository.OwnedSlide:           slide.ID,
	}}
	e.tokA = rw.adminToken()
	e.userB = makeAdmin(t, uniqueEmail("tenant-b"), adminPass)
	res, err := rw.auth.Login(t.Context(), e.userB.Email, adminPass)
	require.NoError(t, err)
	e.tokB = res.Token
	return e
}

func (e *tenantEnv) do(method, path, token string, body any) *httptest.ResponseRecorder {
	e.t.Helper()
	raw, err := json.Marshal(body)
	require.NoError(e.t, err)
	req := httptest.NewRequest(method, "/api/v1"+path, bytes.NewReader(raw))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	rec := httptest.NewRecorder()
	e.r.ServeHTTP(rec, req)
	return rec
}

// snapshotA A'nın içeriğinin tamamını (satır içerikleriyle) tek metin olarak döner.
func (e *tenantEnv) snapshotA() string {
	e.t.Helper()
	var out []string
	for _, q := range []string{
		`SELECT row_to_json(x)::text FROM competitions x WHERE owner_id = @o`,
		`SELECT row_to_json(x)::text FROM competition_stages x JOIN competitions c ON c.id = x.competition_id WHERE c.owner_id = @o`,
		`SELECT row_to_json(x)::text FROM quizzes x WHERE owner_id = @o`,
		`SELECT row_to_json(x)::text FROM questions x JOIN quizzes q ON q.id = x.quiz_id WHERE q.owner_id = @o`,
		`SELECT row_to_json(x)::text FROM quiz_slides x JOIN quizzes q ON q.id = x.quiz_id WHERE q.owner_id = @o`,
		`SELECT row_to_json(x)::text FROM competition_teams x JOIN competitions q ON q.id = x.competition_id WHERE q.owner_id = @o`,
		`SELECT row_to_json(x)::text FROM games x LEFT JOIN quizzes q ON q.id = x.quiz_id LEFT JOIN competitions c ON c.id=x.competition_id WHERE COALESCE(q.owner_id,c.owner_id) = @o`,
		`SELECT row_to_json(x)::text FROM game_sessions x JOIN games g ON g.id = x.game_id LEFT JOIN quizzes q ON q.id = g.quiz_id LEFT JOIN competitions c ON c.id=g.competition_id WHERE COALESCE(q.owner_id,c.owner_id) = @o`,
		`SELECT row_to_json(x)::text FROM host_sessions x JOIN games g ON g.id = x.game_id LEFT JOIN quizzes q ON q.id = g.quiz_id LEFT JOIN competitions c ON c.id=g.competition_id WHERE COALESCE(q.owner_id,c.owner_id) = @o`,
		`SELECT row_to_json(x)::text FROM themes x WHERE owner_id = @o`,
		`SELECT row_to_json(x)::text FROM media_assets x WHERE owner_id = @o`,
	} {
		var rows []string
		require.NoError(e.t, testDB.Raw(q+` ORDER BY 1`, map[string]any{"o": testOwner}).Scan(&rows).Error)
		out = append(out, rows...)
	}
	return strings.Join(out, "\n")
}

// kindOf admin yolundaki ilk :id'nin kaynak türü (api.go ownedPrefixes ile aynı eşleme).
func kindOf(path string) string {
	for prefix, kind := range map[string]string{"/competitions/:id": repository.OwnedCompetition, "/quizzes/:id": repository.OwnedQuiz, "/competition-teams/:id": repository.OwnedCompetitionTeam,
		"/questions/:id": repository.OwnedQuestion, "/games/:id": repository.OwnedGame, "/sessions/:id": repository.OwnedSession,
		"/themes/:id": repository.OwnedTheme, "/media/:id": repository.OwnedMedia, "/slides/:id": repository.OwnedSlide} {
		if path == prefix || strings.HasPrefix(path, prefix+"/") {
			return kind
		}
	}
	return ""
}

// TestTenantIsolationEveryAdminRoute: B, A'nın kayıtlarının kimlikleriyle :id'li HER admin ucunu çağırır;
// hepsi 404 not_found döner ve A'nın verisi değişmez (S42). Yeni bir :id'li admin ucu kendiliğinden
// taramaya girer; eşlemesi yoksa kayıt sırasında panikler.
func TestTenantIsolationEveryAdminRoute(t *testing.T) {
	e := newTenantEnv(t)
	before := e.snapshotA()
	n := 0
	for _, ri := range e.routes {
		path := strings.TrimPrefix(ri.Path, "/api/v1")
		if ri.Auth != controllers.AuthAdmin || !strings.Contains(path, ":") {
			continue
		}
		kind := kindOf(path)
		require.NotEmpty(t, kind, "eşlemesiz admin rotası: %s", path)
		url := strings.Replace(path, ":id", e.ids[kind].String(), 1)
		url = pathParam.ReplaceAllStringFunc(url, func(string) string { return uuid.NewString() })
		rec := e.do(ri.Method, url, e.tokB, obj{"confirm": "x", "confirm_title": "x", "title": obj{"tr": "B"}})
		label := ri.Method + " " + ri.Path
		assert.Equal(t, http.StatusNotFound, rec.Code, label+": "+rec.Body.String())
		assert.Contains(t, rec.Body.String(), `"not_found"`, label)
		n++
	}
	require.GreaterOrEqual(t, n, 30, "taranan :id'li admin rotası sayısı")
	require.Equal(t, before, e.snapshotA(), "B'nin istekleri A'nın verisini değiştirmemeli")

	// Kontrol: aynı uçlar A'ya açıktır (yanlışlıkla her şeyi 404 yapan denetim testi geçirmesin).
	for _, p := range []string{"/quizzes/" + e.rw().quiz.ID.String(), "/games/" + e.rw().gm.ID.String(),
		"/themes/" + e.ids[repository.OwnedTheme].String(), "/questions/" + e.ids[repository.OwnedQuestion].String(),
		"/games/" + e.rw().gm.ID.String() + "/results.xlsx", "/quizzes/" + e.rw().quiz.ID.String() + "/backup.zip"} {
		assert.Equal(t, http.StatusOK, e.do(http.MethodGet, p, e.tokA, nil).Code, p)
	}
}

func (e *tenantEnv) rw() *rich { return e.rich }

// TestTenantListsAndReferences: listeler yalnız kendi (+ sistem teması) kayıtlarını döner; B, A'nın
// tema ve medyasını kendi içeriğine bağlayamaz; sistem teması herkesçe seçilir, kimsece değiştirilmez.
func TestTenantListsAndReferences(t *testing.T) {
	e := newTenantEnv(t)
	sys := models.Theme{Name: "Sistem " + uuid.NewString()[:8], Colors: models.JSON(`{"bg":"#000000"}`), FontFamily: "system"}
	require.NoError(t, testDB.Create(&sys).Error)

	ids := func(path, tok string) []string {
		d := data(t, e.do(http.MethodGet, path, tok, nil), http.StatusOK)
		items, _ := d["items"].([]any)
		var out []string
		for _, it := range items {
			out = append(out, it.(map[string]any)["id"].(string))
		}
		return out
	}
	assert.Contains(t, ids("/quizzes", e.tokA), e.quiz.ID.String())
	assert.Empty(t, ids("/quizzes", e.tokB))
	games := func(tok string) string { return e.do(http.MethodGet, "/games", tok, nil).Body.String() }
	assert.Contains(t, games(e.tokA), e.rw().gm.ID.String())
	assert.NotContains(t, games(e.tokB), e.rw().gm.ID.String(), "A'nın oyunu B'nin anasayfasında")
	assert.Empty(t, ids("/media", e.tokB))
	assert.Contains(t, ids("/media", e.tokA), e.ids[repository.OwnedMedia].String())

	themes := e.do(http.MethodGet, "/themes", e.tokB, nil)
	require.Equal(t, http.StatusOK, themes.Code)
	raw := themes.Body.String()
	assert.NotContains(t, raw, e.ids[repository.OwnedTheme].String(), "A'nın teması B'nin listesinde")
	assert.Contains(t, raw, sys.ID.String(), "sistem teması herkese görünür")
	assert.Contains(t, raw, `"system":true`)

	// Sistem teması: okunur, değiştirilemez, silinemez.
	require.Equal(t, http.StatusOK, e.do(http.MethodGet, "/themes/"+sys.ID.String(), e.tokB, nil).Code)
	errCode(t, e.do(http.MethodPatch, "/themes/"+sys.ID.String(), e.tokB, obj{"name": "x"}), http.StatusConflict, "theme_read_only")
	errCode(t, e.do(http.MethodDelete, "/themes/"+sys.ID.String(), e.tokB, nil), http.StatusConflict, "theme_read_only")

	// Gövde referansları: A'nın teması/medyası B'de yok sayılır.
	errCode(t, e.do(http.MethodPost, "/quizzes", e.tokB, quizBody(obj{"theme_id": e.ids[repository.OwnedTheme]})),
		http.StatusBadRequest, "validation_failed")
	errCode(t, e.do(http.MethodPost, "/quizzes", e.tokB, quizBody(obj{"cover_asset_id": e.ids[repository.OwnedMedia]})),
		http.StatusBadRequest, "validation_failed")
	qb := data(t, e.do(http.MethodPost, "/quizzes", e.tokB, quizBody(obj{"theme_id": sys.ID})), http.StatusCreated)
	qbID := qb["id"].(string)
	errCode(t, e.do(http.MethodPatch, "/quizzes/"+qbID, e.tokB, obj{"cover_asset_id": e.ids[repository.OwnedMedia]}),
		http.StatusBadRequest, "validation_failed")
	cb := data(t, e.do("POST", "/competitions", e.tokB, quizBody(nil)), 201)
	errCode(t, e.do(http.MethodPost, "/competitions/"+cb["id"].(string)+"/teams", e.tokB, obj{"name": obj{"tr": "G"}, "logo_asset_id": e.ids[repository.OwnedMedia]}),
		http.StatusBadRequest, "validation_failed")
	errCode(t, e.do(http.MethodPost, "/themes", e.tokB, themeBody(obj{"assets": obj{"logo": e.ids[repository.OwnedMedia]}})),
		http.StatusBadRequest, "validation_failed")

	// B'nin quiz'i A'ya görünmez.
	errCode(t, e.do(http.MethodGet, "/quizzes/"+qbID, e.tokA, nil), http.StatusNotFound, "not_found")
	assert.NotContains(t, ids("/quizzes", e.tokA), qbID)
}

// TestTenantRevokeAllAndDisable: B'nin "tüm oturumları kapat"ı A'nın host oturumlarına dokunmaz;
// dondurulan hesap giremez ve eski JWT'si geçersizdir, A etkilenmez.
func TestTenantRevokeAllAndDisable(t *testing.T) {
	e := newTenantEnv(t)
	host := e.hostLogin()
	data(t, e.do(http.MethodPost, "/me/sessions/revoke-all", e.tokB, obj{"current_password": adminPass}), http.StatusOK)
	require.Equal(t, http.StatusOK, e.call(http.MethodGet, "/host/game/state", host, nil).Code, "A'nın host oturumu düşmemeli")

	res, err := e.auth.Login(t.Context(), e.userB.Email, adminPass)
	require.NoError(t, err)
	require.NoError(t, testDB.Model(&models.User{}).Where("id = ?", e.userB.ID).Update("disabled_at", time.Now()).Error)
	errCode(t, e.do(http.MethodGet, "/me", res.Token, nil), http.StatusUnauthorized, "unauthorized")
	errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": e.userB.Email, "password": adminPass}),
		http.StatusUnauthorized, "account_disabled")
	errCode(t, e.do(http.MethodPost, "/auth/login", "", obj{"email": e.userB.Email, "password": "yanlis-parola-123"}),
		http.StatusUnauthorized, "invalid_credentials")
	require.Equal(t, http.StatusOK, e.do(http.MethodGet, "/me", e.tokA, nil).Code)
}

// TestBackupRestoreEndpoints: A'nın yedeği B'nin hesabına yüklenir ve B'nin quiz'i olur.
func TestBackupRestoreEndpoints(t *testing.T) {
	e := newTenantEnv(t)
	rec := e.do(http.MethodGet, "/quizzes/"+e.rw().quiz.ID.String()+"/backup.zip", e.tokA, nil)
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "application/zip", rec.Header().Get("Content-Type"))
	assert.Regexp(t, `^attachment; filename="sorla-[0-9a-f]{8}-backup\.zip"$`, rec.Header().Get("Content-Disposition"))

	send := func(tok string, content []byte) *httptest.ResponseRecorder {
		var body bytes.Buffer
		mw := multipart.NewWriter(&body)
		fw, err := mw.CreateFormFile("file", "yedek.zip")
		require.NoError(t, err)
		_, err = fw.Write(content)
		require.NoError(t, err)
		require.NoError(t, mw.Close())
		req := httptest.NewRequest(http.MethodPost, "/api/v1/quizzes/restore", &body)
		req.Header.Set("Content-Type", mw.FormDataContentType())
		if tok != "" {
			req.Header.Set("Authorization", "Bearer "+tok)
		}
		out := httptest.NewRecorder()
		e.r.ServeHTTP(out, req)
		return out
	}
	assert.Equal(t, http.StatusUnauthorized, send("", rec.Body.Bytes()).Code)
	res := send(e.tokB, rec.Body.Bytes())
	require.Equal(t, http.StatusCreated, res.Code, res.Body.String())
	var out struct {
		Data struct {
			QuizID uuid.UUID `json:"quiz_id"`
		} `json:"data"`
	}
	require.NoError(t, json.Unmarshal(res.Body.Bytes(), &out))
	assert.Equal(t, http.StatusOK, e.do(http.MethodGet, "/quizzes/"+out.Data.QuizID.String(), e.tokB, nil).Code)
	assert.Equal(t, http.StatusNotFound, e.do(http.MethodGet, "/quizzes/"+out.Data.QuizID.String(), e.tokA, nil).Code)
	errCode(t, send(e.tokB, []byte("zip değil")), http.StatusUnprocessableEntity, "backup_invalid")
}

// TestRestoreOnePerAccount: hesabın bir geri yüklemesi sürerken ikincisi dosya okunmadan 429 alır.
func TestRestoreOnePerAccount(t *testing.T) {
	e := newTenantEnv(t)
	send := func(tok string, body io.Reader) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/quizzes/restore", body)
		req.Header.Set("Content-Type", "multipart/form-data; boundary=x")
		req.Header.Set("Authorization", "Bearer "+tok)
		out := httptest.NewRecorder()
		e.r.ServeHTTP(out, req)
		return out
	}
	pr, pw := io.Pipe()
	done := make(chan struct{})
	go func() {
		defer close(done)
		send(e.tokA, pr)
	}()
	_, err := pw.Write([]byte("--x\r\n")) // dönünce ilk istek gövdeyi okuyordur
	require.NoError(t, err)
	// Keşfet kopyası aynı kilidi paylaşır.
	errCode(t, e.do(http.MethodPost, "/explore/quizzes/"+uuid.NewString()+"/copy", e.tokA, obj{"request_id": uuid.NewString()}), http.StatusTooManyRequests, "rate_limited")
	errCode(t, send(e.tokA, strings.NewReader("")), http.StatusTooManyRequests, "rate_limited")
	assert.NotEqual(t, http.StatusTooManyRequests, send(e.tokB, strings.NewReader("")).Code, "başka hesap beklemez")
	require.NoError(t, pw.Close())
	<-done
	assert.NotEqual(t, http.StatusTooManyRequests, send(e.tokA, strings.NewReader("")).Code)
}
