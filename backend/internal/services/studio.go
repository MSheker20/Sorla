package services

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/internal/services/scoring"
	"github.com/google/uuid"
)

// Bu dosya stüdyo içerik CRUD servisinin çekirdeği ve yarışma uçlarıdır (PC §8.3). Etap, grup ve
// soru işlemleri studio_stages.go, studio_teams.go, studio_questions.go'dadır.

// ContentNotifier canlı yarışmada içerik değişince ekranlara `changed` göndermek içindir (PC §7.3).
type ContentNotifier interface {
	ContentChanged(competitionID uuid.UUID)
}

// StudioOptions Studio bağımlılıklarıdır.
type StudioOptions struct {
	Store *repository.Store
	Clock Clock
	// Access grup kodu döndürme için gerekir.
	Access *Access
	// Rules kayıtlı puan kuralları; boşsa varsayılan.
	Rules    scoring.Registry
	Notifier ContentNotifier
}

// Studio yönetici içerik servisidir (yarışma, etap, grup, soru).
type Studio struct {
	store    *repository.Store
	clock    Clock
	access   *Access
	rules    scoring.Registry
	notifier ContentNotifier
}

// NewStudio Studio üretir.
func NewStudio(o StudioOptions) *Studio {
	if o.Clock == nil {
		o.Clock = RealClock{}
	}
	if o.Rules == nil {
		o.Rules = scoring.DefaultRegistry()
	}
	return &Studio{store: o.Store, clock: o.Clock, access: o.Access, rules: o.Rules, notifier: o.Notifier}
}

// ScoringRules kayıtlı puan kuralı anahtarlarını döner (PC §8.4).
func (s *Studio) ScoringRules() []string { return s.rules.Keys() }

// contentChanged commit sonrası çağrılır; yalnızca canlı yarışmada bildirim gider.
// touchContent içerik düzenlemesini yarışmaya yansıtır (updated_at; `ready` → `draft`, PC §3.3) ve
// yarışmanın yeni durumunu status'a yazar; yanıtta `competition.status` olarak döner.
func touchContent(r *repository.Repo, competitionID uuid.UUID, now time.Time, status *string) error {
	st, err := r.TouchCompetitionContent(competitionID, now)
	if err != nil {
		return err
	}
	*status = st
	return nil
}

func (s *Studio) contentChanged(competitionID uuid.UUID, status string) {
	if status == models.CompetitionLive && s.notifier != nil {
		s.notifier.ContentChanged(competitionID)
	}
}

// ---- yarışma

// CompetitionInput POST /competitions gövdesidir.
type CompetitionInput struct {
	Title          models.LocalizedText `json:"title"`
	Description    models.LocalizedText `json:"description"`
	ContentLocales []string             `json:"content_locales"`
	DefaultLocale  string               `json:"default_locale"`
	AnswerMode     string               `json:"answer_mode"`
	PlayersEnabled *bool                `json:"players_enabled"`
	ThemeID        *uuid.UUID           `json:"theme_id"`
}

// CompetitionPatch PATCH /competitions/:id gövdesidir; gönderilmeyen alan değişmez.
type CompetitionPatch struct {
	Title          *models.LocalizedText `json:"title"`
	Description    *models.LocalizedText `json:"description"`
	ContentLocales *[]string             `json:"content_locales"`
	DefaultLocale  *string               `json:"default_locale"`
	AnswerMode     *string               `json:"answer_mode"`
	PlayersEnabled *bool                 `json:"players_enabled"`
	ThemeID        Opt[*uuid.UUID]       `json:"theme_id"`
}

// CompetitionResult yarışma ve (PATCH'te) varsayılan dilde eksik kayıt sayısıdır.
type CompetitionResult struct {
	Competition       models.Competition
	MissingDefaultCnt int
}

// CompetitionPage liste sayfasıdır; NextCursor boşsa son sayfadır.
type CompetitionPage struct {
	Items      []repository.CompetitionListRow
	NextCursor string
}

const (
	defaultPageLimit = 50
	maxPageLimit     = 200
)

