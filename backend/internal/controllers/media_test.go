package controllers_test

import (
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io/fs"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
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

var mediaURLRe = regexp.MustCompile(`^/uploads/([0-9a-f]{2})/([0-9a-f]{32})\.(jpg|png|mp3|ogg|wav|m4a|woff2)$`)

// mediaEnv medya uçlarını taşıyan yönlendiricidir; dünya (host/player/display) belirteçleri ortaktır.
type mediaEnv struct {
	*world
	mr    *gin.Engine
	media *services.Media
	root  string
	tok   string
}

func newMediaEnv(t *testing.T) *mediaEnv {
	t.Helper()
	w := newWorld(t)
	st, err := mediaproc.NewStorage(t.TempDir())
	require.NoError(t, err)
	store := repository.New(testDB)
	media := services.NewMedia(services.MediaOptions{Store: store, Storage: st})
	r := gin.New()
	r.Use(middleware.RequestID(), middleware.Recovery(), middleware.BodyLimit(middleware.DefaultBodyLimit))
	r.NoRoute(func(c *gin.Context) { controllers.RespondError(c, http.StatusNotFound, "not_found") })
	controllers.Register(r.Group("/api/v1"), controllers.Deps{Game: w.game, Access: w.access, Auth: w.auth,
		Media: media, Limiter: middleware.NewLimiter(func() time.Time { return time.Now().Add(time.Duration(w.skew.Load())) })})
	// Senaryolar çok sayıda yükleme yapar: her yükleme sanal saati ilerletir (oran sınırı testi kapatır).
	w.fastLimit = true
	u := makeAdmin(t, uniqueEmail("media"), adminPass)
	res, err := w.auth.Login(t.Context(), u.Email, adminPass)
	require.NoError(t, err)
	w.r = r // dünya çağrıları da (host/play/display) aynı yönlendiriciden geçer
	return &mediaEnv{world: w, mr: r, media: media, root: st.Root(), tok: res.Token}
}

type part struct {
	field, filename, contentType string
	data                         []byte
}

func multipartBody(t *testing.T, parts ...part) (*bytes.Buffer, string) {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	for _, p := range parts {
		h := textproto.MIMEHeader{}
		if p.filename != "" || p.field == "file" {
			h.Set("Content-Disposition", fmt.Sprintf(`form-data; name="%s"; filename="%s"`, p.field, p.filename))
		} else {
			h.Set("Content-Disposition", fmt.Sprintf(`form-data; name="%s"`, p.field))
		}
		if p.contentType != "" {
			h.Set("Content-Type", p.contentType)
		}
		pw, err := mw.CreatePart(h)
		require.NoError(t, err)
		_, err = pw.Write(p.data)
		require.NoError(t, err)
	}
	require.NoError(t, mw.Close())
	return &buf, mw.FormDataContentType()
}

func (e *mediaEnv) upload(token string, parts ...part) *httptest.ResponseRecorder {
	e.t.Helper()
	if e.fastLimit {
		e.skew.Add(int64(3 * time.Second))
	}
	body, ct := multipartBody(e.t, parts...)
	req := httptest.NewRequest(http.MethodPost, "/api/v1/media", body)
	req.Header.Set("Content-Type", ct)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	rec := httptest.NewRecorder()
	e.mr.ServeHTTP(rec, req)
	return rec
}

func (e *mediaEnv) file(name string, data []byte) *httptest.ResponseRecorder {
	e.t.Helper()
	return e.upload(e.tok, part{field: "file", filename: name, contentType: "image/png", data: data})
}

func (e *mediaEnv) req(method, path, token string, body any) *httptest.ResponseRecorder {
	e.t.Helper()
	return e.call(method, path, token, body)
}

// diskFiles kök altındaki tüm normal dosyaları döner (geçici dosyalar dahil).
func (e *mediaEnv) diskFiles() []string {
	e.t.Helper()
	var out []string
	require.NoError(e.t, filepath.WalkDir(e.root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.IsDir() {
			out = append(out, p)
		}
		return nil
	}))
	return out
}

