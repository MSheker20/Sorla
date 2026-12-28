package services

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
	"golang.org/x/text/cases"
	"golang.org/x/text/language"
	"golang.org/x/text/unicode/norm"
)

// Bu dosya açık giriştir (PC §3.6, §9.4, E44–E47): oyun PIN'i üretimi ve doğrulaması, grup adı
// kuralı ve PIN + grup adıyla katılım. Kaba kuvvet sınırı controller katmanındadır (limiter).

const (
	pinMin          = 100000
	pinSpan         = 900000 // 100000–999999
	pinLen          = 6
	maxTeamNameRune = 24
	maxOpenTeams    = 100
	// maxOpenStageRows çekilmiş gruplar dahil etap satırı sınırıdır: çıkarılıp yeniden katılmak satır biriktirir.
	maxOpenStageRows = 500
)

// GeneratePIN 100000–999999 aralığında eşit dağılımlı 6 haneli PIN üretir (crypto/rand).
func GeneratePIN() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(pinSpan))
	if err != nil {
		return "", fmt.Errorf("random pin: %w", err)
	}
	return fmt.Sprintf("%06d", n.Int64()+pinMin), nil
}

// NormalizePIN rakam dışı karakterleri atar (PC §8.10); sonuç 6 haneli ve baştaki rakam sıfır
// değilse döner.
func NormalizePIN(in string) (string, bool) {
	if len(in) > 32 {
		return "", false
	}
	var b strings.Builder
	for _, c := range in {
		if c >= '0' && c <= '9' {
			b.WriteRune(c)
		}
	}
	pin := b.String()
	if len(pin) != pinLen || pin[0] == '0' {
		return "", false
	}
	return pin, true
}

// CleanTeamName açık girişteki grup adını doğrular (1–24 rune; satır sonu, kontrol ve biçim
// karakteri yok) ve görüntü adını (NFC, kırpılmış, iç boşluklar teke indirilmiş) ile karşılaştırma
// anahtarını (ek olarak Türkçe kurallı küçük harf) döner.
func CleanTeamName(in string) (name, key string, err error) {
	if !utf8.ValidString(in) {
		return "", "", ErrValidation
	}
	for _, r := range in {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) || r == ' ' || r == ' ' {
			return "", "", ErrValidation
		}
	}
	name = strings.Join(strings.Fields(norm.NFC.String(in)), " ")
	if n := utf8.RuneCountInString(name); n < 1 || n > maxTeamNameRune {
		return "", "", ErrValidation
	}
	// cases.Caser durum taşır ve eşzamanlı kullanıma uygun değildir; her çağrıda yenisi kurulur.
	key = norm.NFC.String(cases.Lower(language.Turkish).String(name))
	if utf8.RuneCountInString(key) > maxTeamNameRune {
		// Küçük harfe çevirme rune sayısını büyütebilir (ör. İ → i̇); anahtar sütunu 24 ile sınırlı.
		key = string([]rune(key)[:maxTeamNameRune])
	}
	return name, key, nil
}

// CheckPIN açık giriş PIN'ini doğrular (POST /play/pin). Biçimsiz, bilinmeyen ve bitmiş oyunun
// PIN'i aynı ErrInvalidPIN yanıtını verir; host katılımı kapattıysa ErrJoinClosed.
func (a *Access) CheckPIN(ctx context.Context, pin string) (*models.Game, error) {
	p, ok := NormalizePIN(pin)
	if !ok {
		return nil, ErrInvalidPIN
	}
	g, err := a.store.Repo(ctx).FindOpenGameByPIN(p)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, ErrInvalidPIN
	}
	if err != nil {
		return nil, err
	}
	if g.JoinClosed {
		return nil, ErrJoinClosed
	}
	return g, nil
}

// SetJoinClosed açık girişte yeni grup katılımını kapatır ya da açar (PUT /host/game/join; PC §3.6).
// Katılmış gruplar ve cihazları etkilenmez.
func (a *Access) SetJoinClosed(ctx context.Context, gameID uuid.UUID, closed bool) error {
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		g, err := r.LockGame(gameID)
		if err != nil {
			return mapRepoErr(err)
		}
		if g.JoinMode != models.JoinOpen {
			return ErrValidation
		}
		if g.Status != models.GameOpen {
			return ErrGameFinished
		}
		return r.SetJoinClosed(gameID, closed, a.clock.Now())
	})
	if err != nil {
		return err
	}
	a.revoker.ContentChanged(gameID)
	return nil
}

