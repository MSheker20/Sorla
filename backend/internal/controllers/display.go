package controllers

import (
	"net/http"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/gin-gonic/gin"
)

func registerDisplay(api *gin.RouterGroup, reg *registrar, d Deps, st *stateBuilder) {
	g := api.Group("/display", middleware.NoStore(), middleware.RequireDisplay(d.Access),
		middleware.RateLimit(d.Limiter, middleware.ByPrincipal("state"), 20, 20))
	reg.add(g, http.MethodGet, "/state", AuthDisplay, func(c *gin.Context) {
		state, err := st.display(c.Request.Context(), middleware.DisplayFrom(c))
		if err != nil {
			Fail(c, err)
			return
		}
		Respond(c, http.StatusOK, state)
	})
}