// ListCompetitions yarışmaları durum süzgeciyle sayfalı döner (PC §8.1: limit 1–200, opak imleç).
func (s *Studio) ListCompetitions(ctx context.Context, status string, limit int, cursor string) (*CompetitionPage, error) {
	if status != "" && !validCompetitionStatus(status) {
		return nil, ErrValidation
	}
	if limit == 0 {
		limit = defaultPageLimit
	}
	if limit < 1 || limit > maxPageLimit {
		return nil, ErrValidation
	}
	at, id, err := decodeCursor(cursor)
	if err != nil {
		return nil, err
	}
	rows, err := s.store.Repo(ctx).ListCompetitions(status, at, id, limit+1)
	if err != nil {
		return nil, err
	}
	page := &CompetitionPage{Items: rows}
	if len(rows) > limit {
		page.Items = rows[:limit]
		last := page.Items[limit-1]
		page.NextCursor = encodeCursor(last.UpdatedAt, last.ID)
	}
	return page, nil
}

func validCompetitionStatus(s string) bool {
	switch s {
	case models.CompetitionDraft, models.CompetitionReady, models.CompetitionLive, models.CompetitionFinished, models.CompetitionArchived:
		return true
	}
	return false
}

// GetCompetition yarışmayı döner.
func (s *Studio) GetCompetition(ctx context.Context, id uuid.UUID) (*models.Competition, error) {
	c, err := s.store.Repo(ctx).FindCompetition(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	return c, nil
}

// CreateCompetition yarışmayı `draft` olarak oluşturur.
func (s *Studio) CreateCompetition(ctx context.Context, admin uuid.UUID, in CompetitionInput) (*models.Competition, error) {
	locales, err := validateLocales(in.ContentLocales, in.DefaultLocale)
	if err != nil {
		return nil, err
	}
	title, err := normalizeText(in.Title, ruleTitle, locales, in.DefaultLocale)
	if err != nil {
		return nil, err
	}
	desc, err := normalizeText(in.Description, ruleDescription, locales, in.DefaultLocale)
	if err != nil {
		return nil, err
	}
	mode := in.AnswerMode
	if mode == "" {
		mode = models.ModePlayers
	}
	if !validAnswerMode(mode) {
		return nil, ErrValidation
	}
	players := true
	if in.PlayersEnabled != nil {
		players = *in.PlayersEnabled
	}
	c := &models.Competition{Title: title, Description: desc, Status: models.CompetitionDraft, ContentLocales: locales,
		DefaultLocale: in.DefaultLocale, AnswerMode: mode, PlayersEnabled: players, ThemeID: in.ThemeID, CreatedBy: &admin}
	err = s.store.InTx(ctx, func(r *repository.Repo) error {
		if in.ThemeID != nil {
			if err := themeMustExist(r, *in.ThemeID); err != nil {
				return err
			}
		}
		return mapThemeFKErr(r.CreateCompetition(c))
	})
	if err != nil {
		return nil, err
	}
	return c, nil
}

// mapThemeFKErr tema silme yarışında oluşan TEMA FK ihlalini (23503) 400 validation_failed'e çevirir;
// diğer FK ihlalleri maskelenmez.
func mapThemeFKErr(err error) error {
	if err != nil && repository.IsForeignKeyViolationOn(err, "theme") {
		return ErrValidation
	}
	return err
}

func themeMustExist(r *repository.Repo, id uuid.UUID) error {
	ok, err := r.ThemeExists(id)
	if err != nil {
		return err
	}
	if !ok {
		return ErrValidation
	}
	return nil
}

// PatchCompetition yarışmayı kısmen günceller. `live` iken content_locales, default_locale ve
// answer_mode değişemez (409 competition_live; aynı değer gönderilirse sorun değil).
func (s *Studio) PatchCompetition(ctx context.Context, id uuid.UUID, in CompetitionPatch) (*CompetitionResult, error) {
	var res CompetitionResult
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		c, err := r.LockCompetition(id)
		if err != nil {
			return mapRepoErr(err)
		}
		locales := c.ContentLocales
		def := c.DefaultLocale
		if in.DefaultLocale != nil {
			def = *in.DefaultLocale
		}
		if in.ContentLocales != nil || in.DefaultLocale != nil {
			cl := []string(c.ContentLocales)
			if in.ContentLocales != nil {
				cl = *in.ContentLocales
			}
			if locales, err = validateLocales(cl, def); err != nil {
				return err
			}
		}
		mode := c.AnswerMode
		if in.AnswerMode != nil {
			if !validAnswerMode(*in.AnswerMode) {
				return ErrValidation
			}
			mode = *in.AnswerMode
		}
		if c.Status == models.CompetitionLive &&
			(!sameSet([]string(locales), []string(c.ContentLocales)) || def != c.DefaultLocale || mode != c.AnswerMode) {
			return ErrCompetitionLive
		}
		now := s.clock.Now()
		fields := map[string]any{"updated_at": now, "content_locales": locales, "default_locale": def, "answer_mode": mode}
		// `ready` yarışmada readiness'ı etkileyen alan değişirse yarışma `draft`'a düşer (PC §3.3).
		if c.Status == models.CompetitionReady &&
			(in.Title != nil || !sameSet([]string(locales), []string(c.ContentLocales)) || def != c.DefaultLocale) {
			fields["status"] = models.CompetitionDraft
		}
		if in.Title != nil {
			t, err := normalizeText(*in.Title, ruleTitle, locales, def)
			if err != nil {
				return err
			}
			fields["title"] = t
		}
		if in.Description != nil {
			d, err := normalizeText(*in.Description, ruleDescription, locales, def)
			if err != nil {
				return err
			}
			fields["description"] = d
		}
		if in.PlayersEnabled != nil {
			fields["players_enabled"] = *in.PlayersEnabled
		}
		if in.ThemeID.Set {
			if in.ThemeID.Val != nil {
				if err := themeMustExist(r, *in.ThemeID.Val); err != nil {
					return err
				}
			}
			fields["theme_id"] = in.ThemeID.Val
		}
		if err := r.UpdateCompetition(id, fields); err != nil {
			if repository.IsForeignKeyViolation(err) {
				// Tema, kontrol ile yazım arasında silindi (DeleteTheme ile yarış).
				return ErrValidation
			}
			return fmt.Errorf("update competition: %w", err)
		}
		fresh, err := r.FindCompetition(id)
		if err != nil {
			return mapRepoErr(err)
		}
		res.Competition = *fresh
		status = fresh.Status
		res.MissingDefaultCnt, err = r.MissingDefaultCount(id, fresh.DefaultLocale)
		return err
	})
	if err != nil {
		return nil, err
	}
	s.contentChanged(id, status)
	return &res, nil
}

