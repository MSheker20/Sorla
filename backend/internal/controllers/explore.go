package controllers

import (
	"net/http"
	"strconv"
	"sync"

	"github.com/MSheker20/Sorla/backend/internal/middleware"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// Bu dosya Keşfet uçlarıdır: paylaşma (sahibi), liste ve önizleme (AuthExplore), kaldırma (AuthModerator), kilit açma ve
// tamamen silme (AuthOwner).

const ctxExploreQuiz = "explore.quiz"

type exploreController struct {
	x    *services.Explore
	busy *sync.Map // registrar.busy
}

func registerExplore(g *gin.RouterGroup, reg *registrar, d Deps, lim gin.HandlerFunc) {
	if d.Studio == nil || d.Accounts == nil {
		return
	}
	e := &exploreController{x: services.NewExplore(d.Studio, d.Accounts, d.Media), busy: &reg.busy}
	reg.visible = e.requireVisible
	reg.add(g, http.MethodPut, "/quizzes/:id/sharing", AuthAdmin, lim, e.setSharing)

	x := g.Group("/explore", lim, e.requireExplore)
	reg.add(x, http.MethodGet, "/quizzes", AuthExplore, e.list)
	reg.add(x, http.MethodGet, "/quizzes/:id", AuthExplore, e.preview)
	reg.add(x, http.MethodGet, "/quizzes/:id/answers", AuthExplore, e.answers)
	reg.add(x, http.MethodPost, copyPath, AuthExplore, middleware.RateLimit(d.Limiter, middleware.ByPrincipal("copy"), 10.0/60.0, 10), e.copyQuiz)
	reg.add(x, http.MethodPost, "/quizzes/:id/reports", AuthExplore, middleware.RateLimit(d.Limiter, middleware.ByPrincipal("report"), 10.0/60.0, 10), e.report)

	m := g.Group("/moderation", middleware.RequireModerator(), lim)
	reg.add(m, http.MethodPost, "/quizzes/:id/remove", AuthModerator, e.remove)
	reg.add(m, http.MethodGet, "/reports", AuthModerator, e.reports)
	reg.add(m, http.MethodPost, "/quizzes/:id/dismiss-reports", AuthModerator, e.dismissReports)
	reg.add(m, http.MethodPost, "/quizzes/:id/suspend-sharing", AuthModerator, e.suspendSharing)

	o := g.Group("/admin", middleware.RequirePlatformOwner(), lim)
	reg.add(o, http.MethodGet, "/explore/removed", AuthOwner, e.removed)
	reg.add(o, http.MethodGet, "/quizzes/:id", AuthOwner, e.locked)
	reg.add(o, http.MethodPost, "/quizzes/:id/unlock", AuthOwner, e.unlock)
	reg.add(o, http.MethodDelete, "/quizzes/:id", AuthOwner, e.deleteQuiz)
}

// requireExplore geçerli explore yetkisi ister.
func (e *exploreController) requireExplore(c *gin.Context) {
	if err := e.x.CanExplore(c.Request.Context(), middleware.AdminFrom(c).UserID); err != nil {
		Fail(c, err)
		c.Abort()
	}
}

// requireVisible görünürlük kuralına uymayan quiz'i 404 yapar; registrar :id'li her AuthExplore rotasına ekler.
func (e *exploreController) requireVisible(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		c.Abort()
		return
	}
	row, err := e.x.Visible(c.Request.Context(), id)
	if err != nil {
		Fail(c, err)
		c.Abort()
		return
	}
	c.Set(ctxExploreQuiz, row)
}

func exploreQuiz(c *gin.Context) *repository.ExploreRow {
	v, _ := c.Get(ctxExploreQuiz)
	row, _ := v.(*repository.ExploreRow)
	return row
}

// queryLimit ?limit= değeridir; verilmemişse 0 (varsayılan).
func queryLimit(c *gin.Context) (int, bool) {
	v := c.Query("limit")
	if v == "" {
		return 0, true
	}
	n, err := strconv.Atoi(v)
	if err != nil || n < 1 {
		invalid(c)
		return 0, false
	}
	return n, true
}

func nextCursor(c string) any {
	if c == "" {
		return nil
	}
	return c
}

func (e *exploreController) setSharing(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.SharingInput
	if !bindJSON(c, &body, false) {
		return
	}
	q, err := e.x.SetSharing(c.Request.Context(), id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toSharingDTO(q.Row, q.ShareAllowed))
}

func (e *exploreController) list(c *gin.Context) {
	limit, ok := queryLimit(c)
	if !ok {
		return
	}
	page, err := e.x.List(c.Request.Context(), services.ExploreQuery{Search: c.Query("q"), Category: c.Query("category"), Audience: c.Query("audience"),
		Locale: c.Query("locale"), Sort: c.Query("sort"), Cursor: c.Query("cursor"), Limit: limit})
	if err != nil {
		Fail(c, err)
		return
	}
	items := make([]exploreCardDTO, len(page.Items))
	for i, card := range page.Items {
		items[i] = toExploreCardDTO(card, middleware.AdminFrom(c).UserID)
	}
	Respond(c, http.StatusOK, gin.H{"items": items, "next_cursor": nextCursor(page.NextCursor)})
}

func (e *exploreController) preview(c *gin.Context) {
	p, err := e.x.Preview(c.Request.Context(), middleware.AdminFrom(c).UserID, *exploreQuiz(c))
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toExplorePreviewDTO(p, middleware.AdminFrom(c).UserID))
}

