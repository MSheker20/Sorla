package controllers

import (
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/MSheker20/Sorla/backend/pkg/mediaproc"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Bu dosya medya kütüphanesi uçlarıdır (PC §8.6, §9.6): hepsi AuthAdmin. Dosya içeriği ve adı loglanmaz.

const (
	// maxMultipartParts bir yükleme isteğinde incelenen en çok multipart parça sayısıdır.
	maxMultipartParts = 8
	maxKindField      = 16
	maxLabelField     = 1024
)

type mediaController struct{ d Deps }

func registerMedia(api *gin.RouterGroup, reg *registrar, d Deps) {
	if d.Media == nil || d.Auth == nil {
		return
	}
	m := &mediaController{d: d}
	g := api.Group("", middleware.NoStore(), middleware.RequireAdmin(d.Auth))
	lim := middleware.RateLimit(d.Limiter, middleware.ByPrincipal("adm"), 300.0/60.0, 60)
	// Yükleme: yönetici başına dakikada 30 (PC §9.5).
	up := middleware.RateLimit(d.Limiter, middleware.ByPrincipal("admmedia"), 30.0/60.0, 10)
	reg.add(g, http.MethodPost, "/media", AuthAdmin, lim, up, m.upload)
	reg.add(g, http.MethodGet, "/media", AuthAdmin, lim, m.list)
	reg.add(g, http.MethodPatch, "/media/:id", AuthAdmin, lim, m.patch)
	reg.add(g, http.MethodDelete, "/media/:id", AuthAdmin, lim, m.remove)
}

type mediaView struct {
	ID           uuid.UUID `json:"id"`
	Kind         string    `json:"kind"`
	Mime         string    `json:"mime"`
	URL          string    `json:"url"`
	SizeBytes    int       `json:"size_bytes"`
	Width        *int      `json:"width,omitempty"`
	Height       *int      `json:"height,omitempty"`
	SHA256       string    `json:"sha256"`
	OriginalName string    `json:"original_name"`
	Label        *string   `json:"label"`
	UsageCount   int       `json:"usage_count"`
	CreatedAt    time.Time `json:"created_at"`
}

func toMediaView(it services.MediaItem) mediaView {
	a := it.Asset
	return mediaView{ID: a.ID, Kind: a.Kind, Mime: a.Mime, URL: services.MediaURL(a.StorageKey), SizeBytes: a.SizeBytes,
		Width: a.Width, Height: a.Height, SHA256: a.SHA256, OriginalName: a.OriginalName, Label: a.Label,
		UsageCount: it.UsageCount, CreatedAt: a.CreatedAt.UTC()}
}

// uploadBodyTimeout yuva alındıktan sonra gövdenin okunma süresidir.
const uploadBodyTimeout = 30 * time.Second

// uploadSlot gövde belleğe okunmadan önce ortak yuvayı alır. Sırada geçen zaman sunucunun ReadTimeout'undan
// yenmesin diye okuma süresi yeniden başlatılır. Yuva alınamazsa yanıtı yazar ve false döner.
func uploadSlot(c *gin.Context, m *services.Media) (func(), bool) {
	release, err := m.AcquireSlot(c.Request.Context())
	if err != nil {
		Fail(c, err)
		return nil, false
	}
	_ = http.NewResponseController(c.Writer).SetReadDeadline(time.Now().Add(uploadBodyTimeout))
	return release, true
}

// upload POST /media: multipart `file` (zorunlu), `kind` ve `label` (isteğe bağlı). Tür yalnızca bayt
// imzasından belirlenir; dosya adı ve Content-Type yok sayılır.
func (m *mediaController) upload(c *gin.Context) {
	release, ok := uploadSlot(c, m.d.Media)
	if !ok {
		return
	}
	defer release()
	in, ok := readUpload(c)
	if !ok {
		return
	}
	in.OwnerID = middleware.AdminFrom(c).UserID
	item, err := m.d.Media.Upload(c.Request.Context(), in)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, toMediaView(*item))
}

// readUpload multipart gövdesini akış olarak okur (diske geçici dosya yazılmaz; en çok
// mediaproc.MaxUploadBytes bellek). Hata durumunda yanıtı yazar ve false döner.
func readUpload(c *gin.Context) (services.UploadInput, bool) {
	var in services.UploadInput
	mr, err := c.Request.MultipartReader()
	if err != nil {
		RespondError(c, http.StatusBadRequest, "file_missing")
		return in, false
	}
	gotFile := false
	for i := 0; i < maxMultipartParts; i++ {
		part, err := mr.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return in, uploadReadFail(c, err)
		}
		switch part.FormName() {
		case "file":
			if gotFile {
				_ = part.Close()
				invalid(c)
				return in, false
			}
			gotFile = true
			in.OriginalName = part.FileName()
			data, err := io.ReadAll(io.LimitReader(part, mediaproc.MaxUploadBytes+1))
			_ = part.Close() // okunan parça; kapanış hatası okuma hatasından sonra anlamsız
			if err != nil {
				return in, uploadReadFail(c, err)
			}
			if len(data) > mediaproc.MaxUploadBytes {
				RespondError(c, http.StatusRequestEntityTooLarge, "file_too_large")
				return in, false
			}
			in.Data = data
		case "kind", "label":
			v, ok := readField(c, part, map[string]int{"kind": maxKindField, "label": maxLabelField}[part.FormName()])
			if !ok {
				return in, false
			}
			if part.FormName() == "kind" {
				in.Kind = v
			} else {
				in.Label = v
			}
		default:
			_ = part.Close() // bilinmeyen parça atlanır
		}
	}
	if !gotFile || len(in.Data) == 0 {
		RespondError(c, http.StatusBadRequest, "file_missing")
		return in, false
	}
	return in, true
}