// DeleteCompetition yarışmayı ve tüm verisini siler (PC §3.19): live değilken, açık oturum yokken
// ve onay başlığı varsayılan dildeki başlıkla eşleşirse. Tek transaction, puan olayı koruması
// `sorla.allow_purge` ile açılır.
func (s *Studio) DeleteCompetition(ctx context.Context, id uuid.UUID, confirmTitle string) error {
	return s.store.InTx(ctx, func(r *repository.Repo) error {
		c, err := r.LockCompetition(id)
		if err != nil {
			return mapRepoErr(err)
		}
		if c.Status == models.CompetitionLive {
			return ErrCompetitionLive
		}
		if _, err := r.FindOpenSession(id); err == nil {
			return ErrSessionOpen
		} else if !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		want, _ := c.Title.Resolve(c.DefaultLocale, c.DefaultLocale)
		if strings.TrimSpace(confirmTitle) != want {
			return ErrConfirmationMismatch
		}
		return mapRepoErr(r.PurgeCompetition(id))
	})
}

// ---- host PIN

// SetHostPIN yarışmanın host PIN'ini belirler/sıfırlar (PC §8.8); mevcut host oturumları iptal olur.
func (s *Studio) SetHostPIN(ctx context.Context, id uuid.UUID, pin string) error {
	return s.access.SetHostPIN(ctx, id, pin)
}

// ClearHostPIN host PIN'ini kaldırır; host girişi yeniden belirlenene dek 409 host_pin_not_set verir.
func (s *Studio) ClearHostPIN(ctx context.Context, id uuid.UUID) error {
	return s.access.ClearHostPIN(ctx, id)
}

// SessionSummary oturum listesi satırıdır (PC §8.3 GET /competitions/:id/sessions).
type SessionSummary = repository.SessionSummaryRow

// ListSessions yarışmanın oturumlarını döner (started_at azalan). Yarışma yoksa ErrNotFound.
func (s *Studio) ListSessions(ctx context.Context, competitionID uuid.UUID) ([]SessionSummary, error) {
	r := s.store.Repo(ctx)
	if _, err := r.FindCompetition(competitionID); err != nil {
		return nil, mapRepoErr(err)
	}
	return r.ListSessionSummaries(competitionID)
}
