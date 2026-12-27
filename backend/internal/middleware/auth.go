package middleware

import (
	"context"
	"errors"
	"net"
	"net/http"
	"strings"
	"syscall"

	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgconn"
)

// Authenticator belirteç doğrulayıcıdır (*services.Access karşılar).
type Authenticator interface {
	AuthenticateHost(ctx context.Context, token string) (*services.HostPrincipal, error)
	AuthenticatePlayer(ctx context.Context, token string) (*services.PlayerPrincipal, error)
	AuthenticateDisplay(ctx context.Context, token string) (*services.DisplayPrincipal, error)
}

const (
	ctxHost    = "auth.host"
	ctxPlayer  = "auth.player"
	ctxDisplay = "auth.display"
	ctxAdmin   = "auth.admin"
)

// AdminAuthenticator admin JWT doğrulayıcıdır (*services.Auth karşılar).
type AdminAuthenticator interface {
	AuthenticateAdmin(ctx context.Context, token string) (*services.AdminPrincipal, error)
}

// AdminFrom RequireAdmin sonrası doğrulanmış yöneticiyi döner.
func AdminFrom(c *gin.Context) *services.AdminPrincipal {
	v, _ := c.Get(ctxAdmin)
	p, _ := v.(*services.AdminPrincipal)
	return p
}

// tokenKind belirteç türünü döner; önek yok ama üç parçalı (JWT biçimli) ise "admin".
func tokenKind(token string) string {
	if k := services.TokenKind(token); k != "" {
		return k
	}
	if strings.Count(token, ".") == 2 {
		return "admin"
	}
	return ""
}

// BearerToken `Authorization: Bearer <token>` başlığını ayrıştırır.
func BearerToken(c *gin.Context) (string, bool) {
	h := c.GetHeader("Authorization")
	const p = "Bearer "
	if len(h) <= len(p) || !strings.EqualFold(h[:len(p)], p) {
		return "", false
	}
	t := strings.TrimSpace(h[len(p):])
	return t, t != ""
}

// HostFrom RequireHost sonrası doğrulanmış host oturumunu döner.
func HostFrom(c *gin.Context) *services.HostPrincipal {
	v, _ := c.Get(ctxHost)
	p, _ := v.(*services.HostPrincipal)
	return p
}

// PlayerFrom RequirePlayer sonrası doğrulanmış player cihazını döner.
func PlayerFrom(c *gin.Context) *services.PlayerPrincipal {
	v, _ := c.Get(ctxPlayer)
	p, _ := v.(*services.PlayerPrincipal)
	return p
}

// DisplayFrom RequireDisplay sonrası doğrulanmış display oturumunu döner.
func DisplayFrom(c *gin.Context) *services.DisplayPrincipal {
	v, _ := c.Get(ctxDisplay)
	p, _ := v.(*services.DisplayPrincipal)
	return p
}

// PrincipalID hız sınırı için kimlik anahtarını döner; kimlik yoksa boş.
func PrincipalID(c *gin.Context) string {
	switch {
	case AdminFrom(c) != nil:
		return "a:" + AdminFrom(c).UserID.String()
	case HostFrom(c) != nil:
		return "h:" + HostFrom(c).SessionID.String()
	case PlayerFrom(c) != nil:
		return "p:" + PlayerFrom(c).DeviceID.String()
	case DisplayFrom(c) != nil:
		return "d:" + DisplayFrom(c).SessionID.String()
	}
	return ""
}

func abort(c *gin.Context, status int, code string) {
	c.AbortWithStatusJSON(status, gin.H{"success": false, "error": code})
}