// joinableStatuses açık girişte katılımın izinli olduğu oturum durumlarıdır (E44).
var joinableStatuses = []string{models.StatusLobby, models.StatusQuestionShown, models.StatusAnswering,
	models.StatusPaused, models.StatusLocked, models.StatusRevealed, models.StatusScoreboard}

// JoinOpen PIN ve grup adıyla açık giriş oyununa yeni grup olarak katılır (PC §3.6, §8.10). Grup
// etabın sonuna 0 puanla eklenir ve sıradaki boş kimliği alır. Sıra: PIN (404 invalid_pin) →
// katılım açık mı (409 join_closed) → ad kuralı
// (400 validation_failed) → oturum durumu (409 game_not_joinable) → grup sınırı (games.max_teams; 409 game_full) →
// ad benzersizliği (409 team_name_taken; eşzamanlı aynı adı kısmi benzersiz indeks çözer).
func (a *Access) JoinOpen(ctx context.Context, pin, teamName, label string) (*JoinResult, error) {
	p, ok := NormalizePIN(pin)
	if !ok {
		return nil, ErrInvalidPIN
	}
	name, key, nameErr := CleanTeamName(teamName)
	var res *JoinResult
	err := a.store.InTx(ctx, func(r *repository.Repo) error {
		res = nil
		g0, err := r.FindOpenGameByPIN(p)
		if errors.Is(err, repository.ErrNotFound) {
			return ErrInvalidPIN
		}
		if err != nil {
			return err
		}
		g, err := r.LockGame(g0.ID) // kilit sırası: oyun → etap
		if err != nil {
			return mapRepoErr(err)
		}
		if g.Status != models.GameOpen || g.PIN == nil || *g.PIN != p {
			return ErrInvalidPIN
		}
		if g.JoinClosed {
			return ErrJoinClosed
		}
		if nameErr != nil {
			return nameErr
		}
		s, err := r.FindOpenSession(g.ID)
		if errors.Is(err, repository.ErrNotFound) || (err == nil && !contains(joinableStatuses, s.Status)) {
			return ErrGameNotJoinable
		}
		if err != nil {
			return err
		}
		if _, err := r.LockStage(s.StageID); err != nil {
			return mapRepoErr(err)
		}
		members, err := stageMembers(r, s.StageID)
		if err != nil {
			return err
		}
		var present []models.GameTeam
		for _, m := range members {
			if m.StageTeam.Status != models.StageTeamWithdrawn {
				present = append(present, m.Team)
			}
		}
		if len(present) >= int(g.MaxTeams) || len(members) >= maxOpenStageRows {
			return ErrGameFull
		}
		color, shape, fill := suggestIdentity(present)
		now := a.clock.Now()
		t := &models.GameTeam{GameID: g.ID, Name: models.LocalizedText{g.DefaultLocale: name}, NameKey: &key,
			Color: color, Shape: shape, Fill: fill, CreatedAt: now, UpdatedAt: now}
		if err := r.CreateGameTeam(t); err != nil {
			if repository.IsUniqueViolation(err, models.ConstraintGameTeamName) {
				return ErrTeamNameTaken
			}
			return fmt.Errorf("create game team: %w", err)
		}
		if _, err := r.AddStageTeamIfAbsent(s.StageID, t.ID, models.EntryManual, now); err != nil {
			return err
		}
		d, token, err := a.createDevice(r, t, label)
		if err != nil {
			return err
		}
		res = &JoinResult{Token: token, DeviceID: d.ID, Team: *t, GameID: g.ID, GameTitle: g.Title, DefaultLocale: g.DefaultLocale}
		return nil
	})
	if err != nil {
		return nil, err
	}
	a.teamJoined(ctx, res.GameID)
	return res, nil
}

// teamJoined yeni grubu duyurur. Öteki telefonlar yalnız sıralama gösterirken uyandırılır; başka ekranda
// durumları değişmez ve kalabalık girişte her katılım bütün telefonlara boşuna durum çektirirdi.
// Oturum commit'ten SONRA okunur: daha önce sıralamaya geçildiyse burada görülür, daha sonra geçilirse
// o geçiş zaten herkesi yeni grupla birlikte tazeler.
func (a *Access) teamJoined(ctx context.Context, gameID uuid.UUID) {
	s, err := a.store.Repo(ctx).FindOpenSession(gameID)
	if err != nil || PhoneShowsStandings(s.Status, !s.PlayersEnabled) {
		a.revoker.ContentChanged(gameID)
		return
	}
	a.revoker.PresenceChanged(gameID)
}
