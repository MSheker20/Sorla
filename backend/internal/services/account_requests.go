package services

import (
	"context"
	"crypto/rand"
	"errors"
	"slices"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya hesap istekleridir (S74): ziyaretçi ister, site sahibi onaylar ya da reddeder. Ad, e-posta ve not
// loga ve bildirime yazılmaz.

const (
	maxPendingRequests  = 200
	maxRequestNoteRunes = 500
)

// ErrTooManyRequests bekleyen istek sayısı doldu.
var ErrTooManyRequests = newErr("rate_limited")

// AccountRequestInput giriş ekranındaki formdur. E-posta normalleştirilmiş olmalıdır (NormalizeEmail).
type AccountRequestInput struct {
	Name, Email, Place, Note, Locale string
}

// RequestAccount isteği saklar ve site sahibine bildirir. Bekleyen isteği ya da hesabı olan e-posta da nil döner:
// çağıran farkı göremez.
func (a *Accounts) RequestAccount(ctx context.Context, in AccountRequestInput) error {
	name, nameOK := cleanText(in.Name, false)
	note, noteOK := cleanText(in.Note, true)
	if !nameOK || !noteOK || utf8.RuneCountInString(note) > maxRequestNoteRunes || !slices.Contains(models.AccountPlaces, in.Place) ||
		(in.Locale != models.LocaleTR && in.Locale != models.LocaleEN) {
		return ErrValidation
	}
	if err := (NewAccount{Email: in.Email, Name: name}).validateIdentity(); err != nil {
		return err
	}
	return a.store.InTx(ctx, func(r *repository.Repo) error {
		if err := r.LockAccountRequests(); err != nil {
			return err
		}
		// Yinelenen e-postadan önce: doluyken yanıt e-postanın beklediğini ele vermez.
		n, err := r.CountAccountRequests()
		if err != nil {
			return err
		}
		if n >= maxPendingRequests {
			return ErrTooManyRequests
		}
		req := models.AccountRequest{ID: uuid.New(), Name: name, Email: in.Email, Place: in.Place, Note: note, Locale: in.Locale, CreatedAt: a.clock.Now().UTC()}
		added, err := r.AddAccountRequest(&req)
		if err != nil || !added {
			return err
		}
		owner, err := r.FindPlatformOwnerID()
		if errors.Is(err, repository.ErrNotFound) {
			return nil
		}
		if err != nil {
			return err
		}
		return a.notify(r, owner, models.NotifyAccountRequested, map[string]uuid.UUID{"request_id": req.ID})
	})
}

// AccountRequests bekleyen istekleri eskiden yeniye döner.
func (a *Accounts) AccountRequests(ctx context.Context) ([]repository.AccountRequestRow, error) {
	return a.store.Repo(ctx).ListAccountRequests()
}

// ApproveRequest isteği silip hesabını aynı transaction'da açar ve şifre bağlantısını döner. E-posta doluysa istek kalır.
func (a *Accounts) ApproveRequest(ctx context.Context, by AccountActor, id uuid.UUID) (*models.User, *AccountLink, error) {
	hash, err := hashPassword(rand.Text())
	if err != nil {
		return nil, nil, err
	}
	var u *models.User
	var link *AccountLink
	err = a.store.InTx(ctx, func(r *repository.Repo) error {
		req, err := r.TakeAccountRequest(id)
		if err != nil {
			return mapRepoErr(err)
		}
		u, link, err = a.createIn(r, by, NewAccount{Email: req.Email, Name: req.Name, Locale: req.Locale}, hash, true)
		return err
	})
	if err != nil {
		return nil, nil, err
	}
	return u, link, nil
}

// RejectRequest isteği siler; yoksa ErrNotFound.
func (a *Accounts) RejectRequest(ctx context.Context, id uuid.UUID) error {
	_, err := a.store.Repo(ctx).TakeAccountRequest(id)
	return mapRepoErr(err)
}