func mediaCount(t *testing.T) int64 {
	t.Helper()
	var n int64
	require.NoError(t, testDB.Model(&models.MediaAsset{}).Count(&n).Error)
	return n
}

func encPNG(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for i := range img.Pix {
		img.Pix[i] = byte(i)
	}
	var b bytes.Buffer
	require.NoError(t, png.Encode(&b, img))
	return b.Bytes()
}

func encJPEG(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.RGBA{uint8(x), uint8(y), 7, 255})
		}
	}
	var b bytes.Buffer
	require.NoError(t, jpeg.Encode(&b, img, nil))
	return b.Bytes()
}

// bombPNG yalnızca başlığı olan devasa boyutlu PNG'dir (çözülmeden reddedilmeli).
func bombPNG(w, h uint32) []byte {
	chunk := func(typ string, data []byte) []byte {
		var b bytes.Buffer
		_ = binary.Write(&b, binary.BigEndian, uint32(len(data)))
		b.WriteString(typ)
		b.Write(data)
		_ = binary.Write(&b, binary.BigEndian, crc32.ChecksumIEEE(append([]byte(typ), data...)))
		return b.Bytes()
	}
	ihdr := make([]byte, 13)
	binary.BigEndian.PutUint32(ihdr, w)
	binary.BigEndian.PutUint32(ihdr[4:], h)
	ihdr[8], ihdr[9] = 8, 6
	return append([]byte("\x89PNG\r\n\x1a\n"), chunk("IHDR", ihdr)...)
}

func mp3(n int) []byte {
	b := make([]byte, n)
	copy(b, []byte{0xFF, 0xFB, 0x90, 0x64})
	return b
}