func readField(c *gin.Context, part io.ReadCloser, limit int) (string, bool) {
	defer part.Close()
	b, err := io.ReadAll(io.LimitReader(part, int64(limit)+1))
	if err != nil {
		return "", uploadReadFail(c, err)
	}
	if len(b) > limit {
		invalid(c)
		return "", false
	}
	return string(b), true
}

func uploadReadFail(c *gin.Context, err error) bool {
	var mbe *http.MaxBytesError
	if errors.As(err, &mbe) {
		RespondError(c, http.StatusRequestEntityTooLarge, "body_too_large")
		return false
	}
	RespondError(c, http.StatusBadRequest, "file_missing") // biçimsiz multipart
	return false
}

// list GET /media?kind=&limit=&cursor=
func (m *mediaController) list(c *gin.Context) {
	limit := 0
	if v := c.Query("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil {
			invalid(c)
			return
		}
		limit = n
	}
	page, err := m.d.Media.ListMedia(c.Request.Context(), middleware.AdminFrom(c).UserID, c.Query("kind"), limit, c.Query("cursor"))
	if err != nil {
		Fail(c, err)
		return
	}
	items := make([]mediaView, len(page.Items))
	for i, it := range page.Items {
		items[i] = toMediaView(it)
	}
	var next any
	if page.NextCursor != "" {
		next = page.NextCursor
	}
	Respond(c, http.StatusOK, gin.H{"items": items, "next_cursor": next})
}

// patch PATCH /media/:id {label}: boş ya da null etiket temizler.
func (m *mediaController) patch(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body struct {
		Label *string `json:"label"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	label := ""
	if body.Label != nil {
		label = *body.Label
	}
	item, err := m.d.Media.UpdateLabel(c.Request.Context(), id, label)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toMediaView(*item))
}

// remove DELETE /media/:id: referans varsa 409 media_in_use + usage_count (PC §3.10, E38).
func (m *mediaController) remove(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var err error
	if m.d.Studio != nil {
		err = m.d.Studio.DeleteMedia(c.Request.Context(), m.d.Media, id)
	} else {
		err = m.d.Media.DeleteMedia(c.Request.Context(), id)
	}
	var inUse *services.MediaInUseError
	if errors.As(err, &inUse) {
		c.JSON(http.StatusConflict, gin.H{"success": false, "error": "media_in_use", "usage_count": inUse.UsageCount})
		return
	}
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

// uploadContentTypes nginx `types` bloğuyla aynı sabit eşlemedir (frontend/nginx.conf.template).
var uploadContentTypes = map[string]string{
	".jpg": "image/jpeg", ".png": "image/png", ".mp3": "audio/mpeg", ".ogg": "audio/ogg",
	".wav": "audio/wav", ".m4a": "audio/mp4", ".woff2": "font/woff2",
}

// RegisterUploadsDev yalnızca GELİŞTİRMEDE (Vite proxy'si /uploads'u API'ye iletir; PC §9.7) medyayı
// nginx ile aynı başlıklarla sunar. Üretimde medya yalnızca nginx'ten sunulur; bu uç kaydedilmez.
func RegisterUploadsDev(r *gin.Engine, m *services.Media) {
	if m == nil {
		return
	}
	st := m.Storage()
	r.GET("/uploads/:prefix/:name", func(c *gin.Context) {
		name := c.Param("name")
		if !mediaproc.ValidKey(name) || c.Param("prefix") != name[:2] {
			RespondError(c, http.StatusNotFound, "not_found")
			return
		}
		f, err := os.Open(filepath.Join(st.Root(), name[:2], name))
		if err != nil {
			RespondError(c, http.StatusNotFound, "not_found")
			return
		}
		defer f.Close()
		fi, err := f.Stat()
		if err != nil || !fi.Mode().IsRegular() {
			RespondError(c, http.StatusNotFound, "not_found")
			return
		}
		h := c.Writer.Header()
		h.Set("Content-Type", uploadContentTypes[filepath.Ext(name)])
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
		h.Set("Cache-Control", "public, max-age=31536000, immutable")
		h.Set("Referrer-Policy", "no-referrer")
		http.ServeContent(c.Writer, c.Request, "", fi.ModTime(), f)
	})
}
