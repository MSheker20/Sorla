// Package dto istemciye giden yanıt tiplerini tanımlar. models.* ve servis iç tipleri hiçbir
// istemci yanıtında doğrudan serileştirilmez; her rol kendi tipini kullanır (PC §5, CODING_RULES §5.1).
//
// Sızıntı yapıyla önlenir: play/display tiplerinde doğru cevaba dair alanlar işaretçi +
// `omitempty`'dir ve YALNIZCA servisin revealed kapısından (PublicQuestion.Reveal) geçen
// görünümde doldurulur; böylece `is_correct: false` gibi anahtar varlığından çıkarım olmaz.
// Yeni alan eklemek bilinçli karar gerektirir: dönüştürücüler izinli listeyle çalışır.
package dto

import (
	"encoding/json"
	"strings"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
)

// Text çözümlenmiş çok dilli metindir: {"text","locale"} (PC §3.1).
type Text struct {
	Text   string `json:"text"`
	Locale string `json:"locale"`
}

func fromResolved(r services.ResolvedText) Text { return Text{Text: r.Text, Locale: r.Locale} }

func fromResolvedPtr(r *services.ResolvedText) *Text {
	if r == nil {
		return nil
	}
	t := fromResolved(*r)
	return &t
}

// ResolveText LocalizedText'i istenen dile çözer.
func ResolveText(t models.LocalizedText, requested, def string) Text {
	txt, loc := t.Resolve(requested, def)
	return Text{Text: txt, Locale: loc}
}

// Theme tema renkleri, yazı tipi ve varlık URL'leridir. play/host `sound_*` varlıklarını almaz (S25).
type Theme struct {
	Colors     json.RawMessage   `json:"colors"`
	FontFamily string            `json:"font_family"`
	Style      string            `json:"style"`
	Assets     map[string]string `json:"assets"`
}

// NewTheme dışarıdan (host PIN ekranı) tema üretir; sesler hariçtir.
func NewTheme(dir *services.Directory, media map[uuid.UUID]string) *Theme {
	return buildTheme(dir, media, false)
}

func buildTheme(dir *services.Directory, media map[uuid.UUID]string, includeSounds bool) *Theme {
	if dir == nil || dir.Theme == nil {
		return nil
	}
	assets := map[string]string{}
	for kind, id := range dir.Theme.Assets {
		if !includeSounds && strings.HasPrefix(kind, services.ThemeSoundPrefix) {
			continue
		}
		if u, ok := media[id]; ok {
			assets[kind] = u
		}
	}
	colors := json.RawMessage(dir.Theme.Colors)
	if len(colors) == 0 {
		colors = json.RawMessage("null")
	}
	return &Theme{Colors: colors, FontFamily: dir.Theme.FontFamily, Style: dir.Theme.Style, Assets: assets}
}

func mediaURL(media map[uuid.UUID]string, id *uuid.UUID) string {
	if id == nil {
		return ""
	}
	return media[*id]
}

// optionLabel şık etiketi: konum 0 → "A".
func optionLabel(position int16) string {
	if position < 0 || position > 25 {
		return ""
	}
	return string(rune('A' + position))
}

// JoinURL açık giriş adresidir (PC §8.11): <origin>/play#p=<PIN>. PIN yoksa boş döner.
func JoinURL(origin, pin string) string {
	if pin == "" {
		return ""
	}
	return strings.TrimRight(origin, "/") + "/play#p=" + pin
}

// Tie eşit küme (PC §5.1, §8.10, §8.11): eşitlik sorusunda ve eşitlik bekleyen stage_results'ta.
type Tie struct {
	TeamIDs []uuid.UUID `json:"team_ids"`
	Round   int         `json:"round"`
}

func newTie(t *services.PublicTie) *Tie {
	if t == nil {
		return nil
	}
	return &Tie{TeamIDs: t.TeamIDs, Round: t.Round}
}
