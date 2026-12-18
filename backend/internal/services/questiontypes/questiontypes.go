// Package questiontypes soru tiplerinin doğrulayıcılarını barındırır (PC §3.8). Yeni tip eklemek:
// models CHECK'i genişletilir, burada bir Type kaydedilir. services bu paketi içe aktarır; tersi yok.
package questiontypes

import "errors"

// Doğrulama hataları; services bunları kararlı kodlara çevirir.
var (
	ErrOptionCount = errors.New("questiontypes: option count out of range")
	ErrNoCorrect   = errors.New("questiontypes: at least one correct option required")
)

// Soru tipleri.
const (
	MultipleChoice = "multiple_choice"
	// TrueFalse iki sabit şıklıdır: 0 "Doğru", 1 "Yanlış"; metinleri sunucu yazar (TrueFalseLabels).
	TrueFalse = "true_false"
	// Numeric değer tahminidir: şık yoktur; doğru değer soruda (correct_value) durur.
	Numeric = "numeric"
	// Versus "O mu bu mu" oylamasıdır: şık ve doğru cevap yoktur, girişler eşleşerek elenir (PC §3.8b).
	Versus = "versus"
)

// MinEntries ve MaxEntries versus sorusunun giriş sınırlarıdır.
const (
	MinEntries = 2
	MaxEntries = 16
)

// TrueFalseLabels doğru/yanlış şıklarının dil başına sabit metinleridir (şık sırasıyla).
var TrueFalseLabels = [2]map[string]string{
	{"tr": "Doğru", "en": "True"},
	{"tr": "Yanlış", "en": "False"},
}

// Option doğrulama için şıkkın tipten bağımsız görünümüdür.
type Option struct{ IsCorrect bool }

// Type bir soru tipinin şık kurallarını doğrular.
type Type interface {
	Name() string
	Validate(opts []Option) error
}

type multipleChoice struct{}

func (multipleChoice) Name() string { return MultipleChoice }

// Validate 2–6 şık ve en az 1 doğru şık ister (PC §3.9). Birden çok doğru şıkta grup yine tek şık
// seçer; doğrulardan herhangi biri tam puandır.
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
	if n == 0 {
		return ErrNoCorrect
	}
	return nil
}

type trueFalse struct{}

func (trueFalse) Name() string { return TrueFalse }

// Validate tam 2 şık ve tam 1 doğru şık ister.
func (trueFalse) Validate(opts []Option) error {
	if len(opts) != 2 {
		return ErrOptionCount
	}
	if opts[0].IsCorrect == opts[1].IsCorrect {
		return ErrNoCorrect
	}
	return nil
}

type numeric struct{}

func (numeric) Name() string { return Numeric }

// Validate şık istemez (doğru değer ayrı doğrulanır).
func (numeric) Validate(opts []Option) error {
	if len(opts) != 0 {
		return ErrOptionCount
	}
	return nil
}

type versus struct{ numeric }

func (versus) Name() string { return Versus }

var registry = map[string]Type{MultipleChoice: multipleChoice{}, TrueFalse: trueFalse{}, Numeric: numeric{}, Versus: versus{}}

// Lookup tip adından doğrulayıcıyı döner; boş ad varsayılan tiptir. Bilinmeyen tip için ok=false.
func Lookup(name string) (Type, bool) {
	if name == "" {
		name = MultipleChoice
	}
	t, ok := registry[name]
	return t, ok
}
