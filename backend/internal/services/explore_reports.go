package services

import (
	"context"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya Keşfet bildirimleri ve moderatörün paylaşma kısıtlamasıdır. Bildirenin kimliği yalnız site sahibine gider;
// bildirene sonuç söylenmez.

var (
	ErrAccountIsStaff   = newErr("account_is_staff")
	ErrSuspensionLonger = newErr("suspension_longer")
	ErrOwnQuizReports   = newErr("own_quiz_reports")
)

const (
	ReportsOpen   = "open"
	ReportsClosed = "closed"

	reportsPerQuiz = 50
)

// Report görünen quiz'i bildirir. Hesabın açık bildirimi varsa ilki olduğu gibi kalır ve created=false döner.
func (x *Explore) Report(ctx context.Context, account, id uuid.UUID, in Removal) (created bool, err error) {
	if err := in.validate(); err != nil {
		return false, err
	}
	err = x.studio.store.InTx(ctx, func(r *repository.Repo) error {
		q, err := r.ShareLockQuiz(id) // kaldırma beklesin: kapatılan bildirimlerin arkasından açık bildirim kalmasın
		if err != nil {
			return mapRepoErr(err)
		}
		if _, err := r.FindVisibleQuiz(id, x.now()); err != nil {
			return mapRepoErr(err)
		}
		if q.OwnerID == account {
			return ErrOwnQuiz
		}
		created, err = r.AddQuizReport(&models.QuizReport{QuizID: id, QuizTitle: q.Title, ReporterID: account, Reason: in.Reason,
			Note: optional(in.Note), CreatedAt: x.now()})
		return err
	})
	return created, err
}

// closeReports açık bildirimleri kapatır, bildirenlere haber verir ve kapananların sayısını döner. Haber her sonuçta aynıdır.
func (x *Explore) closeReports(r *repository.Repo, by, quiz uuid.UUID, outcome string) (int, error) {
	closed, err := r.CloseQuizReports(quiz, by, outcome, x.now())
	if err != nil {
		return 0, err
	}
	for _, rep := range closed {
		if err := x.accounts.notifyChange(r, PanelActor(by), rep.ReporterID, models.NotifyReportReviewed, quizNotice{QuizTitle: rep.QuizTitle}); err != nil {
			return 0, err
		}
	}
	return len(closed), nil
}

// DismissReports açık bildirimleri quiz'e dokunmadan kapatır. Açık bildirim yoksa hiçbir şey yazmaz. Moderatör kendi quiz'inin
// bildirimlerini kapatamaz; site sahibi kapatabilir.
func (x *Explore) DismissReports(ctx context.Context, by, id uuid.UUID) error {
	return x.studio.store.InTx(ctx, func(r *repository.Repo) error {
		q, err := x.moderated(r, id)
		if err != nil {
			return err
		}
		if q.OwnerID == by {
			u, err := r.FindUserByID(by)
			if err != nil {
				return mapRepoErr(err)
			}
			if !u.IsPlatformOwner {
				return ErrOwnQuizReports
			}
		}
		n, err := x.closeReports(r, by, id, models.ReportDismissed)
		if err != nil || n == 0 {
			return err
		}
		title, err := eventTitle(r, q)
		if err != nil {
			return err
		}
		return x.accounts.recordDetail(r, PanelActor(by), models.PlatformReportsDismissed, q.OwnerID, quizEvent{QuizID: id, QuizTitle: title})
	})
}

// ReportedQuiz bildirim listesinin öğesidir; Title son bildirim anındaki başlıktır.
type ReportedQuiz struct {
	repository.ReportedQuizRow
	Title   models.LocalizedText
	Reports []repository.QuizReportRow
}

// ReportedPage bildirim listesi sayfasıdır.
type ReportedPage struct {
	Items      []ReportedQuiz
	NextCursor string
}

// Reports açık (varsayılan) ya da kapanmış bildirimleri quiz başına bir öğeyle döner.
func (x *Explore) Reports(ctx context.Context, status string, limit int, cursor string) (*ReportedPage, error) {
	if status == "" {
		status = ReportsOpen
	}
	if status != ReportsOpen && status != ReportsClosed {
		return nil, ErrValidation
	}
	limit, err := pageLimit(limit)
	if err != nil {
		return nil, err
	}
	at, id, err := decodeCursor(cursor)
	if err != nil {
		return nil, err
	}
	r, closed := x.repo(ctx), status == ReportsClosed
	rows, err := r.ListReportedQuizzes(closed, at, id, x.now(), limit+1)
	if err != nil {
		return nil, err
	}
	page := &ReportedPage{Items: []ReportedQuiz{}}
	if len(rows) > limit {
		rows = rows[:limit]
		page.NextCursor = encodeCursor(rows[limit-1].LastAt, rows[limit-1].ID)
	}
	ids := make([]uuid.UUID, len(rows))
	for i, row := range rows {
		ids[i] = row.ID
	}
	reports, err := r.LatestQuizReports(ids, closed, reportsPerQuiz)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		if reps := reports[row.ID]; len(reps) > 0 { // boşsa iki sorgu arasında kapandı
			page.Items = append(page.Items, ReportedQuiz{ReportedQuizRow: row, Title: reps[0].QuizTitle, Reports: reps})
		}
	}
	return page, nil
}

