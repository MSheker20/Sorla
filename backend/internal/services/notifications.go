package services

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strconv"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya stüdyodaki zilin bildirimleridir. Kayıt, bildirilen işlemle aynı transaction'da yazılır; işlemi yapan
// ne saklanır ne döner.

const (
	defaultNotificationLimit = 20
	maxNotificationLimit     = 50
)

func (a *Accounts) notify(r *repository.Repo, user uuid.UUID, kind string, data any) error {
	b, err := json.Marshal(data)
	if err != nil {
		return fmt.Errorf("notification data: %w", err)
	}
	return r.AddNotification(&models.AccountNotification{UserID: user, Kind: kind, Data: b, CreatedAt: a.clock.Now().UTC()})
}

// notifyCopied quiz sahibine kopyayı bildirir; okunmamış satırda toplanır.
func (a *Accounts) notifyCopied(r *repository.Repo, owner uuid.UUID, n copyNotice) error {
	b, err := json.Marshal(n)
	if err != nil {
		return fmt.Errorf("notification data: %w", err)
	}
	return r.AddCopiedNotification(&models.AccountNotification{UserID: owner, Data: b, CreatedAt: a.clock.Now().UTC()})
}

// notifyChange hesabı değişiklikten haberdar eder; kişinin kendi değişikliği bildirilmez.
func (a *Accounts) notifyChange(r *repository.Repo, by AccountActor, user uuid.UUID, kind string, data any) error {
	if by.UserID != nil && *by.UserID == user {
		return nil
	}
	return a.notify(r, user, kind, data)
}

// notifyExpired süresi dolmuş istisnaları bildirime çevirir: kayıt silindiği için her biri bir kez bildirilir.
// Hesap satırı kilitliyken çağrılır (change).
func (a *Accounts) notifyExpired(r *repository.Repo, user uuid.UUID) error {
	gone, err := r.TakeExpiredOverrides(user, a.clock.Now().UTC())
	if err != nil {
		return err
	}
	for _, o := range gone {
		if err := a.notify(r, user, models.NotifyOverrideExpired, overrideChange{Capability: o.Capability, From: toOverrideState(&o, false)}); err != nil {
			return err
		}
	}
	return nil
}

// NotificationPage bildirim sayfasıdır; NextCursor boşsa son sayfadır. Unread bütün okunmamışların sayısıdır.
type NotificationPage struct {
	Items      []models.AccountNotification
	NextCursor string
	Unread     int64
}

// Notifications hesabın bildirimlerini yeniden eskiye döner. Dolmuş süreli istisnaların bildirimi burada yazılır.
func (a *Accounts) Notifications(ctx context.Context, user uuid.UUID, cursor string, limit int) (*NotificationPage, error) {
	if limit == 0 {
		limit = defaultNotificationLimit
	}
	var before int64
	if cursor != "" {
		n, err := strconv.ParseInt(cursor, 10, 64)
		if err != nil || n < 1 {
			return nil, ErrValidation
		}
		before = n
	}
	if limit < 1 || limit > maxNotificationLimit {
		return nil, ErrValidation
	}
	r := a.store.Repo(ctx)
	overrides, err := r.ListAccountOverrides(user)
	if err != nil {
		return nil, err
	}
	now := a.clock.Now()
	if slices.ContainsFunc(overrides, func(o models.AccountOverride) bool { return !overrideActive(o, now) }) {
		if err := a.change(ctx, user, func(r *repository.Repo, _ *models.User) error { return a.notifyExpired(r, user) }); err != nil {
			return nil, err
		}
	}
	rows, err := r.ListNotifications(user, before, limit+1)
	if err != nil {
		return nil, err
	}
	page := &NotificationPage{Items: rows}
	if len(rows) > limit {
		page.Items = rows[:limit]
		page.NextCursor = strconv.FormatInt(rows[limit-1].ID, 10)
	}
	if page.Unread, err = r.CountUnreadNotifications(user); err != nil {
		return nil, err
	}
	return page, nil
}

// ReadNotifications upTo dahil bildirimleri okundu yapar.
func (a *Accounts) ReadNotifications(ctx context.Context, user uuid.UUID, upTo int64) error {
	if upTo < 1 {
		return ErrValidation
	}
	return a.store.Repo(ctx).MarkNotificationsRead(user, upTo, a.clock.Now().UTC())
}