// authenticate ortak akış: belirteç yok/tanınmıyor → 401; tanınan ama başka rolün belirteci → 403
// (rol yetersiz, PC §1 / CODING_RULES §4); doğrulama başarısızsa 401; altyapı hatası 503/500.
func authenticate(c *gin.Context, want string, verify func(token string) (any, error), key string) {
	token, ok := BearerToken(c)
	if !ok {
		abort(c, http.StatusUnauthorized, "unauthorized")
		return
	}
	kind := tokenKind(token)
	if kind == "" {
		abort(c, http.StatusUnauthorized, "unauthorized")
		return
	}
	if kind != want {
		abort(c, http.StatusForbidden, "forbidden")
		return
	}
	p, err := verify(token)
	if err != nil {
		status, code, known := MapError(err)
		if !known {
			RecordInternal(c, err)
			status, code = http.StatusInternalServerError, "internal_error"
		}
		abort(c, status, code)
		return
	}
	c.Set(key, p)
	c.Next()
}

// RequireHost host oturum belirteci ister (admin > host > player: admin JWT bu parçada yok).
func RequireHost(a Authenticator) gin.HandlerFunc {
	return func(c *gin.Context) {
		authenticate(c, "host", func(t string) (any, error) { return a.AuthenticateHost(c.Request.Context(), t) }, ctxHost)
	}
}

// RequireAdmin admin JWT ister; host/player/display belirteci 403 forbidden, eksik/geçersiz 401.
func RequireAdmin(a AdminAuthenticator) gin.HandlerFunc {
	return func(c *gin.Context) {
		authenticate(c, "admin", func(t string) (any, error) { return a.AuthenticateAdmin(c.Request.Context(), t) }, ctxAdmin)
	}
}

// RequirePlatformOwner RequireAdmin'den sonra site sahibini ister (S50). Başka hesap 404 alır: panelin varlığı söylenmez.
func RequirePlatformOwner() gin.HandlerFunc {
	return func(c *gin.Context) {
		if p := AdminFrom(c); p == nil || !p.PlatformOwner {
			abort(c, http.StatusNotFound, "not_found")
			return
		}
		c.Next()
	}
}

// RequireModerator RequireAdmin'den sonra moderatör ya da site sahibi ister. Başka hesap 404 alır.
func RequireModerator() gin.HandlerFunc {
	return func(c *gin.Context) {
		if p := AdminFrom(c); p == nil || !p.Moderator {
			abort(c, http.StatusNotFound, "not_found")
			return
		}
		c.Next()
	}
}

// RequireAdminOrHost admin JWT ya da host oturum belirteci ister (PC §8.1: "admin, host" uçları).
// Admin JWT gelirse AdminFrom, host belirteci gelirse HostFrom dolar. a nil ise admin JWT kabul
// edilmez (403). Player/display belirteci 403, eksik/tanınmayan 401.
func RequireAdminOrHost(h Authenticator, a AdminAuthenticator) gin.HandlerFunc {
	return func(c *gin.Context) {
		if token, ok := BearerToken(c); ok && a != nil && tokenKind(token) == "admin" {
			authenticate(c, "admin", func(t string) (any, error) { return a.AuthenticateAdmin(c.Request.Context(), t) }, ctxAdmin)
			return
		}
		authenticate(c, "host", func(t string) (any, error) { return h.AuthenticateHost(c.Request.Context(), t) }, ctxHost)
	}
}

// RequirePlayer player cihaz belirteci ister.
func RequirePlayer(a Authenticator) gin.HandlerFunc {
	return func(c *gin.Context) {
		authenticate(c, "player", func(t string) (any, error) { return a.AuthenticatePlayer(c.Request.Context(), t) }, ctxPlayer)
	}
}

// RequireDisplay display oturum belirteci ister.
func RequireDisplay(a Authenticator) gin.HandlerFunc {
	return func(c *gin.Context) {
		authenticate(c, "display", func(t string) (any, error) { return a.AuthenticateDisplay(c.Request.Context(), t) }, ctxDisplay)
	}
}

// NoStore yanıtın önbelleğe alınmasını engeller (PC §5.2: durum yanıtları `no-store`).
func NoStore() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.Next()
	}
}

// ---- hata eşlemesi

