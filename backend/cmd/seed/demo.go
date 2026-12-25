package main

import (
	"errors"
	"fmt"
	"io"
	"log/slog"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

const (
	demoTitle   = "Sorla Demo"
	demoLockKey = "sorla-seed-demo"
	joinCodeTry = 10
)

// demoSummary seed sonucunun stdout özetidir.
type demoSummary struct {
	QuizID        uuid.UUID
	CompetitionID uuid.UUID
	Created       bool
	Teams         []summaryTeam
	Questions     int
}

type summaryTeam struct {
	Position int16
	Code     string
	Name     string
	Color    string
	Shape    string
	Fill     string
}

// seedDemo demo quiz'i idempotent oluşturur ya da tamamlar (PC §3.3). Var olan kayıtlar silinmez,
// grup kodları yeniden üretilmez; eksik hazır gruplar ve sorular eklenir. Quiz'in durumu yoktur;
// oyun stüdyodan "Oyna" ile açılır.
func seedDemo(db *gorm.DB, opts demoOptions, logger *slog.Logger) (demoSummary, error) {
	var sum demoSummary
	err := db.Transaction(func(tx *gorm.DB) error {
		// Eşzamanlı iki çalıştırmanın mükerrer demo üretmesini önler.
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtext(?))", demoLockKey).Error; err != nil {
			return fmt.Errorf("demo kilidi: %w", err)
		}
		quiz, created, err := findOrCreateDemoQuiz(tx)
		if err != nil {
			return err
		}
		competition, err := demoCompetition(tx, quiz)
		if err != nil {
			return err
		}
		if err := ensureDemoTeams(tx, competition, opts.Teams, logger); err != nil {
			return err
		}
		qn, err := ensureDemoQuestions(tx, quiz, opts.Questions, logger)
		if err != nil {
			return err
		}
		teams, err := loadSummaryTeams(tx, competition.ID)
		if err != nil {
			return err
		}
		sum = demoSummary{QuizID: quiz.ID, CompetitionID: competition.ID, Created: created, Teams: teams, Questions: qn}
		return nil
	})
	if err != nil {
		return demoSummary{}, err
	}
	return sum, nil
}

func findOrCreateDemoQuiz(tx *gorm.DB) (models.Quiz, bool, error) {
	// Demo quiz ilk hesaba aittir (S42).
	var owner models.User
	if err := tx.Order("created_at, id").First(&owner).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return models.Quiz{}, false, errors.New("demo için hesap yok; SEED_ADMIN_EMAIL ve SEED_ADMIN_PASSWORD verin")
		}
		return models.Quiz{}, false, fmt.Errorf("demo sahibi sorgusu: %w", err)
	}
	var quiz models.Quiz
	err := tx.Where("title ->> 'tr' = ?", demoTitle).Order("created_at").First(&quiz).Error
	if err == nil {
		return quiz, false, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return models.Quiz{}, false, fmt.Errorf("demo quiz sorgusu: %w", err)
	}
	quiz = models.Quiz{
		OwnerID:        owner.ID,
		Title:          models.LocalizedText{models.LocaleTR: demoTitle, models.LocaleEN: demoTitle},
		Description:    models.LocalizedText{models.LocaleTR: "Geliştirme için örnek quiz.", models.LocaleEN: "Sample quiz for development."},
		ContentLocales: models.StringArray{models.LocaleTR, models.LocaleEN},
		DefaultLocale:  models.LocaleTR,
		AnswerMode:     models.ModePlayers,
		PlayersEnabled: true, // GORM sıfır değeri (false) yazmasın diye açıkça verilir
		GrandFinal:     true,
	}
	if err := tx.Create(&quiz).Error; err != nil {
		return models.Quiz{}, false, fmt.Errorf("demo quiz oluşturma: %w", err)
	}
	return quiz, true, nil
}

func demoCompetition(tx *gorm.DB, q models.Quiz) (models.Competition, error) {
	var c models.Competition
	err := tx.Where("owner_id = ? AND title ->> 'tr' = ? AND id IN (SELECT competition_id FROM competition_stages WHERE quiz_id = ?)", q.OwnerID, demoTitle, q.ID).Order("created_at").First(&c).Error
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return c, err
	}
	c = models.Competition{OwnerID: q.OwnerID, Title: q.Title, Description: q.Description,
		ContentLocales: q.ContentLocales, DefaultLocale: q.DefaultLocale, AnswerMode: q.AnswerMode,
		PlayersEnabled: q.PlayersEnabled, ThemeID: q.ThemeID, CoverAssetID: q.CoverAssetID, GrandFinal: q.GrandFinal}
	if err := tx.Create(&c).Error; err != nil {
		return c, fmt.Errorf("demo competition: %w", err)
	}
	return c, tx.Create(&models.CompetitionStage{CompetitionID: c.ID, QuizID: q.ID}).Error
}

