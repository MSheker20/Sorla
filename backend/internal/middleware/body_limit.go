package middleware

import (
	"net/http"

	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
)

// DefaultBodyLimit genel istek gövdesi sınırıdır (64 KiB).
const DefaultBodyLimit int64 = 64 << 10

// ImportBodyLimit soru içe aktarma ucunun gövde sınırıdır: dosya sınırı (services.ImportMaxBytes)
// + multipart zarf payı.
const ImportBodyLimit int64 = int64(services.ImportMaxBytes) + 64<<10

// MediaBodyLimit medya yükleme ucunun gövde sınırıdır: 12 MiB + 64 KiB multipart zarfı (PC §9.6;
// nginx bu rotada client_max_body_size 12m). Dosya sınırları (≤ 10 MiB) mediaproc'tadır.
const MediaBodyLimit int64 = 12<<20 + 64<<10

// RestoreBodyLimit quiz yedeği yükleme ucunun gövde sınırıdır; gövde belleğe değil diske akıtılır.
const RestoreBodyLimit int64 = services.BackupMaxBytes + 64<<10

// routeBodyLimits rota şablonuna göre genel sınırı değiştirir (yalnızca büyük yüklemeler).
var routeBodyLimits = map[string]int64{
	"/api/v1/quizzes/:id/questions/import":  ImportBodyLimit,
	"/api/v1/competitions/:id/teams/import": ImportBodyLimit,
	"/api/v1/media":                         MediaBodyLimit,
	"/api/v1/quizzes/restore":               RestoreBodyLimit,
}

// BodyLimit gövdeyi max bayta sınırlar. Content-Length sınırı aşıyorsa gövde
// okunmadan 413 body_too_large döner; bilinmeyen uzunlukta okuma MaxBytesReader
// ile kesilir (gövdeyi okuyan controller *http.MaxBytesError'u 413'e çevirir).
func BodyLimit(max int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		max := max
		if l, ok := routeBodyLimits[c.FullPath()]; ok {
			max = l
		}
		if c.Request.ContentLength > max {
			c.AbortWithStatusJSON(http.StatusRequestEntityTooLarge,
				gin.H{"success": false, "error": "body_too_large"})
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, max)
		c.Next()
	}
}
