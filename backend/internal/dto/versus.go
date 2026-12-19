package dto

import (
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
)

// Bu dosya "O mu bu mu" (versus) alanlarıdır (PC §5.1). Geçerli eşleşmenin iki girişi question.options'ta,
// oylar option_id/option_counts alanlarındadır; burada yalnız tabloya özgü olanlar bulunur.

// VersusMatch tablonun bir eşleşmesi; entry_b_id bay'de boştur.
type VersusMatch struct {
	ID            uuid.UUID  `json:"id"`
	Round         int16      `json:"round"`
	Slot          int16      `json:"slot"`
	EntryAID      *uuid.UUID `json:"entry_a_id"`
	EntryBID      *uuid.UUID `json:"entry_b_id"`
	WinnerEntryID *uuid.UUID `json:"winner_entry_id"`
	DecidedBy     *string    `json:"decided_by"`
	RevoteUsed    bool       `json:"revote_used"`
}

func versusMatches(ms []models.VersusMatch) []VersusMatch {
	out := make([]VersusMatch, len(ms))
	for i, m := range ms {
		out[i] = VersusMatch{ID: m.ID, Round: m.Round, Slot: m.Slot, EntryAID: m.EntryAID, EntryBID: m.EntryBID,
			WinnerEntryID: m.WinnerEntryID, DecidedBy: m.DecidedBy, RevoteUsed: m.RevoteUsed}
	}
	return out
}

// PlayVersus telefonun gördüğü tek şey: hangi eşleşme ve (sonuçta) hangi taraf kazandı.
type PlayVersus struct {
	MatchID       uuid.UUID  `json:"match_id"`
	WinnerEntryID *uuid.UUID `json:"winner_entry_id,omitempty"`
}

func newPlayVersus(v *services.VersusView, revealed bool) *PlayVersus {
	if v == nil {
		return nil
	}
	out := &PlayVersus{MatchID: v.Match.ID}
	if revealed {
		out.WinnerEntryID = v.Match.WinnerEntryID
	}
	return out
}

// DisplayEntry giriş, metni oturum dilinde.
type DisplayEntry struct {
	ID       uuid.UUID `json:"id"`
	Text     Text      `json:"text"`
	ImageURL string    `json:"image_url,omitempty"`
}

// DisplayVersus eleme tablosu.
type DisplayVersus struct {
	MatchID uuid.UUID      `json:"match_id"`
	Entries []DisplayEntry `json:"entries"`
	Matches []VersusMatch  `json:"matches"`
}

func newDisplayVersus(v *services.VersusView, media map[uuid.UUID]string, locale, def string) *DisplayVersus {
	if v == nil {
		return nil
	}
	out := &DisplayVersus{MatchID: v.Match.ID, Matches: versusMatches(v.Matches)}
	for _, e := range v.Entries {
		out.Entries = append(out.Entries, DisplayEntry{ID: e.ID, Text: ResolveText(e.Text, locale, def), ImageURL: mediaURL(media, e.ImageAssetID)})
	}
	return out
}

// DisplayChampion yalnız oylamadan oluşan oyunun şampiyonu.
type DisplayChampion struct {
	Question Text   `json:"question"`
	Text     Text   `json:"text"`
	ImageURL string `json:"image_url,omitempty"`
}

// HostEntry giriş, ham çok dilli metinle.
type HostEntry struct {
	ID       uuid.UUID            `json:"id"`
	Text     models.LocalizedText `json:"text"`
	ImageURL string               `json:"image_url,omitempty"`
}

// HostVersus eleme tablosu (host).
type HostVersus struct {
	MatchID uuid.UUID     `json:"match_id"`
	Entries []HostEntry   `json:"entries"`
	Matches []VersusMatch `json:"matches"`
}

func newHostVersus(v *services.VersusView, media map[uuid.UUID]string) *HostVersus {
	if v == nil {
		return nil
	}
	out := &HostVersus{MatchID: v.Match.ID, Matches: versusMatches(v.Matches)}
	for _, e := range v.Entries {
		out.Entries = append(out.Entries, HostEntry{ID: e.ID, Text: e.Text, ImageURL: mediaURL(media, e.ImageAssetID)})
	}
	return out
}

// HostChampion yalnız oylamadan oluşan oyunun şampiyonu (host).
type HostChampion struct {
	Question models.LocalizedText `json:"question"`
	Text     models.LocalizedText `json:"text"`
	ImageURL string               `json:"image_url,omitempty"`
}