func TestMediaUploadAccepts(t *testing.T) {
	e := newMediaEnv(t)
	cases := []struct {
		name, filename string
		data           []byte
		kind, mime     string
		ext            string
		w, h           float64
	}{
		{"png", "logo.png", encPNG(t, 40, 30), "image", "image/png", "png", 40, 30},
		{"jpeg", "photo.jpeg", encJPEG(t, 64, 64), "image", "image/jpeg", "jpg", 64, 64},
		{"mp3 named png", "sound.png", mp3(2048), "audio", "audio/mpeg", "mp3", 0, 0},
		{"woff2", "font.woff2", append([]byte("wOF2\x00\x01\x00\x00"), make([]byte, 64)...), "font", "font/woff2", "woff2", 0, 0},
		{"double extension real png", "shell.php.png", encPNG(t, 20, 20), "image", "image/png", "png", 20, 20},
		{"traversal name", "../../../../etc/cron.d/evil.png", encPNG(t, 20, 20), "image", "image/png", "png", 20, 20},
		{"encoded traversal name", "..%2f..%2fevil.png", encPNG(t, 20, 20), "image", "image/png", "png", 20, 20},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			d := data(t, e.file(tc.filename, tc.data), http.StatusCreated)
			assert.Equal(t, tc.kind, d["kind"])
			assert.Equal(t, tc.mime, d["mime"])
			url, _ := d["url"].(string)
			m := mediaURLRe.FindStringSubmatch(url)
			require.NotNil(t, m, "url %q", url)
			assert.Equal(t, m[1], m[2][:2], "prefix must be first 2 hex of name")
			assert.Equal(t, tc.ext, m[3])
			if tc.w > 0 {
				assert.Equal(t, tc.w, d["width"])
				assert.Equal(t, tc.h, d["height"])
			} else {
				assert.NotContains(t, d, "width")
			}
			// Dosya kökün içinde, yalnızca rastgele adla ve 0640 izniyle durur.
			p := filepath.Join(e.root, m[1], m[2]+"."+m[3])
			fi, err := os.Stat(p)
			require.NoError(t, err)
			assert.EqualValues(t, d["size_bytes"], fi.Size())
			if runtime.GOOS != "windows" {
				assert.Equal(t, mediaproc.FileMode, fi.Mode().Perm())
			}
			on, _ := d["original_name"].(string)
			assert.NotContains(t, on, "/")
			assert.NotContains(t, on, `\`)
		})
	}
	// Kullanıcı adı diske hiç girmez: kök dışına ya da adı içeren dosya yok.
	for _, f := range e.diskFiles() {
		rel, err := filepath.Rel(e.root, f)
		require.NoError(t, err)
		assert.Regexp(t, `^[0-9a-f]{2}/[0-9a-f]{32}\.(jpg|png|mp3|woff2)$`, filepath.ToSlash(rel))
	}
	_, err := os.Stat(filepath.Join(filepath.Dir(e.root), "evil.png"))
	assert.True(t, os.IsNotExist(err))
}

func TestMediaUploadRejects(t *testing.T) {
	e := newMediaEnv(t)
	before := mediaCount(t)
	bigImage := append(encJPEG(t, 20, 20), make([]byte, mediaproc.MaxImageBytes)...)
	cases := []struct {
		name   string
		parts  []part
		status int
		code   string
	}{
		{"svg", []part{{field: "file", filename: "logo.svg", data: []byte(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`)}}, 415, "unsupported_media_type"},
		{"svg named png", []part{{field: "file", filename: "logo.png", contentType: "image/png", data: []byte(`<?xml version="1.0"?><svg/>`)}}, 415, "unsupported_media_type"},
		{"html named png", []part{{field: "file", filename: "x.png", data: []byte("<html><script>alert(1)</script></html>")}}, 415, "unsupported_media_type"},
		{"php double extension", []part{{field: "file", filename: "shell.php.png", data: []byte("<?php system($_GET['c']); ?>")}}, 415, "unsupported_media_type"},
		{"gif", []part{{field: "file", filename: "a.gif", data: []byte("GIF89a\x01\x00\x01\x00\x00\x00\x00;")}}, 415, "unsupported_media_type"},
		{"gif html polyglot", []part{{field: "file", filename: "a.jpg", data: []byte("GIF89a/*<html><script>alert(1)</script>")}}, 415, "unsupported_media_type"},
		{"jpeg head html polyglot", []part{{field: "file", filename: "a.jpg", data: append([]byte{0xFF, 0xD8, 0xFF, 0xE0}, []byte("<html><script>alert(1)</script>")...)}}, 400, "corrupt_file"},
		{"mp3 html polyglot", []part{{field: "file", filename: "a.mp3", data: append(mp3(128), []byte("<html><script>alert(1)</script>")...)}}, 415, "unsupported_media_type"},
		{"null bytes content", []part{{field: "file", filename: "a.png", data: make([]byte, 512)}}, 415, "unsupported_media_type"},
		{"decompression bomb", []part{{field: "file", filename: "bomb.png", data: bombPNG(60000, 60000)}}, 400, "image_too_large_dimensions"},
		{"image over 5 MiB", []part{{field: "file", filename: "big.jpg", data: bigImage}}, 413, "file_too_large"},
		{"file over 10 MiB", []part{{field: "file", filename: "big.mp3", data: mp3(mediaproc.MaxUploadBytes + 1)}}, 413, "file_too_large"},
		{"empty file", []part{{field: "file", filename: "empty.png", data: nil}}, 400, "file_missing"},
		{"no file part", []part{{field: "label", data: []byte("x")}}, 400, "file_missing"},
		{"two files", []part{{field: "file", filename: "a.png", data: encPNG(t, 20, 20)}, {field: "file", filename: "b.png", data: encPNG(t, 20, 20)}}, 400, "validation_failed"},
		{"kind mismatch", []part{{field: "kind", data: []byte("audio")}, {field: "file", filename: "a.png", data: encPNG(t, 20, 20)}}, 415, "unsupported_media_type"},
		{"bad kind", []part{{field: "kind", data: []byte("video")}, {field: "file", filename: "a.png", data: encPNG(t, 20, 20)}}, 400, "validation_failed"},
		{"label too long", []part{{field: "label", data: []byte(strings.Repeat("a", 81))}, {field: "file", filename: "a.png", data: encPNG(t, 20, 20)}}, 400, "validation_failed"},
		{"label control char", []part{{field: "label", data: []byte("a\x00b")}, {field: "file", filename: "a.png", data: encPNG(t, 20, 20)}}, 400, "validation_failed"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			errCode(t, e.upload(e.tok, tc.parts...), tc.status, tc.code)
		})
	}
	t.Run("not multipart", func(t *testing.T) {
		errCode(t, e.req(http.MethodPost, "/media", e.tok, obj{"file": "x"}), 400, "file_missing")
	})
	t.Run("body over route limit", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/media", bytes.NewReader(nil))
		req.ContentLength = middleware.MediaBodyLimit + 1
		req.Header.Set("Content-Type", "multipart/form-data; boundary=x")
		req.Header.Set("Authorization", "Bearer "+e.tok)
		rec := httptest.NewRecorder()
		e.mr.ServeHTTP(rec, req)
		errCode(t, rec, http.StatusRequestEntityTooLarge, "body_too_large")
	})
	// Hiçbir ret kayıt ya da dosya bırakmaz.
	assert.Equal(t, before, mediaCount(t))
	assert.Empty(t, e.diskFiles())
}

