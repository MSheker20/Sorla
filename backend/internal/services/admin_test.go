package services

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
)

func TestNewAuthRequiresLongSecret(t *testing.T) {
	_, err := NewAuth(AuthOptions{Store: testStore, Secret: strings.Repeat("a", 31), BcryptCost: bcrypt.MinCost})
	require.Error(t, err)
	_, err = NewAuth(AuthOptions{Store: testStore, Secret: "", BcryptCost: bcrypt.MinCost})
	require.Error(t, err)
	_, err = NewAuth(AuthOptions{Store: testStore, Secret: strings.Repeat("a", 32), BcryptCost: bcrypt.MinCost})
	require.NoError(t, err)
}

// Sahte hash gerçek hash'lerle aynı maliyette olmalı; aksi halde zamanlama kullanıcı varlığını sızdırır.
func TestDummyHashCostMatchesRealHashes(t *testing.T) {
	a, err := NewAuth(AuthOptions{Store: testStore, Secret: strings.Repeat("s", 32)}) // varsayılan maliyet
	require.NoError(t, err)
	cost, err := bcrypt.Cost(a.dummyHash)
	require.NoError(t, err)
	assert.Equal(t, AdminBcryptCost, cost)
	assert.Equal(t, 12, AdminBcryptCost, "PC §3.2: bcrypt cost 12")
	real, err := bcrypt.GenerateFromPassword([]byte("0123456789"), a.cost)
	require.NoError(t, err)
	rc, _ := bcrypt.Cost(real)
	assert.Equal(t, cost, rc)
}

func TestValidatePassword(t *testing.T) {
	tests := []struct {
		name string
		pw   string
		ok   bool
	}{
		{"9 karakter", "123456789", false},
		{"10 karakter", "1234567890", true},
		{"72 bayt", strings.Repeat("a", 72), true},
		{"73 bayt (bcrypt sınırı)", strings.Repeat("a", 73), false},
		{"129 karakter", strings.Repeat("a", 129), false},
		{"çok baytlı 36 karakter = 72 bayt", strings.Repeat("ş", 36), true},
		{"çok baytlı 37 karakter = 74 bayt", strings.Repeat("ş", 37), false},
		{"geçersiz utf8", "abcdefghij\xff", false},
		{"boş", "", false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := ValidatePassword(tt.pw)
			if tt.ok {
				assert.NoError(t, err)
			} else {
				assert.ErrorIs(t, err, ErrWeakPassword)
			}
		})
	}
}
