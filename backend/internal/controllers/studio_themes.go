package controllers

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Bu dosya tema uçlarıdır (PC §8.7): hepsi AuthAdmin. Doğrulama servis katmanındadır.

type themeDTO struct {
	ID         uuid.UUID                         `json:"id"`
	Name       string                            `json:"name"`
	Colors     json.RawMessage                   `json:"colors"`
	FontFamily string                            `json:"font_family"`
	Style      string                            `json:"style"`
	Assets     map[string]services.ThemeAssetRef `json:"assets"`
	UsageCount int                               `json:"usage_count"`
	// System sistem teması: herkes seçer, kimse düzenlemez/silmez (S42).
	System    bool      `json:"system"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func toThemeDTO(v services.ThemeView) themeDTO {
	d := themeDTO{ID: v.Theme.ID, Name: v.Theme.Name, Colors: json.RawMessage(v.Theme.Colors), FontFamily: v.Theme.FontFamily, Style: v.Theme.Style,
		Assets: v.Assets, UsageCount: v.UsageCount, System: v.Theme.OwnerID == nil,
		CreatedAt: v.Theme.CreatedAt.UTC(), UpdatedAt: v.Theme.UpdatedAt.UTC()}
	if d.System {
		d.UsageCount = 0 // sistem temasının kullanımı başka hesapları da sayar; sızdırılmaz
	}
	return d
}

func (s *studioController) registerThemes(add func(method, path string, h gin.HandlerFunc)) {
	add(http.MethodGet, "/themes", s.listThemes)
	add(http.MethodPost, "/themes", s.createTheme)
	add(http.MethodGet, "/themes/:id", s.getTheme)
	add(http.MethodPatch, "/themes/:id", s.patchTheme)
	add(http.MethodDelete, "/themes/:id", s.deleteTheme)
}

func (s *studioController) listThemes(c *gin.Context) {
	vs, err := s.d.Studio.ListThemes(c.Request.Context(), middleware.AdminFrom(c).UserID)
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]themeDTO, len(vs))
	for i, v := range vs {
		out[i] = toThemeDTO(v)
	}
	Respond(c, http.StatusOK, out)
}

func (s *studioController) createTheme(c *gin.Context) {
	var body services.ThemeInput
	if !bindJSON(c, &body, false) {
		return
	}
	v, err := s.d.Studio.CreateTheme(c.Request.Context(), middleware.AdminFrom(c).UserID, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, toThemeDTO(*v))
}

func (s *studioController) getTheme(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	v, err := s.d.Studio.GetTheme(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toThemeDTO(*v))
}

func (s *studioController) patchTheme(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.ThemePatch
	if !bindJSON(c, &body, false) {
		return
	}
	v, err := s.d.Studio.PatchTheme(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toThemeDTO(*v))
}

// deleteTheme DELETE /themes/:id: kullanımdaysa 409 theme_in_use + usage_count.
func (s *studioController) deleteTheme(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	err := s.d.Studio.DeleteTheme(c.Request.Context(), id)
	var inUse *services.ThemeInUseError
	if errors.As(err, &inUse) {
		c.JSON(http.StatusConflict, gin.H{"success": false, "error": "theme_in_use", "usage_count": inUse.UsageCount})
		return
	}
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}
