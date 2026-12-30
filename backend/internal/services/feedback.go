package services

import (
	"context"
	"errors"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya geri bildirimdir (S75): hesap ya da host yazar, site sahibi çözüldü der ya da siler. Metin loga yazılmaz.

const (
	maxOpenFeedback      = 500
	maxResolvedFeedback  = 50
	maxFeedbackRunes     = 2000
	feedbackExcerptRunes = 80
)

// FeedbackInput formdaki alanlar ve istemcinin eklediği bağlamdır. Page yalnız yoldur; sorgu ve # parçası kabul edilmez.
type FeedbackInput struct {
	Kind, Message, Page, Version, Error, UserAgent string
}

// feedbackNotice site sahibine ve yazana giden bildirimin verisidir.
type feedbackNotice struct {
	FeedbackID  uuid.UUID `json:"feedback_id"`
	Kind        string    `json:"kind"`
	AccountName string    `json:"account_name,omitempty"`
	Excerpt     string    `json:"excerpt,omitempty"`
}

// feedbackLine tek satırlık bağlam alanını doğrular.
func feedbackLine(s string, limit int) (string, bool) {
	s, ok := cleanText(s, false)
	return s, ok && utf8.RuneCountInString(s) <= limit
}

// SendFeedback geri bildirimi hesap adına saklar ve site sahibine bildirir.
func (a *Accounts) SendFeedback(ctx context.Context, user uuid.UUID, in FeedbackInput) error {
	msg, msgOK := cleanText(in.Message, true)
	page, pageOK := feedbackLine(in.Page, 200)
	version, versionOK := feedbackLine(in.Version, 20)
	detail, detailOK := feedbackLine(in.Error, 300)
	if !msgOK || !pageOK || !versionOK || !detailOK || msg == "" || utf8.RuneCountInString(msg) > maxFeedbackRunes ||
		!slices.Contains(models.FeedbackKinds, in.Kind) || !strings.HasPrefix(page, "/") || strings.ContainsAny(page, "?#") {
		return ErrValidation
	}
	return a.store.InTx(ctx, func(r *repository.Repo) error {
		if err := r.LockFeedback(); err != nil {
			return err
		}
		n, err := r.CountOpenFeedback()
		if err != nil {
			return err
		}
		if n >= maxOpenFeedback {
			return ErrTooManyRequests
		}
		u, err := r.FindUserByID(user)
		if err != nil {
			return mapRepoErr(err)
		}
		m := models.FeedbackMessage{ID: uuid.New(), UserID: user, Kind: in.Kind, Message: msg, Page: page, AppVersion: version,
			Device: deviceLabel(in.UserAgent), Error: detail, CreatedAt: a.clock.Now().UTC()}
		if err := r.AddFeedback(&m); err != nil {
			return err
		}
		owner, err := r.FindPlatformOwnerID()
		if errors.Is(err, repository.ErrNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		return a.notify(r, owner, models.NotifyFeedbackReceived, feedbackNotice{FeedbackID: m.ID, Kind: m.Kind, AccountName: u.Name})
	})
}

// SendGameFeedback host ekranından yazılanı oyunun sahibi adına saklar.
func (a *Accounts) SendGameFeedback(ctx context.Context, game uuid.UUID, in FeedbackInput) error {
	owner, found, err := a.store.Repo(ctx).OwnerOf(repository.OwnedGame, game)
	if err != nil {
		return err
	}
	if !found || owner == nil {
		return ErrNotFound
	}
	return a.SendFeedback(ctx, *owner, in)
}

// Feedback bekleyenleri ve son çözülenleri döner.
func (a *Accounts) Feedback(ctx context.Context) ([]repository.FeedbackRow, error) {
	return a.store.Repo(ctx).ListFeedback(maxResolvedFeedback)
}

// ResolveFeedback kaydı çözüldü yapar ve yazana bildirir. Eşzamanlı çağrılardan yalnız biri bildirim üretir.
func (a *Accounts) ResolveFeedback(ctx context.Context, id uuid.UUID) error {
	return a.store.InTx(ctx, func(r *repository.Repo) error {
		m, err := r.ResolveFeedback(id, a.clock.Now().UTC())
		if err != nil {
			return mapRepoErr(err)
		}
		excerpt := strings.Join(strings.Fields(m.Message), " ")
		if utf8.RuneCountInString(excerpt) > feedbackExcerptRunes {
			excerpt = truncateRunes(excerpt, feedbackExcerptRunes-1) + "…"
		}
		return a.notify(r, m.UserID, models.NotifyFeedbackResolved, feedbackNotice{FeedbackID: m.ID, Kind: m.Kind, Excerpt: excerpt})
	})
}

// DeleteFeedback kaydı siler; yazana bir şey gitmez.
func (a *Accounts) DeleteFeedback(ctx context.Context, id uuid.UUID) error {
	return mapRepoErr(a.store.Repo(ctx).DeleteFeedback(id))
}
