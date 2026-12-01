package questiontypes

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestMultipleChoiceValidate(t *testing.T) {
	mk := func(correct ...bool) []Option {
		o := make([]Option, len(correct))
		for i, c := range correct {
			o[i] = Option{IsCorrect: c}
		}
		return o
	}
	tests := []struct {
		name string
		opts []Option
		err  error
	}{
		{"2 şık tek doğru", mk(true, false), nil},
		{"6 şık tek doğru", mk(false, false, false, false, false, true), nil},
		{"1 şık", mk(true), ErrOptionCount},
		{"7 şık", mk(true, false, false, false, false, false, false), ErrOptionCount},
		{"boş", nil, ErrOptionCount},
		{"doğru yok", mk(false, false), ErrExactlyOneCorrect},
		{"iki doğru", mk(true, true), ErrExactlyOneCorrect},
	}
	typ, ok := Lookup("")
	assert.True(t, ok, "boş ad varsayılan tiptir")
	assert.Equal(t, MultipleChoice, typ.Name())
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.ErrorIs(t, typ.Validate(tt.opts), tt.err)
		})
	}
	_, ok = Lookup("free_text")
	assert.False(t, ok)
}