func TestMediaUploadNullByteFilename(t *testing.T) {
	e := newMediaEnv(t)
	rec := e.file("evil.php\x00.png", encPNG(t, 20, 20))
	// Ya multipart ayrıştırıcısı başlığı reddeder (400) ya da ad temizlenir; NUL asla saklanmaz/diske gitmez.
	switch rec.Code {
	case http.StatusCreated:
		d := data(t, rec, http.StatusCreated)
		assert.NotContains(t, d["original_name"], "\x00")
		assert.Regexp(t, mediaURLRe, d["url"])
	case http.StatusBadRequest:
	default:
		t.Fatalf("unexpected status %d: %s", rec.Code, rec.Body.String())
	}
	for _, f := range e.diskFiles() {
		assert.NotContains(t, f, "\x00")
		assert.NotContains(t, f, "php")
	}
}

func TestMediaRoleMatrix(t *testing.T) {
	e := newMediaEnv(t)
	host := e.hostLogin()
	player := e.join(0)
	display := e.displayKey(host)
	id := uuid.NewString()
	routes := []struct{ method, path string }{
		{http.MethodPost, "/media"}, {http.MethodGet, "/media"},
		{http.MethodPatch, "/media/" + id}, {http.MethodDelete, "/media/" + id},
	}
	for _, rt := range routes {
		t.Run(rt.method+" "+rt.path, func(t *testing.T) {
			rec := e.req(rt.method, rt.path, "", nil)
			assert.Equal(t, http.StatusUnauthorized, rec.Code)
			for name, tok := range map[string]string{"host": host, "player": player, "display": display} {
				rec := e.req(rt.method, rt.path, tok, nil)
				assert.Equal(t, http.StatusForbidden, rec.Code, "%s token", name)
			}
		})
	}
	// Yükleme denemesi rol reddinde dosya bırakmaz.
	rec := e.upload(host, part{field: "file", filename: "a.png", data: encPNG(t, 20, 20)})
	assert.Equal(t, http.StatusForbidden, rec.Code)
	assert.Empty(t, e.diskFiles())
}

func TestMediaUploadConcurrent(t *testing.T) {
	e := newMediaEnv(t)
	const n = 8
	var wg sync.WaitGroup
	urls := make(chan string, n)
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			body, ct := multipartBody(t, part{field: "file", filename: "a.png", data: encPNG(t, 20+i, 20)})
			req := httptest.NewRequest(http.MethodPost, "/api/v1/media", body)
			req.Header.Set("Content-Type", ct)
			req.Header.Set("Authorization", "Bearer "+e.tok)
			rec := httptest.NewRecorder()
			e.mr.ServeHTTP(rec, req)
			if rec.Code != http.StatusCreated {
				t.Errorf("status %d: %s", rec.Code, rec.Body.String())
				return
			}
			d := decode(t, rec)["data"].(obj)
			urls <- d["url"].(string)
		}(i)
	}
	wg.Wait()
	close(urls)
	seen := map[string]bool{}
	for u := range urls {
		assert.False(t, seen[u], "duplicate url %s", u)
		seen[u] = true
	}
	assert.Len(t, seen, n)
	assert.Len(t, e.diskFiles(), n)
}

