package controllers_test

import (
	"net/http"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// PC §3.3 / §8.4: withdraw yarışmayı yalnızca readiness'ı bozarsa draft'a düşürür; içerik
// düzenlemesi yanıtı yarışmanın son durumunu `competition.status` olarak taşır. Withdraw yanıtı dar
// DTO'dur (join_code/logo yok); gerekçe ve çeken rol kalıcı yazılır.
func TestWithdrawKeepsReadyUnlessReadinessBreaks(t *testing.T) {
	s := newStudioEnv(t)
	comp, stage := s.readyComp()
	t3 := s.newTeam(comp, "C", nil)["id"].(string)
	teams := listData(t, s.do(http.MethodGet, "/stages/"+stage+"/teams", nil))
	ids := []string{}
	for _, it := range teams {
		ids = append(ids, it.(obj)["team_id"].(string))
	}
	s.ok(http.MethodPut, "/stages/"+stage+"/teams", obj{"team_ids": append(ids, t3)}, http.StatusOK)
	s.ok(http.MethodPost, "/competitions/"+comp+"/ready", nil, http.StatusOK)

	// 3 gruptan 1'i çekilir: ilk etapta 2 etkin grup kalır → readiness bozulmaz, durum ready kalır.
	rec := s.do(http.MethodPost, "/stages/"+stage+"/teams/"+t3+"/withdraw", obj{"reason": "  hasta  "})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	m := decode(t, rec)
	assert.Equal(t, "ready", m["competition"].(obj)["status"])
	assert.Equal(t, "ready", s.status(comp))
	d := m["data"].(obj)
	assert.Equal(t, "withdrawn", d["status"])
	assert.Equal(t, "hasta", d["withdraw_reason"])
	assert.Equal(t, "admin", d["withdrawn_by"])
	assert.NotEmpty(t, d["withdrawn_at"])
	for _, k := range []string{"team", "join_code", "logo_asset_id"} {
		assert.NotContains(t, d, k, "dar DTO")
	}
	assert.NotContains(t, rec.Body.String(), "join_code")
	var row models.StageTeam
	require.NoError(t, testDB.Where("stage_id = ? AND team_id = ?", stage, t3).Take(&row).Error)
	require.NotNil(t, row.WithdrawReason)
	assert.Equal(t, "hasta", *row.WithdrawReason)
	require.NotNil(t, row.WithdrawnBy)
	assert.Equal(t, "admin", *row.WithdrawnBy)
	require.NotNil(t, row.WithdrawnAt)

	// Idempotent: ilk gerekçe korunur.
	d = s.ok(http.MethodPost, "/stages/"+stage+"/teams/"+t3+"/withdraw", obj{"reason": "başka"}, http.StatusOK)
	assert.Equal(t, "hasta", d["withdraw_reason"])

	// İkinci çekilme etkin grubu 1'e indirir: readiness bozulur → draft.
	rec = s.do(http.MethodPost, "/stages/"+stage+"/teams/"+ids[0]+"/withdraw", obj{"reason": "ayrıldı"})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	assert.Equal(t, "draft", decode(t, rec)["competition"].(obj)["status"])
	assert.Equal(t, "draft", s.status(comp))
}

func TestContentEditResponseCarriesCompetitionStatus(t *testing.T) {
	s := newStudioEnv(t)
	comp, stage := s.readyComp()
	s.ok(http.MethodPost, "/competitions/"+comp+"/ready", nil, http.StatusOK)
	rec := s.do(http.MethodPost, "/stages/"+stage+"/questions", qBody("Soru 2", 0, 3))
	require.Equal(t, http.StatusCreated, rec.Code, rec.Body.String())
	m := decode(t, rec)
	assert.Equal(t, "draft", m["competition"].(obj)["status"], "ready → draft yanıtta açıkça görünür")
	assert.NotNil(t, m["data"].(obj)["id"])

	// Draft'taki düzenleme de durumu taşır; silme uçları dahil.
	rec = s.do(http.MethodPatch, "/stages/"+stage, obj{"title": obj{"tr": "Yeni"}})
	assert.Equal(t, "draft", decode(t, rec)["competition"].(obj)["status"])
	q := s.newQuestion(stage, "Silinecek")["id"].(string)
	rec = s.do(http.MethodDelete, "/questions/"+q, nil)
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	assert.Equal(t, "draft", decode(t, rec)["competition"].(obj)["status"])
}

func TestWithdrawByHostRecordsActor(t *testing.T) {
	s := newStudioEnv(t)
	w := s.world
	host := w.hostLogin()
	path := "/stages/" + w.stage.ID.String() + "/teams/" + w.teams[2].ID.String() + "/withdraw"
	rec := w.call(http.MethodPost, path, host, obj{"reason": "host çekti"})
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	assert.NotContains(t, rec.Body.String(), w.teams[2].JoinCode, "host yanıtında katılım kodu yok")
	d := decode(t, rec)["data"].(obj)
	assert.Equal(t, "host", d["withdrawn_by"])
	assert.Equal(t, "host çekti", d["withdraw_reason"])
}