// ensureDemoTeams yarışmaya want kadar hazır grup ekler (konum 0..want-1, kanonik kimlik). Mevcut
// grupların kodu ve kimliği değişmez; fazlalar silinmez.
func ensureDemoTeams(tx *gorm.DB, competition models.Competition, want int, logger *slog.Logger) error {
	var existing []models.CompetitionTeam
	if err := tx.Where("competition_id = ?", competition.ID).Find(&existing).Error; err != nil {
		return fmt.Errorf("yarışma grupları: %w", err)
	}
	if len(existing) > want {
		logger.Info("yarışmada istenenden fazla grup var; fazlalar silinmedi", "mevcut", len(existing), "istenen", want)
	}
	usedPos := map[int16]bool{}
	usedColor := map[string]bool{}
	for _, t := range existing {
		usedPos[t.Position] = true
		usedColor[t.Color] = true
	}
	for i, have := 0, len(existing); have < want && i < maxTeams; i++ {
		pos := int16(i)
		id := canonicalIdentity(i)
		if usedPos[pos] || usedColor[id.Color] {
			continue
		}
		code, err := uniqueJoinCode(tx)
		if err != nil {
			return err
		}
		team := models.CompetitionTeam{
			CompetitionID:     competition.ID,
			Position:          pos,
			Name:              models.LocalizedText{models.LocaleTR: fmt.Sprintf("Grup %d", i+1), models.LocaleEN: fmt.Sprintf("Group %d", i+1)},
			Color:             id.Color,
			Shape:             id.Shape,
			Fill:              id.Fill,
			JoinCode:          code,
			JoinCodeRotatedAt: time.Now().UTC(),
		}
		if err := tx.Create(&team).Error; err != nil {
			return fmt.Errorf("grup oluşturma: %w", err)
		}
		have++
	}
	return nil
}

func uniqueJoinCode(tx *gorm.DB) (string, error) {
	for i := 0; i < joinCodeTry; i++ {
		code, err := generateJoinCode()
		if err != nil {
			return "", err
		}
		var n int64
		if err := tx.Model(&models.CompetitionTeam{}).Where("join_code = ?", code).Count(&n).Error; err != nil {
			return "", fmt.Errorf("grup kodu sorgusu: %w", err)
		}
		if n == 0 {
			return code, nil
		}
	}
	return "", errors.New("benzersiz grup kodu üretilemedi")
}

// ensureDemoQuestions quiz'e want kadar soru ekler; mevcut sorular değiştirilmez. Toplam soru
// sayısını döner.
func ensureDemoQuestions(tx *gorm.DB, quiz models.Quiz, want int, logger *slog.Logger) (int, error) {
	var n int64
	if err := tx.Model(&models.Question{}).Where("quiz_id = ?", quiz.ID).Count(&n).Error; err != nil {
		return 0, fmt.Errorf("soru sayısı: %w", err)
	}
	if int(n) > want {
		logger.Info("quiz'de istenenden fazla soru var; fazlalar silinmedi", "mevcut", n, "istenen", want)
	}
	for pos := int(n); pos < want; pos++ {
		q, opts := services.DemoQuestion(quiz.ID, pos)
		if err := tx.Create(&q).Error; err != nil {
			return 0, fmt.Errorf("soru oluşturma: %w", err)
		}
		if err := tx.Create(&opts).Error; err != nil {
			return 0, fmt.Errorf("şık oluşturma: %w", err)
		}
	}
	return max(int(n), want), nil
}

func loadSummaryTeams(tx *gorm.DB, competitionID uuid.UUID) ([]summaryTeam, error) {
	var rows []models.CompetitionTeam
	if err := tx.Where("competition_id = ?", competitionID).Order("position").Find(&rows).Error; err != nil {
		return nil, fmt.Errorf("özet grupları: %w", err)
	}
	out := make([]summaryTeam, 0, len(rows))
	for _, r := range rows {
		out = append(out, summaryTeam{
			Position: r.Position,
			Code:     displayJoinCode(r.JoinCode),
			Name:     r.Name[models.LocaleTR],
			Color:    r.Color,
			Shape:    r.Shape,
			Fill:     r.Fill,
		})
	}
	return out, nil
}

// printSummary demo özetini yazar. Bu çıktı yalnızca yerel geliştirme içindir; grup kodları
// "hazır gruplar" modunda açılan oyunlar için geçerlidir.
func printSummary(w io.Writer, s demoSummary) {
	state := "mevcut"
	if s.Created {
		state = "oluşturuldu"
	}
	fmt.Fprintf(w, "Demo quiz %s: %s (id %s)\n", state, demoTitle, s.QuizID)
	fmt.Fprintf(w, "Demo yarışma: %s (id %s)\n", demoTitle, s.CompetitionID)
	fmt.Fprintf(w, "Sorular: %d\n", s.Questions)
	fmt.Fprintln(w, "Hazır gruplar (teams modu kodları):")
	for _, t := range s.Teams {
		fmt.Fprintf(w, "  %d  %s  %s  (%s, %s, %s)\n", t.Position+1, t.Code, t.Name, t.Color, t.Shape, t.Fill)
	}
}
