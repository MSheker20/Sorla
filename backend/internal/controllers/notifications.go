package controllers

import (
	"net/http"
	"strconv"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/gin-gonic/gin"
)

type notificationView struct {
	ID        int64       `json:"id"`
	Kind      string      `json:"kind"`
	Data      models.JSON `json:"data"`
	CreatedAt time.Time   `json:"created_at"`
	ReadAt    *time.Time  `json:"read_at"`
}

// notifications GET /me/notifications?cursor=&limit=
func (p *platformController) notifications(c *gin.Context) {
	limit := 0
	if v := c.Query("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			invalid(c)
			return
		}
		limit = n
	}
	page, err := p.d.Accounts.Notifications(c.Request.Context(), middleware.AdminFrom(c).UserID, c.Query("cursor"), limit)
	if err != nil {
		Fail(c, err)
		return
	}
	items := make([]notificationView, 0, len(page.Items))
	for _, n := range page.Items {
		items = append(items, notificationView{ID: n.ID, Kind: n.Kind, Data: n.Data, CreatedAt: n.CreatedAt, ReadAt: n.ReadAt})
	}
	var next any
	if page.NextCursor != "" {
		next = page.NextCursor
	}
	Respond(c, http.StatusOK, gin.H{"items": items, "next_cursor": next, "unread": page.Unread})
}

// readNotifications POST /me/notifications/read
func (p *platformController) readNotifications(c *gin.Context) {
	var body struct {
		UpToID int64 `json:"up_to_id"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	if err := p.d.Accounts.ReadNotifications(c.Request.Context(), middleware.AdminFrom(c).UserID, body.UpToID); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}
