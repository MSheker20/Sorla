package main

import (
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"strings"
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

// demoOptions demo parametreleridir.
type demoOptions struct {
	Teams     int
	Questions int
}

const (
	minTeams         = 2
	maxTeams         = 20
	defaultTeams     = 3
	minQuestions     = 1
	maxQuestions     = 10 // yerleşik soru havuzu boyutu
	defaultQuestions = 3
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
	if len(problems) > 0 {
		return errors.New(strings.Join(problems, "; "))
	}
	return nil
}