// MapError servis hatasını HTTP durumuna ve PC §8.1 koduna eşler. known=false ise hata
// beklenmeyendir (çağıran RespondInternal ile loglar). Veritabanına ulaşılamıyorsa 503 db_unavailable.
func MapError(err error) (status int, code string, known bool) {
	if err == nil {
		return 0, "", false
	}
	if IsDBUnavailable(err) {
		return http.StatusServiceUnavailable, "db_unavailable", true
	}
	code = services.Code(err)
	if code == "" {
		return 0, "", false
	}
	if s, ok := statusByCode[code]; ok {
		return s, code, true
	}
	return 0, "", false
}

var statusByCode = map[string]int{
	"validation_failed":            http.StatusBadRequest,
	"rate_limited":                 http.StatusTooManyRequests,
	"unknown_action":               http.StatusBadRequest,
	"invalid_request_id":           http.StatusBadRequest,
	"unsupported_locale":           http.StatusBadRequest,
	"unauthorized":                 http.StatusUnauthorized,
	"forbidden":                    http.StatusForbidden,
	"invalid_credentials":          http.StatusUnauthorized,
	"account_locked":               http.StatusLocked,
	"account_disabled":             http.StatusUnauthorized,
	"wrong_password":               http.StatusBadRequest,
	"weak_password":                http.StatusBadRequest,
	"invalid_email":                http.StatusBadRequest,
	"invalid_name":                 http.StatusBadRequest,
	"email_taken":                  http.StatusConflict,
	"account_frozen":               http.StatusConflict,
	"own_account":                  http.StatusConflict,
	"capability_disabled":          http.StatusForbidden,
	"quiz_share_locked":            http.StatusConflict,
	"own_quiz":                     http.StatusConflict,
	"account_is_staff":             http.StatusConflict,
	"suspension_longer":            http.StatusConflict,
	"own_quiz_reports":             http.StatusConflict,
	"account_name_email":           http.StatusConflict,
	"not_revealed":                 http.StatusForbidden, // iç kapı hatası; controllers.Fail istemciye `forbidden` döner
	"team_not_in_stage":            http.StatusForbidden,
	"not_found":                    http.StatusNotFound,
	"invalid_code":                 http.StatusNotFound,
	"invalid_transition":           http.StatusConflict,
	"version_conflict":             http.StatusConflict,
	"too_late_to_pause":            http.StatusConflict,
	"time_extension_limit":         http.StatusConflict,
	"no_questions_left":            http.StatusConflict,
	"question_already_played":      http.StatusConflict,
	"not_allowed_during_answering": http.StatusConflict,
	"no_scored_questions":          http.StatusConflict,
	"tie_unresolved":               http.StatusConflict,
	"no_tie":                       http.StatusConflict,
	"no_tiebreak_questions":        http.StatusConflict,
	"not_in_tiebreak":              http.StatusConflict,
	"tiebreak_started":             http.StatusConflict,
	"session_open":                 http.StatusConflict,
	"stage_not_pending":            http.StatusConflict,
	"previous_stage_incomplete":    http.StatusConflict,
	"not_enough_teams":             http.StatusConflict,
	"already_answered":             http.StatusConflict,
	"already_voted":                http.StatusConflict,
	"match_not_current":            http.StatusConflict,
	"entry_not_in_match":           http.StatusBadRequest,
	"match_tied":                   http.StatusConflict,
	"match_not_tied":               http.StatusConflict,
	"revote_used":                  http.StatusConflict,
	"no_matches_left":              http.StatusConflict,
	"answer_window_closed":         http.StatusConflict,
	"game_paused":                  http.StatusConflict,
	"question_not_current":         http.StatusConflict,
	"answer_mode_forbids_players":  http.StatusConflict,
	"answer_mode_forbids_host":     http.StatusConflict,
	"option_not_in_question":       http.StatusConflict,
	"request_id_reused":            http.StatusConflict,
	"already_revealed":             http.StatusConflict,
	"stage_finalized":              http.StatusConflict,
	"already_reversed":             http.StatusConflict,
	"cannot_reverse_reversal":      http.StatusConflict,
	"team_device_limit":            http.StatusConflict,
	"missing_default_locale":       http.StatusBadRequest,
	"confirmation_mismatch":        http.StatusBadRequest,
	"order_mismatch":               http.StatusBadRequest,
	"stage_team_limit":             http.StatusBadRequest,
	"option_count":                 http.StatusBadRequest,
	"invalid_entry_count":          http.StatusBadRequest,
	"correct_option_required":      http.StatusBadRequest,
	"asset_kind_mismatch":          http.StatusBadRequest,
	"invalid_video_url":            http.StatusBadRequest,
	"video_with_image":             http.StatusBadRequest,
	"no_video":                     http.StatusConflict,
	"no_audio":                     http.StatusConflict,
	"no_media":                     http.StatusConflict,
	"slide_empty":                  http.StatusBadRequest,
	"slide_limit":                  http.StatusConflict,
	"no_slides_left":               http.StatusConflict,
	"theme_contrast_too_low":       http.StatusBadRequest,
	"theme_name_taken":             http.StatusConflict,
	"theme_style_invalid":          http.StatusBadRequest,
	"theme_locked":                 http.StatusBadRequest,
	"theme_in_use":                 http.StatusConflict,
	"theme_read_only":              http.StatusConflict,
	"stage_limit":                  http.StatusBadRequest,
	"team_limit":                   http.StatusConflict,
	"team_identity_taken":          http.StatusConflict,
	"stage_not_editable":           http.StatusConflict,
	"question_limit":               http.StatusConflict,
	"invalid_status":               http.StatusConflict,
	"no_open_session":              http.StatusNotFound,
	"file_missing":                 http.StatusBadRequest,
	"file_too_large":               http.StatusRequestEntityTooLarge,
	"unsupported_media_type":       http.StatusUnsupportedMediaType,
	"image_too_large_dimensions":   http.StatusBadRequest,
	"corrupt_file":                 http.StatusBadRequest,
	"media_in_use":                 http.StatusConflict,
	"storage_full":                 http.StatusInsufficientStorage,
	"storage_quota":                http.StatusConflict,
	"import_invalid":               http.StatusUnprocessableEntity,
	"backup_invalid":               http.StatusUnprocessableEntity,
	"backup_version":               http.StatusUnprocessableEntity,
	"backup_too_large":             http.StatusRequestEntityTooLarge,
	// Quiz/oyun ve giriş (PC §8.3, §8.8, §8.10).
	"quiz_in_competition":        http.StatusConflict,
	"game_open":                  http.StatusConflict,
	"game_finished":              http.StatusConflict,
	"competition_not_ready":      http.StatusUnprocessableEntity,
	"quiz_not_ready":             http.StatusUnprocessableEntity,
	"stages_not_allowed":         http.StatusBadRequest,
	"advance_without_next_stage": http.StatusBadRequest,
	"team_already_in_game":       http.StatusConflict,
	"invalid_ticket":             http.StatusUnauthorized,
	"invalid_pin":                http.StatusNotFound,
	"team_name_taken":            http.StatusConflict,
	"game_full":                  http.StatusConflict,
	"open_game_limit":            http.StatusConflict,
	"plan_team_limit":            http.StatusConflict,
	"game_not_joinable":          http.StatusConflict,
	"join_closed":                http.StatusConflict,
	"rejoin_unavailable":         http.StatusConflict,
	"rejoin_pending":             http.StatusConflict,
	"rejoin_denied":              http.StatusConflict,
	"no_open_game":               http.StatusConflict,
	"team_not_in_game":           http.StatusConflict,
}

// IsDBUnavailable hatanın veritabanına ulaşılamamasından kaynaklanıp kaynaklanmadığını döner.
func IsDBUnavailable(err error) bool {
	var connErr *pgconn.ConnectError
	if errors.As(err, &connErr) {
		return true
	}
	var opErr *net.OpError
	if errors.As(err, &opErr) {
		return true
	}
	if errors.Is(err, syscall.ECONNREFUSED) || errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	msg := err.Error()
	return strings.Contains(msg, "failed to connect") || strings.Contains(msg, "driver: bad connection") ||
		strings.Contains(msg, "connection refused") || strings.Contains(msg, "sql: database is closed")
}
