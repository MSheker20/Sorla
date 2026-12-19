package dto

import (
	"reflect"
	"strings"
	"testing"
)

// TestPlayDTOCarriesNoQuestionContent play DTO'larının soru/şık metni, okuma parçası, açıklama ya da
// medya alanı taşıyamayacağını yapısal olarak korur (CLAUDE.md cevap sızıntısı yasağı; play yalnız
// harf + renk + şekil görür). Yeni bir alan eklenirse bu test kırılır.
func TestPlayDTOCarriesNoQuestionContent(t *testing.T) {
	forbidden := []string{"text", "passage", "explanation", "image", "audio", "media", "url"}
	allowedURL := map[string]bool{"logo_url": true} // grup/tema logosu soru içeriği değildir
	seen := map[reflect.Type]bool{}
	var walk func(path string, tp reflect.Type)
	walk = func(path string, tp reflect.Type) {
		for tp.Kind() == reflect.Pointer || tp.Kind() == reflect.Slice || tp.Kind() == reflect.Map {
			tp = tp.Elem()
		}
		if tp.Kind() != reflect.Struct || seen[tp] {
			return
		}
		seen[tp] = true
		for i := 0; i < tp.NumField(); i++ {
			f := tp.Field(i)
			name := strings.Split(f.Tag.Get("json"), ",")[0]
			if name == "" {
				name = strings.ToLower(f.Name)
			}
			walk(path+"."+name, f.Type)
			if allowedURL[name] {
				continue
			}
			for _, bad := range forbidden {
				if strings.Contains(name, bad) {
					t.Errorf("%s.%s: play DTO'sunda yasak alan (%q)", path, name, bad)
				}
			}
		}
	}
	for _, tp := range []reflect.Type{reflect.TypeOf(PlayQuestion{}), reflect.TypeOf(PlayOption{}), reflect.TypeOf(PlaySummary{})} {
		walk(tp.Name(), tp)
	}
	// PlayState'te question alanı yalnız PlayQuestion tipinde olmalı.
	f, ok := reflect.TypeOf(PlayState{}).FieldByName("Question")
	if !ok || f.Type != reflect.TypeOf(&PlayQuestion{}) {
		t.Fatalf("PlayState.Question tipi değişti: %v", f.Type)
	}
}
