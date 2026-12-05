package controllers

import (
	"net/http"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/gin-gonic/gin"
)

func registerDisplay(api *gin.RouterGroup, reg *registrar, d Deps, st *stateBuilder) {
	pub := api.Group("/display")
	// Display bileti display token'ına çevrilir (IP başına 10/dk, PC §9.5). Bilet loglanmaz.
	reg.add(pub, http.MethodPost, "/claim", AuthPublic, middleware.NoStore(),
		middleware.RateLimit(d.Limiter, middleware.ByIP("claim"), 10.0/60.0, 10), func(c *gin.Context) {
			var body struct {
				Ticket string `json:"ticket"`
			}
			if !bindJSON(c, &body, false) {
				return
			}
			if len(body.Ticket) > 128 {
				invalid(c)
				return
			}
			res, err := d.Access.ClaimDisplay(c.Request.Context(), body.Ticket)
			if err != nil {
				Fail(c, err)
				return
			}
			Respond(c, http.StatusCreated, gin.H{"display_token": res.Token, "game_id": res.GameID})
		})

	g := api.Group("/display", middleware.NoStore(), middleware.RequireDisplay(d.Access))
	reg.add(g, http.MethodGet, "/state", AuthDisplay,
		middleware.RateLimit(d.Limiter, middleware.ByPrincipal("state"), 20, 20), func(c *gin.Context) {
			state, err := st.display(c.Request.Context(), middleware.DisplayFrom(c), publicOrigin(c, d))
			if err != nil {
				Fail(c, err)
				return
			}
			Respond(c, http.StatusOK, state)
		})
	reg.add(g, http.MethodDelete, "/session", AuthDisplay, func(c *gin.Context) {
		p := middleware.DisplayFrom(c)
		if err := d.Access.RevokeDisplaySession(c.Request.Context(), p.GameID, p.SessionID); err != nil {
			Fail(c, err)
			return
		}
		Respond(c, http.StatusOK, gin.H{})
	})
}
