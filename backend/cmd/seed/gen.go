package main

import (
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"strings"

	"golang.org/x/crypto/bcrypt"
)

// crockfordAlphabet PC §9.4 alfabesidir (I, L, O, U yok). 32 karakter; byte & 31 yanlılıksızdır.
const crockfordAlphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

const joinCodeLen = 8

// shapes DESIGN §3.1.4 ve PC §3.6 sırasıdır (0 tabanlı i mod 10).
var shapes = []string{
	"circle", "square", "triangle", "diamond", "plus",
	"star", "triangle_down", "cross", "pentagon", "half_disc",
}

// teamIdentity grup kimliğidir: renk anahtarı, şekil ve dolgu (PC §3.6, DESIGN §3.1.4).
type teamIdentity struct {
	Color string
	Shape string
	Fill  string
}

// canonicalIdentity i'inci (0 tabanlı, 0-19) kimliği döner: color team-(i+1), shape i mod 10,
// fill i<10 ? solid : ring. Bu sıra 20 kimliğin tümünde benzersizdir.
func canonicalIdentity(i int) teamIdentity {
	fill := "solid"
	if i >= len(shapes) {
		fill = "ring"
	}
	return teamIdentity{Color: fmt.Sprintf("team-%d", i+1), Shape: shapes[i%len(shapes)], Fill: fill}
}

// nextFreeIdentity kullanılmayan ilk kanonik kimliği döner. Kanonik sıra tükenirse hata verir.
func nextFreeIdentity(used map[teamIdentity]bool, usedColors map[string]bool) (teamIdentity, error) {
	for i := 0; i < 20; i++ {
		id := canonicalIdentity(i)
		if !used[id] && !usedColors[id.Color] {
			return id, nil
		}
	}
	return teamIdentity{}, errors.New("etapta boş grup kimliği kalmadı")
}

// generateJoinCode 8 karakterlik Crockford kodu üretir (crypto/rand). Saklama biçimi düz 8 karakterdir.
func generateJoinCode() (string, error) {
	max := big.NewInt(int64(len(crockfordAlphabet)))
	out := make([]byte, joinCodeLen)
	for i := range out {
		n, err := rand.Int(rand.Reader, max)
		if err != nil {
			return "", fmt.Errorf("grup kodu üretimi: %w", err)
		}
		out[i] = crockfordAlphabet[n.Int64()]
	}
	return string(out), nil
}

// displayJoinCode saklanan 8 karakterli kodu ABCD-EFGH biçimine çevirir.
func displayJoinCode(code string) string {
	if len(code) != joinCodeLen {
		return code
	}
	return code[:4] + "-" + code[4:]
}

// validateHostPIN PC §9.3 kurallarını uygular: 6-8 rakam; tüm rakamları aynı ya da ardışık
// artan/azalan olan PIN'ler reddedilir (400 weak_pin).
func validateHostPIN(pin string) error {
	n := len(pin)
	if n < 6 || n > 8 {
		return errors.New("host PIN 6-8 rakam olmalı")
	}
	for _, c := range pin {
		if c < '0' || c > '9' {
			return errors.New("host PIN yalnızca rakamlardan oluşmalı")
		}
	}
	sameDigits, ascending, descending := true, true, true
	for i := 1; i < n; i++ {
		d := int(pin[i]) - int(pin[i-1])
		if d != 0 {
			sameDigits = false
		}
		if d != 1 {
			ascending = false
		}
		if d != -1 {
			descending = false
		}
	}
	if sameDigits || ascending || descending {
		return errors.New("host PIN zayıf (tek tip veya ardışık rakamlar)")
	}
	return nil
}

// hashHostPIN PIN'i bcrypt (cost 10, PC §9.3) ile özetler.
func hashHostPIN(pin string) (string, error) {
	h, err := bcrypt.GenerateFromPassword([]byte(pin), hostPINBcryptCost)
	if err != nil {
		return "", fmt.Errorf("PIN özeti: %w", err)
	}
	return string(h), nil
}

// demoOptions demo parametreleridir.
type demoOptions struct {
	Teams     int
	Questions int
	PIN       string
}

const (
	minTeams          = 2
	maxTeams          = 20
	defaultTeams      = 3
	minQuestions      = 1
	maxQuestions      = 10 // yerleşik soru havuzu boyutu
	defaultQuestions  = 3
	defaultPIN        = "817364"
	hostPINBcryptCost = 10
)

// validate demo parametrelerini doğrular.
func (o demoOptions) validate() error {
	var problems []string
	if o.Teams < minTeams || o.Teams > maxTeams {
		problems = append(problems, fmt.Sprintf("--teams %d geçersiz (%d-%d)", o.Teams, minTeams, maxTeams))
	}
	if o.Questions < minQuestions || o.Questions > maxQuestions {
		problems = append(problems, fmt.Sprintf("--questions %d geçersiz (%d-%d)", o.Questions, minQuestions, maxQuestions))
	}
	if err := validateHostPIN(o.PIN); err != nil {
		problems = append(problems, "--pin: "+err.Error())
	}
	if len(problems) > 0 {
		return errors.New(strings.Join(problems, "; "))
	}
	return nil
}