func TestMediaUploadRateLimit(t *testing.T) {
	e := newMediaEnv(t)
	e.fastLimit = false
	got429 := false
	for i := 0; i < 12; i++ {
		rec := e.upload(e.tok, part{field: "label", data: []byte("x")})
		if rec.Code == http.StatusTooManyRequests {
			got429 = true
			assert.NotEmpty(t, rec.Header().Get("Retry-After"))
			break
		}
		assert.Equal(t, http.StatusBadRequest, rec.Code)
	}
	assert.True(t, got429, "POST /media must be rate limited per admin")
}

func TestMediaWriteFailureLeavesNothing(t *testing.T) {
	if runtime.GOOS == "windows" || os.Geteuid() == 0 {
		t.Skip("permission-based failure needs a non-root unix user")
	}
	e := newMediaEnv(t)
	before := mediaCount(t)
	require.NoError(t, os.Chmod(e.root, 0o500))
	t.Cleanup(func() { _ = os.Chmod(e.root, 0o750) })
	rec := e.file("a.png", encPNG(t, 20, 20))
	errCode(t, rec, http.StatusInternalServerError, "internal_error")
	assert.NotContains(t, rec.Body.String(), e.root, "path must not leak")
	assert.Equal(t, before, mediaCount(t))
	require.NoError(t, os.Chmod(e.root, 0o750))
	assert.Empty(t, e.diskFiles())
}

