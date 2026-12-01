package controllers_test

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/controllers"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/MSheker20/Sorla/backend/pkg/mediaproc"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Geliştirme sunumu (Vite proxy'si): nginx ile aynı desen ve başlıklar; desen dışı her şey 404.
func TestUploadsDevServing(t *testing.T) {
	st, err := mediaproc.NewStorage(t.TempDir())
	require.NoError(t, err)
	media := services.NewMedia(services.MediaOptions{Store: repository.New(testDB), Storage: st})
	r := gin.New()
	controllers.RegisterUploadsDev(r, media)

	key, err := mediaproc.NewKey("mp3")
	require.NoError(t, err)
	require.NoError(t, st.Write(key, mp3(4096)))
	// Desen dışı adla kök altına konmuş dosya asla sunulmaz.
	require.NoError(t, os.WriteFile(filepath.Join(st.Root(), key[:2], "x.html"), []byte("<html>"), 0o640))

	get := func(path, rng string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, path, nil)
		if rng != "" {
			req.Header.Set("Range", rng)
		}
		rec := httptest.NewRecorder()
		r.ServeHTTP(rec, req)
		return rec
	}
	rec := get("/uploads/"+key[:2]+"/"+key, "")
	require.Equal(t, http.StatusOK, rec.Code)
	assert.Equal(t, "audio/mpeg", rec.Header().Get("Content-Type"))
	assert.Equal(t, "nosniff", rec.Header().Get("X-Content-Type-Options"))
	assert.Equal(t, "default-src 'none'; sandbox", rec.Header().Get("Content-Security-Policy"))
	assert.Equal(t, "public, max-age=31536000, immutable", rec.Header().Get("Cache-Control"))
	assert.Equal(t, 4096, rec.Body.Len())

	rec = get("/uploads/"+key[:2]+"/"+key, "bytes=0-99")
	assert.Equal(t, http.StatusPartialContent, rec.Code)
	assert.Equal(t, 100, rec.Body.Len())

	other := "00"
	if key[:2] == "00" {
		other = "01"
	}
	for _, p := range []string{
		"/uploads/" + key[:2] + "/x.html",
		"/uploads/" + other + "/" + key,
		"/uploads/" + key[:2] + "/" + key[:32] + ".php",
		"/uploads/" + key[:2] + "/..%2f..%2fetc%2fpasswd",
		"/uploads/" + key[:2] + "/" + key[:32] + ".PNG",
	} {
		assert.Equal(t, http.StatusNotFound, get(p, "").Code, p)
	}
}
