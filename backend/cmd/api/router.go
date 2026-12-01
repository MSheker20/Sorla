package main

import (
	"fmt"
	"net/http"

	"github.com/MSheker20/Sorla/backend/internal/controllers"
	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/realtime"
	"github.com/gin-gonic/gin"
)

// realtimeDeps SSE hub'ı ve iptal kancasıdır; nil ise SSE uçları kaydedilmez.
type realtimeDeps struct {
	hub      *realtime.Hub
	notifier *realtime.Notifier
}

// newRouter ara katmanları, sistem uçlarını ve (deps verilmişse) host/play/display uçlarını kurar.
// db nil olabilir (veritabanı yok); deps nil ise DB gerektiren uçlar 503 db_unavailable döner.
// Dönen RouteInfo listesi her rotanın kimlik bildirimidir.
func newRouter(db controllers.Pinger, info controllers.BuildInfo, trustedProxies []string, deps *controllers.Deps) (*gin.Engine, []controllers.RouteInfo, error) {
	return newRouterRT(db, info, trustedProxies, deps, nil)
}

// newRouterRT newRouter'a ek olarak (rt ve deps verilmişse) SSE uçlarını ve iptal kancasını kurar.
func newRouterRT(db controllers.Pinger, info controllers.BuildInfo, trustedProxies []string, deps *controllers.Deps, rt *realtimeDeps) (*gin.Engine, []controllers.RouteInfo, error) {
	r := gin.New()
	// Proxy yoksa (nil) X-Forwarded-For'a güvenilmez; yapılandırılmışsa yalnızca o ağlara.
	if err := r.SetTrustedProxies(trustedProxies); err != nil {
		return nil, nil, fmt.Errorf("set trusted proxies: %w", err)
	}
	r.Use(
		middleware.RequestID(),
		middleware.RequestLog(),
		middleware.Recovery(),
		middleware.BodyLimit(middleware.DefaultBodyLimit),
	)

	r.NoRoute(func(c *gin.Context) { controllers.RespondError(c, http.StatusNotFound, "not_found") })

	sys := controllers.NewSystemController(db, info)
	r.GET("/health", sys.Health)
	r.GET("/health/ready", sys.Ready)

	api := r.Group("/api/v1")
	api.GET("/version", sys.Version)

	var routes []controllers.RouteInfo
	if deps != nil {
		if rt != nil {
			// İptal kancası grup ara katmanıdır; rotalardan önce takılmalıdır.
			api.Use(controllers.RevocationHook(rt.notifier))
		}
		routes = controllers.Register(api, *deps)
		if deps.ServeUploads {
			controllers.RegisterUploadsDev(r, deps.Media)
		}
		if rt != nil {
			routes = append(routes, controllers.RegisterSSE(api, *deps, rt.hub)...)
		}
	} else {
		controllers.RegisterUnavailable(api)
	}
	return r, routes, nil
}
