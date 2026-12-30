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

// Geri bildirim uçları (PC §8.2b, S75).

// feedbackLimit stüdyoda hesap, host ekranında oturum başına saatte 10 mesajdır.
func feedbackLimit(d Deps) gin.HandlerFunc {
	return middleware.RateLimit(d.Limiter, middleware.ByPrincipal("feedback"), 10.0/3600.0, 10)
}

type feedbackView struct {
	ID          uuid.UUID  `json:"id"`
	Kind        string     `json:"kind"`
	Message     string     `json:"message"`
	Page        string     `json:"page"`
	Version     string     `json:"version"`
	Device      string     `json:"device"`
	Error       string     `json:"error"`
	AccountName string     `json:"account_name"`
	CreatedAt   time.Time  `json:"created_at"`
	ResolvedAt  *time.Time `json:"resolved_at"`
}

// bindFeedback gövdeyi okur; geçmezse yanıtı yazar.
func bindFeedback(c *gin.Context) (services.FeedbackInput, bool) {
	var body struct {
		Kind    string `json:"kind"`
		Message string `json:"message"`
		Page    string `json:"page"`
		Version string `json:"version"`
		Error   string `json:"error"`
	}
	if !bindJSON(c, &body, false) {
		return services.FeedbackInput{}, false
	}
	return services.FeedbackInput{Kind: body.Kind, Message: body.Message, Page: body.Page, Version: body.Version, Error: body.Error,
		UserAgent: c.GetHeader("User-Agent")}, true
}

func respondFeedback(c *gin.Context, err error) {
	switch {
	case errors.Is(err, services.ErrTooManyRequests):
		middleware.RespondRateLimited(c, requestsFullRetry)
	case err != nil:
		Fail(c, err)
	default:
		Respond(c, http.StatusOK, gin.H{})
	}
}

func (p *platformController) sendFeedback(c *gin.Context) {
	if in, ok := bindFeedback(c); ok {
		respondFeedback(c, p.d.Accounts.SendFeedback(c.Request.Context(), middleware.AdminFrom(c).UserID, in))
	}
}

func (h *hostController) sendFeedback(c *gin.Context) {
	if in, ok := bindFeedback(c); ok {
		respondFeedback(c, h.d.Accounts.SendGameFeedback(c.Request.Context(), middleware.HostFrom(c).GameID, in))
	}
}

func (p *platformController) feedback(c *gin.Context) {
	rows, err := p.d.Accounts.Feedback(c.Request.Context())
	if err != nil {
		Fail(c, err)
		return
	}
	out := make([]feedbackView, 0, len(rows))
	for _, r := range rows {
		out = append(out, feedbackView{ID: r.ID, Kind: r.Kind, Message: r.Message, Page: r.Page, Version: r.AppVersion, Device: r.Device,
			Error: r.Error, AccountName: r.AccountName, CreatedAt: r.CreatedAt, ResolvedAt: r.ResolvedAt})
	}
	Respond(c, http.StatusOK, out)
}

func (p *platformController) resolveFeedback(c *gin.Context) {
	if id, ok := pathUUID(c, "id"); ok {
		respondFeedback(c, p.d.Accounts.ResolveFeedback(c.Request.Context(), id))
	}
}

func (p *platformController) deleteFeedback(c *gin.Context) {
	if id, ok := pathUUID(c, "id"); ok {
		respondFeedback(c, p.d.Accounts.DeleteFeedback(c.Request.Context(), id))
	}
}