func (e *exploreController) answers(c *gin.Context) {
	as, err := e.x.Answers(c.Request.Context(), exploreQuiz(c).ID)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, toExploreAnswerDTOs(as))
}

func (e *exploreController) copyQuiz(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.CopyInput
	if !bindJSON(c, &body, false) {
		return
	}
	account := middleware.AdminFrom(c).UserID
	if _, running := e.busy.LoadOrStore(account, struct{}{}); running {
		middleware.RespondRateLimited(c, restoreRetryAfter)
		return
	}
	defer e.busy.Delete(account)
	res, replay, err := e.x.Copy(c.Request.Context(), account, id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	status := http.StatusCreated
	if replay {
		status = http.StatusOK
	}
	Respond(c, status, gin.H{"quiz_id": res.ResultQuizID, "question_count": res.QuestionCount, "missing_media": res.MissingMedia, "theme_reset": res.ThemeReset})
}

func (e *exploreController) report(c *gin.Context) {
	var body services.Removal
	if !bindJSON(c, &body, false) {
		return
	}
	created, err := e.x.Report(c.Request.Context(), middleware.AdminFrom(c).UserID, exploreQuiz(c).ID, body)
	if err != nil {
		Fail(c, err)
		return
	}
	status := http.StatusOK
	if created {
		status = http.StatusCreated
	}
	Respond(c, status, gin.H{})
}

func (e *exploreController) reports(c *gin.Context) {
	limit, ok := queryLimit(c)
	if !ok {
		return
	}
	page, err := e.x.Reports(c.Request.Context(), c.Query("status"), limit, c.Query("cursor"))
	if err != nil {
		Fail(c, err)
		return
	}
	items := make([]reportedQuizDTO, len(page.Items))
	for i, q := range page.Items {
		items[i] = toReportedQuizDTO(q, middleware.AdminFrom(c).UserID, middleware.AdminFrom(c).PlatformOwner)
	}
	Respond(c, http.StatusOK, gin.H{"items": items, "next_cursor": nextCursor(page.NextCursor)})
}

func (e *exploreController) dismissReports(c *gin.Context) {
	e.act(c, func(by, id uuid.UUID) error { return e.x.DismissReports(c.Request.Context(), by, id) })
}

func (e *exploreController) suspendSharing(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	var body services.SuspensionInput
	if !bindJSON(c, &body, false) {
		return
	}
	until, err := e.x.SuspendSharing(c.Request.Context(), middleware.AdminFrom(c).UserID, id, body)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{"expires_at": until})
}

func (e *exploreController) remove(c *gin.Context) {
	var body services.Removal
	if !bindJSON(c, &body, false) {
		return
	}
	e.act(c, func(by, id uuid.UUID) error { return e.x.Remove(c.Request.Context(), by, id, body) })
}

func (e *exploreController) unlock(c *gin.Context) {
	e.act(c, func(by, id uuid.UUID) error { return e.x.Unlock(c.Request.Context(), by, id) })
}

func (e *exploreController) deleteQuiz(c *gin.Context) {
	var body struct {
		ConfirmTitle string `json:"confirm_title"`
		services.Removal
	}
	if !bindJSON(c, &body, false) {
		return
	}
	e.act(c, func(by, id uuid.UUID) error {
		return e.x.Delete(c.Request.Context(), by, id, body.ConfirmTitle, body.Removal)
	})
}

// act yoldaki quiz üzerinde işlemi çalıştırır ve boş yanıt döner.
func (e *exploreController) act(c *gin.Context, do func(by, id uuid.UUID) error) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	if err := do(middleware.AdminFrom(c).UserID, id); err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, gin.H{})
}

func (e *exploreController) removed(c *gin.Context) {
	limit, ok := queryLimit(c)
	if !ok {
		return
	}
	page, err := e.x.Removed(c.Request.Context(), limit, c.Query("cursor"))
	if err != nil {
		Fail(c, err)
		return
	}
	items := make([]gin.H, len(page.Items))
	for i, q := range page.Items {
		items[i] = gin.H{"quiz_id": q.ID, "title": q.Title, "default_locale": q.DefaultLocale,
			"confirm_title": services.ConfirmTitle(q.Title, q.DefaultLocale), "account_name": q.AccountName, "removed_at": q.RemovedAt.UTC(),
			"removed_by_name": q.RemovedByName, "reason": q.RemovedReason, "note": q.RemovedNote}
	}
	Respond(c, http.StatusOK, gin.H{"items": items, "next_cursor": nextCursor(page.NextCursor)})
}

// locked kilitli quiz'in önizlemesi ve cevaplarıdır.
func (e *exploreController) locked(c *gin.Context) {
	id, ok := pathUUID(c, "id")
	if !ok {
		return
	}
	ctx := c.Request.Context()
	row, err := e.x.Locked(ctx, id)
	if err != nil {
		Fail(c, err)
		return
	}
	p, err := e.x.Preview(ctx, middleware.AdminFrom(c).UserID, *row)
	if err != nil {
		Fail(c, err)
		return
	}
	as, err := e.x.Answers(ctx, id)
	if err != nil {
		Fail(c, err)
		return
	}
	Respond(c, http.StatusOK, lockedQuizDTO{toExplorePreviewDTO(p, middleware.AdminFrom(c).UserID), toExploreAnswerDTOs(as)})
}