// SuspensionInput POST /moderation/quizzes/:id/suspend-sharing gövdesidir.
type SuspensionInput struct {
	Days   int    `json:"days"`
	Reason string `json:"reason"`
}

// suspensionEvent istisna kaydına kısıtlamanın hangi quiz üzerinden verildiğini ekler.
type suspensionEvent struct {
	overrideChange
	QuizID    uuid.UUID            `json:"quiz_id"`
	QuizTitle models.LocalizedText `json:"quiz_title"`
}

// SuspendSharing quiz sahibinin paylaşma yetkisini süreli kapatır ve bitişini döner. Öbür süreli share istisnasının yerine
// geçer, kalıcısına dokunmaz; daha geç dolan kısıtlama kısalmaz.
func (x *Explore) SuspendSharing(ctx context.Context, by, id uuid.UUID, in SuspensionInput) (time.Time, error) {
	reason, ok := cleanText(in.Reason, false)
	if !ok || utf8.RuneCountInString(reason) > maxOverrideReasonRunes || (in.Days != 7 && in.Days != 30) {
		return time.Time{}, ErrValidation
	}
	var until time.Time
	err := x.studio.store.InTx(ctx, func(r *repository.Repo) error {
		q, err := x.moderated(r, id)
		if err != nil {
			return err
		}
		owner, err := r.LockUserByID(q.OwnerID)
		if err != nil {
			return mapRepoErr(err)
		}
		if owner.IsPlatformOwner || owner.Duty == models.DutyModerator {
			return ErrAccountIsStaff
		}
		if err := x.accounts.notifyExpired(r, owner.ID); err != nil {
			return err
		}
		now := x.now()
		until = now.Add(time.Duration(in.Days) * 24 * time.Hour)
		current, err := r.ListAccountOverrides(owner.ID)
		if err != nil {
			return err
		}
		if slices.ContainsFunc(current, func(o models.AccountOverride) bool {
			return o.Capability == models.CapShare && o.ExpiresAt != nil && o.ExpiresAt.After(until) && o.Value != nil && *o.Value == 0
		}) {
			return ErrSuspensionLonger
		}
		off := 0
		o := models.AccountOverride{UserID: owner.ID, Capability: models.CapShare, Value: &off, ExpiresAt: &until, Reason: optional(reason), CreatedBy: by, CreatedAt: now}
		old, err := r.PutAccountOverride(&o)
		if err != nil {
			return err
		}
		change := overrideChange{models.CapShare, toOverrideState(old), toOverrideState(&o)}
		title, err := eventTitle(r, q)
		if err != nil {
			return err
		}
		if err := x.accounts.recordDetail(r, PanelActor(by), models.PlatformShareSuspended, owner.ID, suspensionEvent{change, id, title}); err != nil {
			return err
		}
		return x.accounts.notifyChange(r, PanelActor(by), owner.ID, models.PlatformOverrideSet, change)
	})
	return until, err
}
