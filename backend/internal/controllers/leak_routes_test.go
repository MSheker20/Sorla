package controllers_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// leakCoverage PC §5.3 L8 tablosu: /api/v1/play/* ve /api/v1/display/* altındaki her rota (GET durum
// uçları ile katılım/PIN/bilet/cevap uçları) burada bir sızıntı testine bağlanır. Yeni bir uç
// eklendiğinde bu tabloya girmeden test kırılır (sızıntı kararı zorunlu olur). SSE akışları veri
// taşımaz; L5 (SSE sızıntı testi) kapsar.
var leakCoverage = map[string]string{
	"GET /api/v1/play/state":         "TestLeakAllowlistAndValues, TestLeakOpenMode (L1–L4, L2b), TestLeakErrorBodies (L6)",
	"GET /api/v1/display/state":      "TestLeakAllowlistAndValues, TestLeakOpenMode (L1–L4), TestLeakErrorBodies (L6)",
	"POST /api/v1/play/pin":          "TestLeakEntryBodies (L2/L2b)",
	"POST /api/v1/play/join":         "TestLeakEntryBodies (L2/L2b)",
	"POST /api/v1/play/answers":      "TestLeakEntryBodies, TestLeakAlreadyAnsweredOwnChoiceOnly, TestLeakErrorBodies (L6)",
	"POST /api/v1/play/vote":         "TestLeakVersus (L10), TestVersusHTTP",
	"POST /api/v1/play/ping":         "TestLeakEntryBodies",
	"POST /api/v1/play/rejoin":       "TestLeakEntryBodies",
	"POST /api/v1/play/rejoin/claim": "TestLeakEntryBodies",
	"DELETE /api/v1/play/session":    "TestLeakEntryBodies (L2/L2b)",
	"POST /api/v1/display/claim":     "TestLeakEntryBodies (L2)",
	"DELETE /api/v1/display/session": "TestLeakEntryBodies (L2)",
}

// sseCoverage SSE uçları (PC §7.2): L5 SSE ajanının testindedir; kayıtlı değilse de sorun değil.
var sseCoverage = map[string]string{
	"GET /api/v1/play/events":    "L5 (SSE)",
	"GET /api/v1/display/events": "L5 (SSE)",
}

func isPublicSurface(path string) bool {
	return strings.HasPrefix(path, "/api/v1/play/") || strings.HasPrefix(path, "/api/v1/display/")
}

func TestLeakRouteCoverage(t *testing.T) {
	w := buildRich(t, worldCfg{})
	require.NotEmpty(t, w.routes)

	registered := map[string]bool{}
	for _, ri := range w.routes {
		k := ri.Method + " " + ri.Path
		registered[k] = true
		if !isPublicSurface(ri.Path) {
			continue
		}
		_, leak := leakCoverage[k]
		_, sse := sseCoverage[k]
		assert.True(t, leak || sse, "%s için sızıntı testi yok: leakCoverage tablosuna ekleyip L1 izin listesini tanımlayın", k)
	}
	// Tablodaki her (SSE dışı) uç gerçekten kayıtlı olmalı: bayat giriş testi boşa çıkarır.
	for k := range leakCoverage {
		assert.True(t, registered[k], "leakCoverage'daki %s kayıtlı değil", k)
	}
	// Registrar'ı atlayan bir rota (doğrudan gin'e kayıt) da L8'den kaçamaz: gin'in rota listesi
	// registrar listesinin alt kümesi olmalı.
	for _, gr := range w.r.Routes() {
		assert.True(t, registered[gr.Method+" "+gr.Path], "rota registrar dışında kayıtlı: %s %s", gr.Method, gr.Path)
		if k := gr.Method + " " + gr.Path; isPublicSurface(gr.Path) {
			_, leak := leakCoverage[k]
			_, sse := sseCoverage[k]
			assert.True(t, leak || sse, "%s için sızıntı testi yok", k)
		}
	}
	// Play/display altındaki her GET ucu kimlik ister ve no-store döner (kimliksiz istekte bile).
	for _, ri := range w.routes {
		if ri.Method != http.MethodGet || !isPublicSurface(ri.Path) {
			continue
		}
		if _, sse := sseCoverage[ri.Method+" "+ri.Path]; sse {
			continue
		}
		rec := w.call(http.MethodGet, strings.TrimPrefix(ri.Path, "/api/v1"), "", nil)
		assert.Equal(t, http.StatusUnauthorized, rec.Code, ri.Path)
		assert.Equal(t, "no-store", rec.Header().Get("Cache-Control"), ri.Path)
	}
}
