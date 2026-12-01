package controllers_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// leakCoverage PC §5.3 L8 tablosu: /api/v1/play/* ve /api/v1/display/* altındaki her GET rotası
// burada bir sızıntı testine bağlanır. Yeni bir GET ucu eklendiğinde bu tabloya girmeden test kırılır
// (sızıntı kararı zorunlu olur). SSE akışları veri taşımaz; L5 (SSE sızıntı testi) kapsar.
var leakCoverage = map[string]string{
	"/api/v1/play/state":    "TestLeakAllowlistAndValues (L1–L4), TestLeakErrorBodies (L6)",
	"/api/v1/display/state": "TestLeakAllowlistAndValues (L1–L4), TestLeakErrorBodies (L6)",
}

// sseCoverage SSE uçları (PC §7.2): L5 SSE ajanının testindedir; kayıtlı değilse de sorun değil.
var sseCoverage = map[string]string{
	"/api/v1/play/events":    "L5 (SSE)",
	"/api/v1/display/events": "L5 (SSE)",
}

func isPublicSurface(path string) bool {
	return strings.HasPrefix(path, "/api/v1/play/") || strings.HasPrefix(path, "/api/v1/display/")
}

func TestLeakRouteCoverage(t *testing.T) {
	w := buildRich(t, worldCfg{})
	require.NotEmpty(t, w.routes)

	registered := map[string]bool{}
	for _, ri := range w.routes {
		registered[ri.Method+" "+ri.Path] = true
		if ri.Method != http.MethodGet || !isPublicSurface(ri.Path) {
			continue
		}
		_, leak := leakCoverage[ri.Path]
		_, sse := sseCoverage[ri.Path]
		assert.True(t, leak || sse, "GET %s için sızıntı testi yok: leakCoverage tablosuna ekleyip L1 izin listesini tanımlayın", ri.Path)
	}
	// Tablodaki her (SSE dışı) uç gerçekten kayıtlı olmalı: bayat giriş testi boşa çıkarır.
	for path := range leakCoverage {
		assert.True(t, registered["GET "+path], "leakCoverage'daki %s kayıtlı değil", path)
	}
	// Registrar'ı atlayan bir rota (doğrudan gin'e kayıt) da L8'den kaçamaz: gin'in rota listesi
	// registrar listesinin alt kümesi olmalı.
	for _, gr := range w.r.Routes() {
		assert.True(t, registered[gr.Method+" "+gr.Path], "rota registrar dışında kayıtlı: %s %s", gr.Method, gr.Path)
		if gr.Method == http.MethodGet && isPublicSurface(gr.Path) {
			_, leak := leakCoverage[gr.Path]
			_, sse := sseCoverage[gr.Path]
			assert.True(t, leak || sse, "GET %s için sızıntı testi yok", gr.Path)
		}
	}
	// Play/display altındaki her GET ucu kimlik ister ve no-store döner (kimliksiz istekte bile).
	for _, ri := range w.routes {
		if ri.Method != http.MethodGet || !isPublicSurface(ri.Path) {
			continue
		}
		if _, sse := sseCoverage[ri.Path]; sse {
			continue
		}
		rec := w.call(http.MethodGet, strings.TrimPrefix(ri.Path, "/api/v1"), "", nil)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, ri.Path)
		assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"), ri.Path)
	}
}
