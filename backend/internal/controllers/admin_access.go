package controllers

import (
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Bu dosya admin'in oturum listesi, display anahtarı ve host oturumu uçlarıdır (PC §8.3, §8.8).
// Hepsi AuthAdmin; mantık services.Access/Studio'dadır (host uçlarıyla ortak).

func registerAdminAccess(g *gin.RouterGroup, reg *registrar, d Deps, lim gin.HandlerFunc) {
	s := &studioController{d: d}
	add := func(method, path string, h gin.HandlerFunc) { reg.add(g, method, path, AuthAdmin, lim, h) }
	if d.Studio != nil {
		add(http.MethodGet, "/competitions/:id/sessions", s.listSessions)
	}
	if d.Access == nil {
		return
	}
	add(http.MethodGet, "/competitions/:id/display-keys", s.listDisplayKeys)
	add(http.MethodPost, "/competitions/:id/display-keys", s.createDisplayKey)
	add(http.MethodDelete, "/competitions/:id/display-keys/:keyId", s.revokeDisplayKey)
	add(http.MethodGet, "/competitions/:id/host-sessions", s.listHostSessions)
	add(http.MethodDelete, "/competitions/:id/host-sessions/:hsId", s.revokeHostSession)
}

type sessionSummaryDTO struct {
	ID            uuid.UUID  `json:"id"`
	StageID       uuid.UUID  `json:"stage_id"`
	Status        string     `json:"status"`
	StartedAt     time.Time  `json:"started_at"`
	EndedAt       *time.Time `json:"ended_at"`
	QuestionCount int        `json:"question_count"`
}

// listSessions GET /competitions/:id/sessions.
func (s *studioController) listSessions(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	rows, err := s.d.Studio.ListSessions(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]sessionSummaryDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, sessionSummaryDTO{ID: r.ID, StageID: r.StageID, Status: r.Status, StartedAt: r.StartedAt, EndedAt: r.EndedAt, QuestionCount: r.QuestionCount})
	}
	Respond(c, http.StatusOK, out)
}

// listDisplayKeys GET /competitions/:id/display-keys.
func (s *studioController) listDisplayKeys(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	ks, err := s.d.Access.ListDisplayKeysAdmin(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]displayKeyDTO, 0, len(ks))
	for _, k := range ks {
		out = append(out, displayKeyDTO{ID: k.ID, Label: k.Label, CreatedAt: k.CreatedAt, LastSeenAt: k.LastSeenAt})
	}
	Respond(c, http.StatusOK, out)
}

// createDisplayKey POST /competitions/:id/display-keys → 201 {id, key, display_url}.
func (s *studioController) createDisplayKey(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body displayKeyBody
	if !bindJSON(c, &body, true) {
		return
	}
	if len(body.Label) > 200 {
		invalid(c)
		return
	}
	adminID := middleware.AdminFrom(c).UserID
	res, err := s.d.Access.CreateDisplayKey(c.Request.Context(), id, body.Label, models.ActorAdmin, &adminID)
	if err != nil {
		Fail(c, err)
		return
	}
	scheme := "https"
	if strings.EqualFold(c.GetHeader("X-Forwarded-Proto"), "http") {
		scheme = "http"
	}
	Respond(c, http.StatusCreated, displayKeyResponse{ID: res.ID, Key: res.Key,
		DisplayURL: fmt.Sprintf("%s://%s/display#k=%s", scheme, c.Request.Host, res.Key)})
}

// revokeDisplayKey DELETE /competitions/:id/display-keys/:keyId (iptal kancası `revoked` gönderir).
func (s *studioController) revokeDisplayKey(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	keyID, ok := pathUUID(c, "keyId")
	if !ok {
		return
	}
	if err := s.d.Access.RevokeDisplayKey(c.Request.Context(), id, keyID); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

type hostSessionDTO struct {
	ID         uuid.UUID `json:"id"`
	Label      *string   `json:"label"`
	CreatedAt  time.Time `json:"created_at"`
	LastSeenAt time.Time `json:"last_seen_at"`
	ExpiresAt  time.Time `json:"expires_at"`
}

// listHostSessions GET /competitions/:id/host-sessions.
func (s *studioController) listHostSessions(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	hs, err := s.d.Access.ListHostSessions(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]hostSessionDTO, 0, len(hs))
	for _, h := range hs {
		out = append(out, hostSessionDTO{ID: h.ID, Label: h.Label, CreatedAt: h.CreatedAt, LastSeenAt: h.LastSeenAt, ExpiresAt: h.ExpiresAt})
	}
	Respond(c, http.StatusOK, out)
}

// revokeHostSession DELETE /competitions/:id/host-sessions/:hsId.
func (s *studioController) revokeHostSession(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	hsID, ok := pathUUID(c, "hsId")
	if !ok {
		return
	}
	if err := s.d.Access.RevokeCompetitionHostSession(c.Request.Context(), id, hsID); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}
