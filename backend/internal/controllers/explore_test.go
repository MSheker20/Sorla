package controllers_test

import (
	"encoding/json"
	"maps"
	"net/http"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/controllers"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// exploreEnv paylaşan, bakan, moderatör ve site sahibi hesaplarıyla Keşfet uçlarını dener. Quiz bütün alanları dolu,
// sızmaması gereken her değer "GIZLI" ile işaretlidir; GIZLI-CEVAP yalnız cevaplar ucunda serbesttir.
type exploreEnv struct {
	*tenantEnv
	sharer, mod, boss          models.User
	tokS, tokM, tokO           string
	quiz                       models.Quiz
	mcq, numeric, versus       models.Question
	correct                    uuid.UUID
	private, system            models.Theme
	shareBody                  obj
	path, moderation, adminURL string
}

func newExploreEnv(t *testing.T) *exploreEnv {
	t.Helper()
	e := &exploreEnv{tenantEnv: newTenantEnv(t), shareBody: obj{"visibility": "public", "category": "history", "audience": "everyone"}}
	login := func(u models.User) string {
		res, err := e.auth.Login(t.Context(), u.Email, adminPass)
		require.NoError(t, err)
		return res.Token
	}
	e.sharer = makeAdmin(t, uniqueEmail("gizli-paylasan"), adminPass)
	e.mod = makeAdmin(t, uniqueEmail("gizli-moderator"), adminPass)
	e.boss = makeOwner(t)
	for u, name := range map[*models.User]string{&e.sharer: "Atatürk Lisesi " + randHex(4), &e.mod: "GIZLI-MODERATOR", &e.boss: "GIZLI-SAHIP"} {
		u.Name = name
		require.NoError(t, testDB.Model(u).Update("name", name).Error)
	}
	require.NoError(t, testDB.Model(&e.mod).Update("duty", "moderator").Error)
	e.tokS, e.tokM, e.tokO = login(e.sharer), login(e.mod), login(e.boss)
	e.quiz = e.fullQuiz(e.sharer.ID)
	e.path, e.moderation, e.adminURL = "/explore/quizzes/"+e.quiz.ID.String(), "/moderation/quizzes/"+e.quiz.ID.String(), "/admin/quizzes/"+e.quiz.ID.String()
	return e
}

func (e *exploreEnv) media(owner uuid.UUID, kind string) *uuid.UUID {
	e.t.Helper()
	id, _ := e.newMedia(kind, "GIZLI-dosya")
	require.NoError(e.t, testDB.Exec(`UPDATE media_assets SET owner_id = ?, label = 'GIZLI-etiket', storage_key = storage_key || CASE kind WHEN 'audio' THEN '.mp3' ELSE '.png' END WHERE id = ?`, owner, id).Error)
	var keys []string
	require.NoError(e.t, testDB.Raw(`SELECT storage_key FROM media_assets WHERE id = ?`, id).Scan(&keys).Error)
	require.NoError(e.t, e.files.Write(keys[0], []byte("x")))
	return &id
}

func (e *exploreEnv) fullQuiz(owner uuid.UUID) models.Quiz {
	e.t.Helper()
	lt := func(s string) models.LocalizedText { return models.LocalizedText{"tr": s, "en": s + " EN"} }
	e.private = models.Theme{OwnerID: &owner, Name: "GIZLI-tema " + randHex(6), Colors: models.JSON(`{"bg":"#000000"}`), FontFamily: "system"}
	e.system = models.Theme{Name: "Sistem " + randHex(6), Colors: models.JSON(`{"bg":"#000000"}`), FontFamily: "system"}
	e.create(&e.private)
	e.create(&e.system)
	q := models.Quiz{OwnerID: owner, Title: lt("Tarih 100%_ " + randHex(6)), Description: lt("Açıklama"), ContentLocales: models.StringArray{"tr", "en"}, DefaultLocale: "tr",
		AnswerMode: models.ModePlayers, PlayersEnabled: true, ThemeID: &e.private.ID, CoverAssetID: e.media(owner, "image")}
	e.create(&q)
	video, n := "dQw4w9WgXcQ", 3
	e.mcq = models.Question{QuizID: q.ID, Type: "multiple_choice", Position: 0, Text: lt("Soru"), Passage: lt("Pasaj"), Explanation: lt("GIZLI-CEVAP açıklama"),
		TimeLimitSec: 20, Points: 10, ImageAssetID: e.media(owner, "image"), AudioAssetID: e.media(owner, "audio"), AudioStartSec: &n, ThemeID: &e.system.ID}
	value := 1923.5
	e.numeric = models.Question{QuizID: q.ID, Type: "numeric", Position: 1, Text: lt("Kaç?"), CorrectValue: &value, TimeLimitSec: 20, Points: 10, VideoID: &video, VideoStartSec: &n, ThemeID: &e.private.ID}
	e.versus = models.Question{QuizID: q.ID, Type: "versus", Position: 2, Text: lt("O mu bu mu"), TimeLimitSec: 20}
	for _, x := range []*models.Question{&e.mcq, &e.numeric, &e.versus} {
		e.create(x)
	}
	for i := range 3 {
		o := models.Option{QuestionID: e.mcq.ID, Position: int16(i), Text: lt("Şık"), IsCorrect: i == 1, AudioAssetID: e.media(owner, "audio")}
		e.create(&o)
		if i == 1 {
			e.correct = o.ID
		}
		e.create(&models.QuestionEntry{QuestionID: e.versus.ID, EntryContent: models.EntryContent{Position: int16(i), Text: lt("Giriş"), ImageAssetID: e.media(owner, "image")}})
	}
	e.create(&models.QuizSlide{QuizID: q.ID, AfterQuestionID: &e.mcq.ID, SlideContent: models.SlideContent{Title: lt("Slayt"), ImageAssetID: e.media(owner, "image"), ThemeID: &e.private.ID}})
	e.create(&models.QuizSlide{QuizID: q.ID, SlideContent: models.SlideContent{VideoID: &video, ThemeID: &e.system.ID}})
	return q
}

func (e *exploreEnv) share() obj {
	e.t.Helper()
	return data(e.t, e.do(http.MethodPut, "/quizzes/"+e.quiz.ID.String()+"/sharing", e.tokS, e.shareBody), http.StatusOK)
}

// find paylaşanın quizlerini hesap adıyla arar: veritabanı testler arasında ortaktır.
func (e *exploreEnv) find(tok, query string) obj {
	e.t.Helper()
	return data(e.t, e.do(http.MethodGet, "/explore/quizzes?q="+url.QueryEscape(e.sharer.Name)+query, tok, nil), http.StatusOK)
}

func TestExploreSharingAndLists(t *testing.T) {
	e := newExploreEnv(t)
	sharing := func() obj {
		t.Helper()
		one := data(t, e.do(http.MethodGet, "/quizzes/"+e.quiz.ID.String(), e.tokS, nil), http.StatusOK)["sharing"].(obj)
		list := data(t, e.do(http.MethodGet, "/quizzes", e.tokS, nil), http.StatusOK)["items"].([]any)
		require.Len(t, list, 1)
		assert.Equal(t, one, list[0].(obj)["sharing"])
		return one
	}
	assert.Equal(t, obj{"status": "private", "category": nil, "audience": nil, "shared_at": nil, "copy_count": 0.0, "removed_at": nil,
		"removed_reason": nil, "removed_note": nil}, sharing())
	assert.Empty(t, e.find(e.tokB, "")["items"])
	assert.Equal(t, e.share(), sharing())
	assert.Equal(t, "public", sharing()["status"])

	items := e.find(e.tokB, "&category=history&audience=everyone&locale=en&sort=most_added")["items"].([]any)
	require.Len(t, items, 1)
	card := items[0].(obj)
	assert.Equal(t, []any{false, e.sharer.Name, nil, 3.0}, []any{card["mine"], card["account_name"], card["theme_id"], card["question_count"]})
	assert.Equal(t, true, e.find(e.tokS, "")["items"].([]any)[0].(obj)["mine"])
	assert.Empty(t, e.find(e.tokB, "&category=art")["items"])
	title := func(q string) int {
		return len(data(t, e.do(http.MethodGet, "/explore/quizzes?q="+url.QueryEscape(q), e.tokB, nil), http.StatusOK)["items"].([]any))
	}
	assert.Equal(t, 1, title(strings.ToUpper(e.quiz.Title["en"])), "başlığın her dilinde, harf duyarsız")
	assert.Zero(t, title("Tarih 100__ "+e.quiz.Title["tr"][12:]), "_ joker değildir")

	for _, q := range []string{"category=x", "audience=x", "locale=de", "sort=x", "limit=0", "limit=201", "limit=a", "cursor=x", "q=" + strings.Repeat("a", 101), "q=%00", "q=%ff"} {
		errCode(t, e.do(http.MethodGet, "/explore/quizzes?"+q, e.tokB, nil), http.StatusBadRequest, "validation_failed")
	}

	// Yetki kapalıyken sahibi "hidden" görür, başkası hiç görmez.
	require.NoError(t, testDB.Model(&e.sharer).Update("plan", "limited").Error)
	assert.Equal(t, "hidden", sharing()["status"])
	assert.Empty(t, e.find(e.tokB, "")["items"])
	errCode(t, e.do(http.MethodPut, "/quizzes/"+e.quiz.ID.String()+"/sharing", e.tokS, e.shareBody), http.StatusForbidden, "capability_disabled")
}

// Sayfalama iki sıralamada da her quizi bir kez verir; başka sıralamanın imleci reddedilir.
func TestExplorePaging(t *testing.T) {
	e := newExploreEnv(t)
	want := map[string]bool{}
	for i := range 5 {
		q := models.Quiz{OwnerID: e.sharer.ID, Title: models.LocalizedText{"tr": "Sayfa"}, ContentLocales: models.StringArray{"tr"}, DefaultLocale: "tr", AnswerMode: models.ModePlayers}
		at := time.Now().UTC().Add(-time.Duration(i/2) * time.Hour).Truncate(time.Microsecond) // çiftler aynı anda
		cat, aud := "art", "adult"
		q.Visibility, q.Category, q.Audience, q.SharedAt = "public", &cat, &aud, &at
		e.create(&q)
		want[q.ID.String()] = true
		for range i % 3 {
			e.create(&models.QuizCopy{SourceQuizID: q.ID, AccountID: makeAdmin(t, uniqueEmail("kopya"), adminPass).ID, RequestID: uuid.New(), ResultQuizID: uuid.New()})
		}
	}
	for _, sort := range []string{"recent", "most_added"} {
		seen, cursor, last := map[string]bool{}, "", 1e9
		for range 4 {
			page := e.find(e.tokB, "&limit=2&sort="+sort+"&cursor="+cursor)
			for _, it := range page["items"].([]any) {
				card := it.(obj)
				assert.False(t, seen[card["id"].(string)], sort)
				seen[card["id"].(string)] = true
				if sort == "most_added" {
					assert.LessOrEqual(t, card["copy_count"].(float64), last)
					last = card["copy_count"].(float64)
				}
			}
			if page["next_cursor"] == nil {
				break
			}
			cursor = page["next_cursor"].(string)
		}
		assert.Equal(t, want, seen, sort)
		other := map[string]string{"recent": "most_added", "most_added": "recent"}[sort]
		errCode(t, e.do(http.MethodGet, "/explore/quizzes?sort="+other+"&cursor="+cursor, e.tokB, nil), http.StatusBadRequest, "validation_failed")
	}
}

// allowed yanıtın anahtarlarını izin listesiyle birebir karşılaştırır.
func (e *exploreEnv) allowed(name string, body any) {
	e.t.Helper()
	raw, err := os.ReadFile("testdata/explore_allowlist.json")
	require.NoError(e.t, err)
	var allow map[string][]string
	require.NoError(e.t, json.Unmarshal(raw, &allow))
	got, want := map[string]bool{}, map[string]bool{}
	keyPaths(body, "", got)
	key, own := strings.CutSuffix(name, "_own") // kendi quizinin önizlemesi: eklenecek medya boştur
	for _, k := range allow[key] {
		want[k] = !own || !strings.HasPrefix(k, "added_media[]")
	}
	maps.DeleteFunc(want, func(_ string, keep bool) bool { return !keep })
	assert.Equal(e.t, want, got, name)
}

// exploreLeak yanıtın anahtarlarını izin listesiyle birebir karşılaştırır ve gizli değer arar.
func (e *exploreEnv) exploreLeak(name, body string, answers bool) {
	e.t.Helper()
	var env struct{ Data any }
	require.NoError(e.t, json.Unmarshal([]byte(body), &env))
	e.allowed(name, env.Data)
	secrets := []string{"GIZLI-dosya", "GIZLI-etiket", "GIZLI-tema", "GIZLI-MODERATOR", "GIZLI-SAHIP", e.private.ID.String(), e.sharer.ID.String(),
		e.mod.ID.String(), e.boss.ID.String(), "@"}
	if !answers {
		secrets = append(secrets, "GIZLI-CEVAP", "1923.5", "correct")
	}
	for _, s := range secrets {
		assert.NotContains(e.t, body, s, name)
	}
}

func TestExploreLeak(t *testing.T) {
	e := newExploreEnv(t)
	e.exploreLeak("sharing", e.do(http.MethodPut, "/quizzes/"+e.quiz.ID.String()+"/sharing", e.tokS, e.shareBody).Body.String(), false)
	get := func(path, tok string) string {
		rec := e.do(http.MethodGet, path, tok, nil)
		require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
		return rec.Body.String()
	}
	for _, tok := range []string{e.tokB, e.tokS, e.tokM, e.tokO} {
		e.exploreLeak("list", get("/explore/quizzes?q="+url.QueryEscape(e.sharer.Name), tok), false)
		e.exploreLeak(map[bool]string{true: "preview_own", false: "preview"}[tok == e.tokS], get(e.path, tok), false)
		e.exploreLeak("answers", get(e.path+"/answers", tok), true)
	}
	p := data(t, e.do(http.MethodGet, e.path, e.tokB, nil), http.StatusOK)
	qs := p["questions"].([]any)
	assert.Equal(t, []any{e.system.ID.String(), nil, nil}, []any{qs[0].(obj)["theme_id"], qs[1].(obj)["theme_id"], qs[2].(obj)["theme_id"]})
	assert.NotNil(t, qs[0].(obj)["image_url"])
	assert.Equal(t, []any{10.0, true}, []any{p["media_bytes"], p["has_custom_theme"]}, "kapak, görsel, ses, 3 şık sesi, 3 giriş, slayt")
	require.Len(t, p["added_media"], 10)
	assert.Equal(t, 0.0, data(t, e.do(http.MethodGet, e.path, e.tokS, nil), http.StatusOK)["media_bytes"], "sahibinde hepsi var")
	answers := listData(t, e.do(http.MethodGet, e.path+"/answers", e.tokB, nil))
	require.Len(t, answers, 2, "versus listede yoktur")
	assert.Equal(t, []any{e.correct.String()}, answers[0].(obj)["correct_option_ids"])
	assert.Equal(t, 1923.5, answers[1].(obj)["correct_value"])

	// Kaldırılınca sahibi sebebi görür, kaldıranı görmez; site sahibinin görünümü cevapları da taşır.
	data(t, e.do(http.MethodPost, e.moderation+"/remove", e.tokM, obj{"reason": "spam", "note": "Açıklama"}), http.StatusOK)
	rec := e.do(http.MethodGet, "/quizzes/"+e.quiz.ID.String(), e.tokS, nil)
	assert.NotContains(t, rec.Body.String(), "GIZLI-MODERATOR")
	assert.NotContains(t, rec.Body.String(), e.mod.ID.String())
	assert.Equal(t, "removed", data(t, rec, http.StatusOK)["sharing"].(obj)["status"])
	bell := e.do(http.MethodGet, "/me/notifications", e.tokS, nil)
	e.exploreLeak("notification", bell.Body.String(), false)
	e.exploreLeak("locked", get(e.adminURL, e.tokO), true)
	rec = e.do(http.MethodGet, "/admin/explore/removed?limit=1", e.tokO, nil)
	removed := data(t, rec, http.StatusOK)["items"].([]any)[0].(obj)
	var keys struct{ Data any }
	require.NoError(t, json.Unmarshal(rec.Body.Bytes(), &keys))
	e.allowed("removed", keys.Data)
	assert.Equal(t, []any{"tr", e.quiz.Title["tr"]}, []any{removed["default_locale"], removed["confirm_title"]})
	assert.Equal(t, []any{e.quiz.ID.String(), "GIZLI-MODERATOR", "spam", "Açıklama", e.sharer.Name},
		[]any{removed["quiz_id"], removed["removed_by_name"], removed["reason"], removed["note"], removed["account_name"]})
}

// Görünmeyen quiz her Keşfet ucunda, neden görünmediği belli olmadan aynı 404'ü alır; yeni uç taramaya kendiliğinden girer.
func TestExploreInvisibleIsNotFound(t *testing.T) {
	e := newExploreEnv(t)
	check := func(why string, id string) {
		t.Helper()
		n := 0
		for _, ri := range e.routes {
			if ri.Auth != controllers.AuthExplore || !strings.Contains(ri.Path, ":id") {
				continue
			}
			path := strings.Replace(strings.TrimPrefix(ri.Path, "/api/v1"), ":id", id, 1)
			for _, tok := range []string{e.tokB, e.tokS, e.tokO} {
				rec := e.do(ri.Method, path, tok, exploreBody(ri.Path))
				assert.Equal(t, http.StatusNotFound, rec.Code, why+" "+ri.Path+rec.Body.String())
				assert.JSONEq(t, `{"success":false,"error":"not_found"}`, rec.Body.String())
			}
			n++
		}
		require.GreaterOrEqual(t, n, 4)
	}
	id := e.quiz.ID.String()
	check("hiç yok", uuid.NewString())
	check("bozuk kimlik", "x")
	check("özel", id)
	e.share()
	require.Equal(t, http.StatusOK, e.do(http.MethodGet, e.path, e.tokB, nil).Code)
	require.NoError(t, testDB.Model(&e.sharer).Update("plan", "limited").Error)
	check("gizli", id)
	require.NoError(t, testDB.Model(&e.sharer).Update("plan", "standard").Error)
	data(t, e.do(http.MethodPost, e.moderation+"/remove", e.tokM, obj{"reason": "spam"}), http.StatusOK)
	check("kaldırılmış", id)
}

// exploreBody uç için geçerli bir gövdedir: 404 doğrulama hatasının arkasına saklanmasın.
func exploreBody(path string) any {
	if strings.HasSuffix(path, "/copy") {
		return obj{"request_id": uuid.NewString()}
	}
	return obj{"reason": "spam"}
}

func TestExploreRoles(t *testing.T) {
	e := newExploreEnv(t)
	e.share()
	remove := obj{"reason": "spam"}
	del := obj{"confirm_title": e.quiz.Title["tr"], "reason": "spam"}

	// Keşfet yetkisi kapalı hesap (site sahibi de olsa) 403 alır.
	require.NoError(t, testDB.Exec(`INSERT INTO account_overrides (user_id, capability, value, created_by) VALUES (?, 'explore', 0, ?)`, e.userB.ID, e.boss.ID).Error)
	for _, p := range []string{"/explore/quizzes", e.path, e.path + "/answers"} {
		errCode(t, e.do(http.MethodGet, p, e.tokB, nil), http.StatusForbidden, "capability_disabled")
	}
	// Sıradan hesap moderatör uçlarını, moderatör site sahibinin uçlarını göremez.
	for _, tok := range []string{e.tokB, e.tokS} {
		errCode(t, e.do(http.MethodGet, "/moderation/reports", tok, nil), http.StatusNotFound, "not_found")
		errCode(t, e.do(http.MethodPost, e.moderation+"/dismiss-reports", tok, nil), http.StatusNotFound, "not_found")
		errCode(t, e.do(http.MethodPost, e.moderation+"/suspend-sharing", tok, obj{"days": 7}), http.StatusNotFound, "not_found")
		errCode(t, e.do(http.MethodPost, e.moderation+"/remove", tok, remove), http.StatusNotFound, "not_found")
	}
	for _, tok := range []string{e.tokS, e.tokM} {
		errCode(t, e.do(http.MethodGet, "/admin/explore/removed", tok, nil), http.StatusNotFound, "not_found")
		errCode(t, e.do(http.MethodGet, e.adminURL, tok, nil), http.StatusNotFound, "not_found")
		errCode(t, e.do(http.MethodPost, e.adminURL+"/unlock", tok, nil), http.StatusNotFound, "not_found")
		errCode(t, e.do(http.MethodDelete, e.adminURL, tok, del), http.StatusNotFound, "not_found")
	}
	errCode(t, e.do(http.MethodGet, e.adminURL, e.tokO, nil), http.StatusNotFound, "not_found") // kilitli değil
	errCode(t, e.do(http.MethodPost, e.moderation+"/remove", e.tokM, obj{"reason": "x"}), http.StatusBadRequest, "validation_failed")
	errCode(t, e.do(http.MethodPost, e.moderation+"/remove", e.tokM, obj{"reason": "spam", "note": strings.Repeat("ş", 301)}), http.StatusBadRequest, "validation_failed")

	data(t, e.do(http.MethodPost, e.moderation+"/remove", e.tokM, remove), http.StatusOK)
	errCode(t, e.do(http.MethodPut, "/quizzes/"+e.quiz.ID.String()+"/sharing", e.tokS, e.shareBody), http.StatusConflict, "quiz_share_locked")
	data(t, e.do(http.MethodPost, e.adminURL+"/unlock", e.tokO, nil), http.StatusOK)
	errCode(t, e.do(http.MethodDelete, e.adminURL, e.tokO, del), http.StatusNotFound, "not_found") // artık özel
	e.share()

	// Silme engelleri sahibinin oyun kimliğini ve yarışma başlığını vermez.
	game := models.Game{QuizID: &e.quiz.ID, JoinMode: models.JoinOpen, Status: models.GameOpen, Title: e.quiz.Title, ContentLocales: e.quiz.ContentLocales, DefaultLocale: "tr", AnswerMode: models.ModePlayers, StartedAt: time.Now()}
	pin, err := services.GeneratePIN()
	require.NoError(t, err)
	game.PIN = &pin
	e.create(&game)
	assert.JSONEq(t, `{"success":false,"error":"game_open"}`, e.do(http.MethodDelete, e.adminURL, e.tokO, del).Body.String())
	require.NoError(t, testDB.Delete(&game).Error)
	comp := models.Competition{OwnerID: e.sharer.ID, Title: models.LocalizedText{"tr": "GIZLI-yarışma"}, ContentLocales: e.quiz.ContentLocales, DefaultLocale: "tr", AnswerMode: models.ModePlayers}
	e.create(&comp)
	e.create(&models.CompetitionStage{CompetitionID: comp.ID, QuizID: e.quiz.ID})
	assert.JSONEq(t, `{"success":false,"error":"quiz_in_competition"}`, e.do(http.MethodDelete, e.adminURL, e.tokO, del).Body.String())
	require.NoError(t, testDB.Exec(`DELETE FROM competition_stages WHERE competition_id = ?`, comp.ID).Error)
	errCode(t, e.do(http.MethodDelete, e.adminURL, e.tokO, obj{"confirm_title": "x", "reason": "spam"}), http.StatusBadRequest, "confirmation_mismatch")
	data(t, e.do(http.MethodDelete, e.adminURL, e.tokO, del), http.StatusOK)
	errCode(t, e.do(http.MethodGet, "/quizzes/"+e.quiz.ID.String(), e.tokS, nil), http.StatusNotFound, "not_found")
}

// Kopyalama ucu: 201, yinelemede 200 ve aynı gövde; yanıt ve sahibine giden bildirim kopyalayanı söylemez.
func TestExploreCopyEndpoint(t *testing.T) {
	e := newExploreEnv(t)
	e.share()
	path, body := e.path+"/copy", obj{"request_id": uuid.NewString()}
	errCode(t, e.do(http.MethodPost, path, e.tokB, obj{}), http.StatusBadRequest, "validation_failed")
	errCode(t, e.do(http.MethodPost, path, e.tokB, obj{"request_id": "x"}), http.StatusBadRequest, "validation_failed")
	errCode(t, e.do(http.MethodPost, path, e.tokS, body), http.StatusConflict, "own_quiz")
	rec := e.do(http.MethodPost, path, e.tokB, body)
	out := data(t, rec, http.StatusCreated)
	e.exploreLeak("copy", rec.Body.String(), false)
	assert.Equal(t, []any{3.0, true}, []any{out["question_count"], out["theme_reset"]})
	copied := e.do(http.MethodGet, "/quizzes/"+out["quiz_id"].(string), e.tokB, nil)
	assert.Equal(t, "private", data(t, copied, http.StatusOK)["sharing"].(obj)["status"])
	assert.NotContains(t, copied.Body.String(), e.private.ID.String())

	data(t, e.do(http.MethodPost, e.moderation+"/remove", e.tokM, obj{"reason": "spam"}), http.StatusOK)
	assert.Equal(t, out, data(t, e.do(http.MethodPost, path, e.tokB, body), http.StatusOK))

	bell := e.do(http.MethodGet, "/me/notifications", e.tokS, nil)
	items := data(t, bell, http.StatusOK)["items"].([]any)
	require.Len(t, items, 2)
	note := items[1].(obj)
	assert.Equal(t, "quiz_copied", note["kind"])
	assert.Equal(t, obj{"quiz_id": e.quiz.ID.String(), "quiz_title": note["data"].(obj)["quiz_title"], "count": 1.0}, note["data"])
	assert.NotContains(t, bell.Body.String(), e.userB.ID.String())
	assert.NotContains(t, bell.Body.String(), e.userB.Name)
}

// Bildirme ve moderatör uçları: bildirenin adı yalnız site sahibindedir; hiç paylaşılmamış quiz moderatöre de 404'tür.
func TestExploreReportEndpoints(t *testing.T) {
	e := newExploreEnv(t)
	require.NoError(t, testDB.Model(&e.userB).Update("name", "GIZLI-BILDIREN").Error)
	for path, body := range map[string]any{"/remove": obj{"reason": "spam"}, "/dismiss-reports": nil, "/suspend-sharing": obj{"days": 7}} {
		for _, tok := range []string{e.tokM, e.tokO} {
			errCode(t, e.do(http.MethodPost, e.moderation+path, tok, body), http.StatusNotFound, "not_found")
		}
	}
	e.share()
	body := obj{"reason": "copyright", "note": "Kapak bana ait"}
	errCode(t, e.do(http.MethodPost, e.path+"/reports", e.tokS, body), http.StatusConflict, "own_quiz")
	errCode(t, e.do(http.MethodPost, e.path+"/reports", e.tokB, obj{"reason": "x"}), http.StatusBadRequest, "validation_failed")
	assert.Empty(t, data(t, e.do(http.MethodPost, e.path+"/reports", e.tokB, body), http.StatusCreated))
	assert.Empty(t, data(t, e.do(http.MethodPost, e.path+"/reports", e.tokB, body), http.StatusOK))

	// Sahibi açık bildirimi hiçbir yerde görmez.
	assert.NotContains(t, e.do(http.MethodGet, "/quizzes/"+e.quiz.ID.String(), e.tokS, nil).Body.String(), "report")
	assert.Empty(t, data(t, e.do(http.MethodGet, "/me/notifications", e.tokS, nil), http.StatusOK)["items"])

	list := func(tok, status string) string {
		rec := e.do(http.MethodGet, "/moderation/reports?limit=1&status="+status, tok, nil)
		item := data(t, rec, http.StatusOK)["items"].([]any)[0].(obj)
		require.Equal(t, e.quiz.ID.String(), item["quiz_id"])
		return rec.Body.String()
	}
	mod, owner := list(e.tokM, "open"), list(e.tokO, "open")
	e.exploreLeak("reports", mod, false)
	e.exploreLeak("reports_owner", owner, false)
	assert.NotContains(t, mod, "GIZLI-BILDIREN")
	assert.NotContains(t, mod, "reporter")
	assert.Contains(t, owner, "GIZLI-BILDIREN")

	// Güncel ad yalnız site sahibinde, o da quiz silinebilirken; moderatör bildirim anındaki adı görmeyi sürdürür.
	first := func(tok string) obj {
		var env struct{ Data struct{ Items []obj } }
		require.NoError(t, json.Unmarshal([]byte(list(tok, "open")), &env))
		return env.Data.Items[0]
	}
	assert.Equal(t, []any{e.quiz.Title["tr"], "tr", nil}, []any{first(e.tokO)["confirm_title"], first(e.tokO)["default_locale"], first(e.tokO)["share_suspended_until"]})
	require.NoError(t, testDB.Exec(`UPDATE quizzes SET title = '{"tr":"GIZLI-YENI-AD"}' WHERE id = ?`, e.quiz.ID).Error)
	assert.Equal(t, "GIZLI-YENI-AD", first(e.tokO)["confirm_title"])
	assert.NotContains(t, list(e.tokM, "open"), "GIZLI-YENI-AD")
	require.NoError(t, testDB.Exec(`UPDATE quizzes SET visibility = 'private' WHERE id = ?`, e.quiz.ID).Error)
	for _, tok := range []string{e.tokM, e.tokO} {
		assert.NotContains(t, list(tok, "open"), "GIZLI-YENI-AD", "özel quizin adı kimseye gitmez")
	}
	require.NoError(t, testDB.Model(&models.Quiz{}).Where("id = ?", e.quiz.ID).Updates(map[string]any{"visibility": "public", "title": e.quiz.Title}).Error)
	errCode(t, e.do(http.MethodGet, "/moderation/reports?status=x", e.tokM, nil), http.StatusBadRequest, "validation_failed")

	errCode(t, e.do(http.MethodPost, e.moderation+"/suspend-sharing", e.tokM, obj{"days": 8}), http.StatusBadRequest, "validation_failed")
	rec := e.do(http.MethodPost, e.moderation+"/suspend-sharing", e.tokM, obj{"days": 30, "reason": "Üç kez aynı içerik"})
	e.exploreLeak("suspend", rec.Body.String(), false)
	for _, tok := range []string{e.tokM, e.tokO} {
		until, err := time.Parse(time.RFC3339Nano, first(tok)["share_suspended_until"].(string))
		require.NoError(t, err)
		assert.WithinDuration(t, time.Now().Add(30*24*time.Hour), until, time.Minute)
	}
	errCode(t, e.do(http.MethodPost, e.moderation+"/suspend-sharing", e.tokM, obj{"days": 7}), http.StatusConflict, "suspension_longer")
	data(t, e.do(http.MethodPost, e.moderation+"/remove", e.tokM, obj{"reason": "spam"}), http.StatusOK)
	assert.NotContains(t, list(e.tokM, "closed"), "GIZLI-MODERATOR")

	// Zil: sahibine sebep gider, yapan gitmez; bildirene sonuç gitmez.
	bell := e.do(http.MethodGet, "/me/notifications", e.tokS, nil).Body.String()
	assert.Contains(t, bell, "Üç kez aynı içerik")
	for _, s := range []string{"GIZLI", e.mod.ID.String(), e.userB.ID.String(), "@"} {
		assert.NotContains(t, bell, s)
	}
	reviewed := data(t, e.do(http.MethodGet, "/me/notifications", e.tokB, nil), http.StatusOK)["items"].([]any)
	require.Len(t, reviewed, 1)
	note := reviewed[0].(obj)
	assert.Equal(t, "report_reviewed", note["kind"])
	assert.Len(t, note["data"], 1)
	assert.Contains(t, note["data"], "quiz_title")
	require.NoError(t, testDB.Model(&e.sharer).Update("duty", "moderator").Error)
	errCode(t, e.do(http.MethodPost, e.moderation+"/suspend-sharing", e.tokM, obj{"days": 30}), http.StatusConflict, "account_is_staff")

	// Moderatör kendi quizini listede ayırt eder, bildirimlerini kapatamaz.
	mine := func(tok string) any {
		return data(t, e.do(http.MethodGet, "/moderation/reports?limit=1&status=closed", tok, nil), http.StatusOK)["items"].([]any)[0].(obj)["mine"]
	}
	assert.Equal(t, []any{true, false, false}, []any{mine(e.tokS), mine(e.tokM), mine(e.tokO)})
	errCode(t, e.do(http.MethodPost, e.moderation+"/dismiss-reports", e.tokS, nil), http.StatusConflict, "own_quiz_reports")
	data(t, e.do(http.MethodPost, e.moderation+"/dismiss-reports", e.tokM, nil), http.StatusOK)

	// İşlem kaydındaki başlık yalnız site sahibindedir.
	events := e.do(http.MethodGet, "/admin/events", e.tokO, nil)
	require.Equal(t, http.StatusOK, events.Code)
	assert.Contains(t, events.Body.String(), `"quiz_title"`)
	assert.Contains(t, events.Body.String(), e.quiz.Title["tr"])
	errCode(t, e.do(http.MethodGet, "/admin/events", e.tokM, nil), http.StatusNotFound, "not_found")
}

// Keşfet'ten demo: açan hesap oyunu yönetir; quizin sahibi ve ötekiler oyunun hiçbir ucuna erişemez, hiçbir listede görmez.
func TestExploreDemoTenancy(t *testing.T) {
	e := newExploreEnv(t)
	body := obj{"quiz_id": e.quiz.ID}
	errCode(t, e.do(http.MethodPost, "/demo", e.tokB, body), http.StatusNotFound, "not_found")
	e.share()
	rec := e.do(http.MethodPost, "/demo", e.tokB, body)
	res := data(t, rec, http.StatusCreated)
	for _, secret := range []string{"GIZLI", e.private.ID.String(), e.sharer.ID.String(), e.sharer.Email} {
		assert.NotContains(t, rec.Body.String(), secret)
	}
	game := res["game"].(obj)["id"].(string)
	var session string
	require.NoError(t, testDB.Raw(`SELECT id FROM game_sessions WHERE game_id = ?`, game).Scan(&session).Error)
	snapshot := func() string {
		var out string
		require.NoError(t, testDB.Raw(`SELECT row_to_json(g)::text || (SELECT json_agg(s ORDER BY s.id)::text FROM game_sessions s WHERE s.game_id = g.id) ||
(SELECT json_agg(h ORDER BY h.id)::text FROM host_sessions h WHERE h.game_id = g.id) FROM games g WHERE g.id = ?`, game).Scan(&out).Error)
		return out
	}
	before, n := snapshot(), 0
	for _, ri := range e.routes {
		path := strings.TrimPrefix(ri.Path, "/api/v1")
		id := map[bool]string{true: game, false: session}[strings.HasPrefix(path, "/games/:id")]
		if ri.Auth != controllers.AuthAdmin || (id == session && !strings.HasPrefix(path, "/sessions/:id")) {
			continue
		}
		url := pathParam.ReplaceAllStringFunc(strings.Replace(path, ":id", id, 1), func(string) string { return uuid.NewString() })
		for _, tok := range []string{e.tokS, e.tokM, e.tokO} {
			errCode(t, e.do(ri.Method, url, tok, obj{"confirm": "x", "title": obj{"tr": "S"}}), http.StatusNotFound, "not_found")
		}
		n++
	}
	require.GreaterOrEqual(t, n, 8, "taranan oyun ve oturum ucu")
	assert.Equal(t, before, snapshot())
	for _, tok := range []string{e.tokS, e.tokB, e.tokO} {
		assert.NotContains(t, e.do(http.MethodGet, "/games", tok, nil).Body.String(), game)
	}
	assert.NotContains(t, e.do(http.MethodGet, "/quizzes/"+e.quiz.ID.String()+"/games", e.tokS, nil).Body.String(), game)
	live := e.do(http.MethodGet, "/admin/games", e.tokO, nil)
	require.Equal(t, http.StatusOK, live.Code)
	assert.NotContains(t, live.Body.String(), game)

	rec = e.do(http.MethodGet, "/games/"+game, e.tokB, nil)
	data(t, rec, http.StatusOK)
	for _, secret := range []string{"GIZLI-dosya", "GIZLI-etiket", "GIZLI-tema", e.private.ID.String(), e.sharer.ID.String(), e.sharer.Email} {
		assert.NotContains(t, rec.Body.String(), secret)
	}
	data(t, e.do(http.MethodDelete, "/demo", e.tokS, nil), http.StatusOK)
	data(t, e.do(http.MethodGet, "/games/"+game, e.tokB, nil), http.StatusOK)
	data(t, e.do(http.MethodDelete, "/demo", e.tokB, nil), http.StatusOK)
	errCode(t, e.do(http.MethodGet, "/games/"+game, e.tokB, nil), http.StatusNotFound, "not_found")
}
