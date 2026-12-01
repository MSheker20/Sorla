// Package questiontypes soru tiplerinin doğrulayıcılarını barındırır (PC §3.8). Yeni tip eklemek:
// models CHECK'i genişletilir, burada bir Type kaydedilir. services bu paketi içe aktarır; tersi yok.
package questiontypes

import "errors"

// Doğrulama hataları; services bunları kararlı kodlara çevirir.
var (
	ErrOptionCount       = errors.New("questiontypes: option count out of range")
	ErrExactlyOneCorrect = errors.New("questiontypes: exactly one correct option required")
)

// MultipleChoice çoktan seçmeli tipin adıdır (şimdilik tek tip).
const MultipleChoice = "multiple_choice"

// Option doğrulama için şıkkın tipten bağımsız görünümüdür.
type Option struct{ IsCorrect bool }

// Type bir soru tipinin şık kurallarını doğrular.
type Type interface {
	Name() string
	Validate(opts []Option) error
}

type multipleChoice struct{}

func (multipleChoice) Name() string { return MultipleChoice }

// Validate 2–6 şık ve tam 1 doğru şık ister (PC §3.9, S03).
func (multipleChoice) Validate(opts []Option) error {
	if len(opts) < 2 || len(opts) > 6 {
		return ErrOptionCount
	}
	n := 0
	for _, o := range opts {
		if o.IsCorrect {
			n++
		}
	}
	if n != 1 {
		return ErrExactlyOneCorrect
	}
	return nil
}

var registry = map[string]Type{MultipleChoice: multipleChoice{}}

// Lookup tip adından doğrulayıcıyı döner; boş ad varsayılan tiptir. Bilinmeyen tip için ok=false.
func Lookup(name string) (Type, bool) {
	if name == "" {
		name = MultipleChoice
	}
	t, ok := registry[name]
	return t, ok
}