func TestMediaLibraryListLabelDelete(t *testing.T) {
	e := newMediaEnv(t)
	resetMedia(t)
	img := data(t, e.upload(e.tok, part{field: "label", data: []byte("  Okul logosu ")}, part{field: "file", filename: "logo.png", data: encPNG(t, 32, 32)}), 201)
	assert.Equal(t, "Okul logosu", img["label"])
	snd := data(t, e.file("ding.mp3", mp3(1024)), 201)
	img2 := data(t, e.file("bg.jpg", encJPEG(t, 32, 32)), 201)

	// Liste: tür süzgeci ve imleçli sayfalama.
	all := data(t, e.req(http.MethodGet, "/media", e.tok, nil), 200)
	assert.Len(t, all["items"], 3)
	images := data(t, e.req(http.MethodGet, "/media?kind=image", e.tok, nil), 200)
	assert.Len(t, images["items"], 2)
	errCode(t, e.req(http.MethodGet, "/media?kind=video", e.tok, nil), 400, "validation_failed")
	errCode(t, e.req(http.MethodGet, "/media?limit=201", e.tok, nil), 400, "validation_failed")
	errCode(t, e.req(http.MethodGet, "/media?cursor=***", e.tok, nil), 400, "validation_failed")
	p1 := data(t, e.req(http.MethodGet, "/media?limit=2", e.tok, nil), 200)
	require.Len(t, p1["items"], 2)
	next, _ := p1["next_cursor"].(string)
	require.NotEmpty(t, next)
	p2 := data(t, e.req(http.MethodGet, "/media?limit=2&cursor="+next, e.tok, nil), 200)
	require.Len(t, p2["items"], 1)
	assert.Nil(t, p2["next_cursor"])
	seen := map[any]bool{}
	for _, it := range append(p1["items"].([]any), p2["items"].([]any)...) {
		seen[it.(obj)["id"]] = true
	}
	assert.Len(t, seen, 3)

	// Etiket: değiştir, temizle, bulunamayan.
	d := data(t, e.req(http.MethodPatch, "/media/"+snd["id"].(string), e.tok, obj{"label": "Zil"}), 200)
	assert.Equal(t, "Zil", d["label"])
	d = data(t, e.req(http.MethodPatch, "/media/"+snd["id"].(string), e.tok, obj{"label": nil}), 200)
	assert.Nil(t, d["label"])
	errCode(t, e.req(http.MethodPatch, "/media/"+uuid.NewString(), e.tok, obj{"label": "x"}), 404, "not_found")
	errCode(t, e.req(http.MethodPatch, "/media/"+snd["id"].(string), e.tok, obj{"label": strings.Repeat("ş", 81)}), 400, "validation_failed")
	errCode(t, e.req(http.MethodPatch, "/media/"+snd["id"].(string), e.tok, obj{"label": "x", "extra": 1}), 400, "validation_failed")

	// Kullanımda: soru görseli + grup logosu + şık sesi → 409 media_in_use + usage_count.
	imgID := uuid.MustParse(img["id"].(string))
	sndID := uuid.MustParse(snd["id"].(string))
	require.NoError(t, testDB.Model(&models.GameQuestion{}).Where("id = ?", e.qs[0].ID).Update("image_asset_id", imgID).Error)
	require.NoError(t, testDB.Model(&models.Competition{}).Where("id = ?", e.gm.CompetitionID).Update("cover_asset_id", imgID).Error)
	require.NoError(t, testDB.Model(&models.CompetitionTeam{}).Where("id = ?", e.qteams[0].ID).Update("logo_asset_id", imgID).Error)
	require.NoError(t, testDB.Model(&models.GameOption{}).Where("id = ?", e.opts[e.qs[0].ID][1].ID).Update("audio_asset_id", sndID).Error)
	theme := models.Theme{OwnerID: &testOwner, Name: "Tema " + uuid.NewString()[:8], Colors: models.JSON(`{}`)}
	require.NoError(t, testDB.Create(&theme).Error)
	require.NoError(t, testDB.Create(&models.ThemeAsset{ThemeID: theme.ID, Kind: "logo", MediaAssetID: imgID}).Error)
	rec := e.req(http.MethodDelete, "/media/"+imgID.String(), e.tok, nil)
	require.Equal(t, http.StatusConflict, rec.Code, rec.Body.String())
	body := decode(t, rec)
	assert.Equal(t, "media_in_use", body["error"])
	assert.EqualValues(t, 4, body["usage_count"])
	rec = e.req(http.MethodDelete, "/media/"+sndID.String(), e.tok, nil)
	assert.EqualValues(t, 1, decode(t, rec)["usage_count"])
	listed := data(t, e.req(http.MethodGet, "/media?kind=image", e.tok, nil), 200)
	for _, it := range listed["items"].([]any) {
		if it.(obj)["id"] == img["id"] {
			assert.EqualValues(t, 4, it.(obj)["usage_count"])
		}
	}
	assert.True(t, fileOf(t, e, img).exists(), "in-use file must stay on disk")
	// Sayım ile silme arasındaki yarışın son savunması FK'dir (RESTRICT → 23001); servis bunu media_in_use sayar.
	derr := testDB.Exec("DELETE FROM media_assets WHERE id = ?", imgID).Error
	require.Error(t, derr)
	assert.True(t, repository.IsForeignKeyViolation(derr), "RESTRICT violation must be recognised: %v", derr)

	// Kullanılmayan silinir; dosya da diskten gider; ikinci silme 404.
	data(t, e.req(http.MethodDelete, "/media/"+img2["id"].(string), e.tok, nil), 200)
	assert.False(t, fileOf(t, e, img2).exists())
	errCode(t, e.req(http.MethodDelete, "/media/"+img2["id"].(string), e.tok, nil), 404, "not_found")
	errCode(t, e.req(http.MethodDelete, "/media/not-a-uuid", e.tok, nil), 404, "not_found")
}

