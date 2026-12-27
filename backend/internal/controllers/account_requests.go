package controllers

import (
	"errors"
	"net/http"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// requestsFullRetry bekleyen istekler doluyken söylenen bekleme süresidir; IP sınırınınkiyle aynıdır.
const requestsFullRetry = 12 * time.Minute

type accountRequestView struct {
	ID         uuid.UUID `json:"id"`
	Name       string    `json:"name"`
	Email      string    `json:"email"`
	Place      string    `json:"place"`
	Note       string    `json:"note"`
	Locale     string    `json:"locale"`
	CreatedAt  time.Time `json:"created_at"`
	EmailTaken bool      `json:"email_taken"`
}

// requestAccount POST /auth/account-request: yanıt e-postanın hesabı ya da bekleyen isteği olduğunu söylemez.
func (p *platformController) requestAccount(c *gin.Context) {
	var body struct {
		Name   string `json:"name"`
		Email  string `json:"email"`
		Place  string `json:"place"`
		Note   string `json:"note"`
		Locale string `json:"locale"`
	}
	if !bindJSON(c, &body, false) {
		return
	}
	err := p.d.Accounts.RequestAccount(c.Request.Context(), services.AccountRequestInput{Name: body.Name,
		Email: services.NormalizeEmail(body.Email), Place: body.Place, Note: body.Note, Locale: body.Locale})
	if errors.Is(err, services.ErrTooManyRequests) {
		middleware.RespondRateLimited(c, requestsFullRetry)
		return
	}
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

func (p *platformController) accountRequests(c *gin.Context) {
	rows, err := p.d.Accounts.AccountRequests(c.Request.Context())
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]accountRequestView, 0, len(rows))
	for _, r := range rows {
		out = append(out, accountRequestView{ID: r.ID, Name: r.Name, Email: r.Email, Place: r.Place, Note: r.Note, Locale: r.Locale,
			CreatedAt: r.CreatedAt, EmailTaken: r.EmailTaken})
	}
	Respond(c, http.StatusOK, out)
}

func (p *platformController) approveRequest(c *gin.Context) {
	id, ok := p.confirmTarget(c)
	if !ok {
		return
	}
	u, link, err := p.d.Accounts.ApproveRequest(c.Request.Context(), services.PanelActor(middleware.AdminFrom(c).UserID), id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusCreated, p.linkView(c, u.ID, link))
}

func (p *platformController) rejectRequest(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	if err := p.d.Accounts.RejectRequest(c.Request.Context(), id); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}
