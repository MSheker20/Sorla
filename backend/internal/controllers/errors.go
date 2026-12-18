package controllers

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Fail servis hatasını PC §8.1 durum koduna ve kararlı koda çevirir. Beklenmeyen hata
// RespondInternal ile loga gider (istemciye yalnızca 500 internal_error). Eşleme tablosu
// middleware.MapError'dadır; burada yalnızca gövdeye ek alan taşıyan hatalar işlenir.
func Fail(c *gin.Context, err error) {
	var aa *services.AlreadyAnsweredError
	if errors.As(err, &aa) {
		// Grubun kendi cevabının option_id'si (PC §4.7 adım 5): doğruluk bilgisi yoktur.
		body := gin.H{"success": false, "error": "already_answered", "option_id": aa.OptionID}
		if aa.Value != nil {
			body["value"] = aa.Value // değer tahmini cevabı
		}
		c.JSON(http.StatusConflict, body)
		return
	}
	var av *services.AlreadyVotedError
	if errors.As(err, &av) {
		c.JSON(http.StatusConflict, gin.H{"success": false, "error": "already_voted", "entry_id": av.EntryID})
		return
	}
	var conflict *services.QuizInCompetitionError
	if errors.As(err, &conflict) {
		c.JSON(http.StatusConflict, gin.H{"success": false, "error": conflict.Error(), "competitions": conflict.Competitions})
		return
	}
	var gop *services.GameOpenError
	if errors.As(err, &gop) {
		// Quiz'in açık oyunu (PC §3.3, E49): istemci "Açık oyuna git" önerir.
		c.JSON(http.StatusConflict, gin.H{"success": false, "error": "game_open", "game_id": gop.GameID})
		return
	}
	var tc *services.ThemeContrastError
	if errors.As(err, &tc) {
		// Hangi çiftin hangi oranla başarısız olduğu (istemci "öneri düzelt" gösterir; sunucu düzeltmez).
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "error": "theme_contrast_too_low", "details": tc.Failures})
		return
	}
	status, code, known := middleware.MapError(err)
	if !known {
		RespondInternal(c, err)
		return
	}
	if code == "not_revealed" {
		code = "forbidden" // iç kapı hatası (errors.go): istemciye 403 forbidden
	}
	RespondError(c, status, code)
}

// bindJSON gövdeyi katı biçimde (bilinmeyen alan reddedilir) ayrıştırır. allowEmpty true ise
// boş gövde kabul edilir. Hata durumunda yanıtı yazar ve false döner: biçim hatası 400
// validation_failed, gövde sınırı aşımı 413 body_too_large.
func bindJSON(c *gin.Context, dst any, allowEmpty bool) bool {
	dec := json.NewDecoder(c.Request.Body)
	dec.DisallowUnknownFields()
	err := dec.Decode(dst)
	if err == nil {
		// Tek bir JSON değeri beklenir; sonrasında veri varsa biçim hatasıdır.
		if _, terr := dec.Token(); terr != io.EOF {
			RespondError(c, http.StatusBadRequest, "validation_failed")
			return false
		}
		return true
	}
	if errors.Is(err, io.EOF) && allowEmpty {
		return true
	}
	var mbe *http.MaxBytesError
	if errors.As(err, &mbe) {
		RespondError(c, http.StatusRequestEntityTooLarge, "body_too_large")
		return false
	}
	RespondError(c, http.StatusBadRequest, "validation_failed")
	return false
}

// parseRequestID gövdedeki request_id'yi UUID olarak ayrıştırır; biçimsizse 400 invalid_request_id.
func parseRequestID(c *gin.Context, s string) (uuid.UUID, bool) {
	id, err := uuid.Parse(s)
	if err != nil || id == uuid.Nil {
		RespondError(c, http.StatusBadRequest, "invalid_request_id")
		return uuid.Nil, false
	}
	return id, true
}

// pathUUID yol parametresini UUID olarak okur; biçimsizse 404 not_found (varlık sızdırılmaz).
func pathUUID(c *gin.Context, name string) (uuid.UUID, bool) {
	id, err := uuid.Parse(c.Param(name))
	if err != nil {
		RespondError(c, http.StatusNotFound, "not_found")
		return uuid.Nil, false
	}
	return id, true
}

func invalid(c *gin.Context) { RespondError(c, http.StatusBadRequest, "validation_failed") }