// resetMedia önceki testlerin medya referanslarını ve kayıtlarını temizler (liste sayıları kesin olsun).
func resetMedia(t *testing.T) {
	t.Helper()
	for _, stmt := range []string{
		"UPDATE questions SET audio_asset_id = NULL, image_asset_id = NULL",
		"UPDATE options SET audio_asset_id = NULL",
		"UPDATE competition_teams SET logo_asset_id = NULL",
		"UPDATE game_teams SET logo_asset_id = NULL",
		"UPDATE quizzes SET cover_asset_id = NULL",
		"UPDATE competitions SET cover_asset_id = NULL",
		"UPDATE game_questions SET audio_asset_id = NULL, image_asset_id = NULL",
		"UPDATE game_options SET audio_asset_id = NULL",
		"UPDATE question_entries SET image_asset_id = NULL",
		"UPDATE game_entries SET image_asset_id = NULL",
		"UPDATE quiz_slides SET image_asset_id = NULL",
		"UPDATE game_slides SET image_asset_id = NULL",
		"DELETE FROM theme_assets",
		"DELETE FROM media_assets",
	} {
		require.NoError(t, testDB.Exec(stmt).Error)
	}
}

type diskRef string

func (d diskRef) exists() bool { _, err := os.Stat(string(d)); return err == nil }

func fileOf(t *testing.T, e *mediaEnv, item obj) diskRef {
	t.Helper()
	m := mediaURLRe.FindStringSubmatch(item["url"].(string))
	require.NotNil(t, m)
	return diskRef(filepath.Join(e.root, m[1], m[2]+"."+m[3]))
}

func TestMediaOrphanCleanup(t *testing.T) {
	e := newMediaEnv(t)
	resetMedia(t)
	kept := data(t, e.file("keep.png", encPNG(t, 20, 20)), 201)
	old := time.Now().Add(-2 * time.Hour)
	st, err := mediaproc.NewStorage(e.root)
	require.NoError(t, err)
	orphanOld, _ := mediaproc.NewKey("png")
	orphanNew, _ := mediaproc.NewKey("mp3")
	require.NoError(t, st.Write(orphanOld, []byte("x")))
	require.NoError(t, st.Write(orphanNew, []byte("x")))
	oldPath := filepath.Join(e.root, orphanOld[:2], orphanOld)
	require.NoError(t, os.Chtimes(oldPath, old, old))
	keptPath := string(fileOf(t, e, kept))
	require.NoError(t, os.Chtimes(keptPath, old, old)) // eski ama kaydı olan dosya kalır
	// Kaydı olup dosyası olmayan medya: yalnızca raporlanır.
	ghost := models.MediaAsset{Kind: "audio", Mime: "audio/mpeg", StorageKey: strings.Repeat("ab", 16) + ".mp3", SizeBytes: 1,
		SHA256: strings.Repeat("0", 64), OriginalName: "ghost.mp3"}
	require.NoError(t, testDB.Create(&ghost).Error)

	rep, err := e.media.CleanupOrphans(context.Background())
	require.NoError(t, err)
	assert.Equal(t, 1, rep.RemovedFiles)
	assert.Equal(t, 1, rep.MissingOnDisk)
	assert.NoFileExists(t, oldPath)
	assert.FileExists(t, filepath.Join(e.root, orphanNew[:2], orphanNew), "fresh upload-in-progress file must survive")
	assert.FileExists(t, keptPath)
}

func TestMediaURLInDisplayStateOnly(t *testing.T) {
	// Medya URL'si display durumunda görünür; play ve host ses URL'si almaz (PC §5.1, K4).
	e := newMediaEnv(t)
	snd := data(t, e.file("q.mp3", mp3(1024)), 201)
	sndID := uuid.MustParse(snd["id"].(string))
	require.NoError(t, testDB.Model(&models.GameQuestion{}).Where("id = ?", e.qs[0].ID).Update("audio_asset_id", sndID).Error)
	host := e.hostLogin()
	display := e.displayKey(host)
	player := e.join(0)
	g := e.startGame(host)
	g.act("show_question", nil)
	url := snd["url"].(string)
	disp := e.call(http.MethodGet, "/display/state", display, nil)
	assert.Contains(t, disp.Body.String(), url)
	assert.NotContains(t, e.call(http.MethodGet, "/play/state", player, nil).Body.String(), url)
	assert.NotContains(t, e.call(http.MethodGet, "/host/game/state", host, nil).Body.String(), url)
	assert.NotContains(t, disp.Body.String(), "q.mp3", "original_name must never reach display")
}
