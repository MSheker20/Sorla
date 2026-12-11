// Package scoring puan kuralı eklenti arayüzünü ve ilk kuralı (fixed@1) tanımlar (PC §6.1–6.2).
// Kurallar saf ve deterministiktir: G/Ç, saat, rastgelelik yoktur.
package scoring

import (
	"errors"
	"math"
	"slices"
	"sort"
	"time"

	"github.com/google/uuid"
)

// Rule bir sorunun cevaplarından puan değişimleri üretir.
type Rule interface {
	// ID kural kimliği + sürümüdür, ör. "fixed@1".
	ID() string
	// Key Stage.scoring_rule'da saklanan kısa addır, ör. "fixed".
	Key() string
	Score(in Input) ([]Delta, error)
}

// Input kurala verilen girdi.
type Input struct {
	QuestionPoints   int
	TimeLimit        time.Duration
	CorrectOptionIDs []uuid.UUID // birden çoksa herhangi biri doğrudur
	CorrectValue     *float64    // değer tahmini: doluysa en yakın grup(lar) puan alır
	FirstOpenedAt    *time.Time
	Teams            []uuid.UUID  // etapta active gruplar
	Answers          []AnswerView // yalnızca geçerli cevaplar
}

// AnswerView kuralın gördüğü cevap.
type AnswerView struct {
	TeamID     uuid.UUID
	OptionID   *uuid.UUID
	Value      *float64 // değer tahmini cevabı
	Source     string
	ResponseMS *int
}

// Delta grup başına puan değişimi; 0 olanlar döndürülmez.
type Delta struct {
	TeamID uuid.UUID
	Points int
}

// Registry Key → Rule eşlemesi; çalışma anında değişmez.
type Registry interface {
	Get(key string) (Rule, bool)
	Keys() []string
}

type registry map[string]Rule

// NewRegistry kurallardan kayıt üretir.
func NewRegistry(rules ...Rule) Registry {
	r := registry{}
	for _, x := range rules {
		r[x.Key()] = x
	}
	return r
}

// DefaultRegistry ilk sürümün kurallarını içerir.
func DefaultRegistry() Registry { return NewRegistry(Fixed{}) }

func (r registry) Get(key string) (Rule, bool) {
	x, ok := r[key]
	return x, ok
}

func (r registry) Keys() []string {
	out := make([]string, 0, len(r))
	for k := range r {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

// Fixed doğru cevaba sabit puan verir (fixed@1). Yanlış ve cevapsızlık 0; kaynak ve süre etkisiz.
type Fixed struct{}

// ID kural kimliği.
func (Fixed) ID() string { return "fixed@1" }

// Key kısa ad.
func (Fixed) Key() string { return "fixed" }

// Score yalnızca Teams içindeki grupların doğru cevaplarına puan verir.
func (Fixed) Score(in Input) ([]Delta, error) {
	if in.QuestionPoints <= 0 {
		return nil, errors.New("fixed: question points must be positive")
	}
	active := make(map[uuid.UUID]bool, len(in.Teams))
	for _, t := range in.Teams {
		active[t] = true
	}
	seen := map[uuid.UUID]bool{}
	var valid []AnswerView
	for _, a := range in.Answers {
		if active[a.TeamID] && !seen[a.TeamID] {
			seen[a.TeamID] = true
			valid = append(valid, a)
		}
	}
	if in.CorrectValue != nil {
		return closest(valid, *in.CorrectValue, in.QuestionPoints), nil
	}
	var out []Delta
	for _, a := range valid {
		if a.OptionID != nil && slices.Contains(in.CorrectOptionIDs, *a.OptionID) {
			out = append(out, Delta{TeamID: a.TeamID, Points: in.QuestionPoints})
		}
	}
	return out, nil
}

// closest değer tahmininde doğru değere en yakın grup(lar)a (eşitlikte hepsine) tam puan verir.
func closest(answers []AnswerView, correct float64, points int) []Delta {
	best := math.Inf(1)
	for _, a := range answers {
		if a.Value != nil {
			best = math.Min(best, math.Abs(*a.Value-correct))
		}
	}
	var out []Delta
	for _, a := range answers {
		if a.Value != nil && math.Abs(*a.Value-correct) == best {
			out = append(out, Delta{TeamID: a.TeamID, Points: points})
		}
	}
	return out
}
