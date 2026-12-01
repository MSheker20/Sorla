package main

import (
	"errors"
	"fmt"
	"io"
	"log/slog"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

const (
	demoTitle    = "Sorla Demo"
	demoLockKey  = "sorla-seed-demo"
	demoTimeSec  = 20 // PC §3.8 varsayılanı
	demoPoints   = 10 // PC §3.8 varsayılanı
	demoOptCount = 4
	joinCodeTry  = 10
)

// demoQuestion yerleşik soru havuzunun bir kaydıdır. Doğru şık konumu seed sırasında pos%4 ile
// belirlenir; böylece doğru cevaplar A-D arasında dengeli dağılır.
type demoQuestion struct {
	TextTR, TextEN       string
	CorrectTR, CorrectEN string
	WrongTR, WrongEN     [3]string
}

var demoBank = []demoQuestion{
	{"Türkiye'nin başkenti neresidir?", "What is the capital of Turkey?",
		"Ankara", "Ankara",
		[3]string{"İstanbul", "İzmir", "Bursa"}, [3]string{"Istanbul", "Izmir", "Bursa"}},
	{"Dünyanın en büyük okyanusu hangisidir?", "Which is the largest ocean in the world?",
		"Pasifik Okyanusu", "Pacific Ocean",
		[3]string{"Atlantik Okyanusu", "Hint Okyanusu", "Arktik Okyanusu"}, [3]string{"Atlantic Ocean", "Indian Ocean", "Arctic Ocean"}},
	{"Güneş'e en yakın gezegen hangisidir?", "Which planet is closest to the Sun?",
		"Merkür", "Mercury",
		[3]string{"Venüs", "Mars", "Dünya"}, [3]string{"Venus", "Mars", "Earth"}},
	{"Bir su molekülünde kaç hidrojen atomu bulunur?", "How many hydrogen atoms does a water molecule contain?",
		"2", "2",
		[3]string{"1", "3", "4"}, [3]string{"1", "3", "4"}},
	{"'Suç ve Ceza' romanının yazarı kimdir?", "Who wrote the novel 'Crime and Punishment'?",
		"Dostoyevski", "Dostoevsky",
		[3]string{"Tolstoy", "Çehov", "Gogol"}, [3]string{"Tolstoy", "Chekhov", "Gogol"}},
	{"Artık yıl olmayan bir yılda kaç gün vardır?", "How many days does a non-leap year have?",
		"365", "365",
		[3]string{"360", "364", "366"}, [3]string{"360", "364", "366"}},
	{"Işığın boşluktaki hızı yaklaşık kaçtır?", "Approximately how fast does light travel in a vacuum?",
		"300.000 km/sn", "300,000 km/s",
		[3]string{"300 km/sn", "3.000 km/sn", "3.000.000 km/sn"}, [3]string{"300 km/s", "3,000 km/s", "3,000,000 km/s"}},
	{"Mona Lisa tablosu hangi ressama aittir?", "Which painter created the Mona Lisa?",
		"Leonardo da Vinci", "Leonardo da Vinci",
		[3]string{"Michelangelo", "Raphael", "Botticelli"}, [3]string{"Michelangelo", "Raphael", "Botticelli"}},
	{"Türkiye Cumhuriyeti hangi yıl ilan edilmiştir?", "In which year was the Republic of Turkey proclaimed?",
		"1923", "1923",
		[3]string{"1918", "1929", "1938"}, [3]string{"1918", "1929", "1938"}},
	{"Hangi gezegen 'Kızıl Gezegen' olarak bilinir?", "Which planet is known as the Red Planet?",
		"Mars", "Mars",
		[3]string{"Jüpiter", "Satürn", "Venüs"}, [3]string{"Jupiter", "Saturn", "Venus"}},
}

// demoSummary seed sonucunun stdout özetidir. PIN yalnızca bu çalıştırmada ayarlandıysa dolu olur.
type demoSummary struct {
	CompetitionID uuid.UUID
	Created       bool
	Status        string
	PINSet        bool
	PIN           string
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

// seedDemo demo yarışmayı idempotent oluşturur ya da tamamlar. Var olan kayıtlar silinmez, grup
// kodları yeniden üretilmez; eksik grup ve sorular eklenir. pinExplicit true ise host PIN'i
// verilen değere ayarlanır (aksi hâlde yalnızca hiç ayarlanmamışsa ayarlanır).
func seedDemo(db *gorm.DB, opts demoOptions, pinExplicit bool, logger *slog.Logger) (demoSummary, error) {
	var sum demoSummary
	err := db.Transaction(func(tx *gorm.DB) error {
		// Eşzamanlı iki çalıştırmanın mükerrer demo üretmesini önler.
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtext(?))", demoLockKey).Error; err != nil {
			return fmt.Errorf("demo kilidi: %w", err)
		}
		comp, created, err := findOrCreateDemoCompetition(tx)
		if err != nil {
			return err
		}
		stage, err := findOrCreateDemoStage(tx, comp)
		if err != nil {
			return err
		}
		editable := comp.Status == models.CompetitionDraft || comp.Status == models.CompetitionReady
		if err := ensureDemoTeams(tx, comp, stage, opts.Teams, editable, logger); err != nil {
			return err
		}
		if err := ensureDemoQuestions(tx, stage, opts.Questions, editable, logger); err != nil {
			return err
		}
		pinSet, err := ensureDemoPIN(tx, comp, opts.PIN, pinExplicit)
		if err != nil {
			return err
		}
		if err := markDemoReady(tx, &comp, stage, logger); err != nil {
			return err
		}
		teams, err := loadSummaryTeams(tx, stage.ID)
		if err != nil {
			return err
		}
		var qn int64
		if err := tx.Model(&models.Question{}).Where("stage_id = ?", stage.ID).Count(&qn).Error; err != nil {
			return fmt.Errorf("soru sayısı: %w", err)
		}
		sum = demoSummary{
			CompetitionID: comp.ID,
			Created:       created,
			Status:        comp.Status,
			PINSet:        pinSet,
			PIN:           "",
			Teams:         teams,
			Questions:     int(qn),
		}
		if pinSet {
			sum.PIN = opts.PIN
		}
		return nil
	})
	if err != nil {
		return demoSummary{}, err
	}
	return sum, nil
}

func findOrCreateDemoCompetition(tx *gorm.DB) (models.Competition, bool, error) {
	var comp models.Competition
	err := tx.Where("title ->> 'tr' = ?", demoTitle).Order("created_at").First(&comp).Error
	if err == nil {
		return comp, false, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return models.Competition{}, false, fmt.Errorf("demo yarışma sorgusu: %w", err)
	}
	comp = models.Competition{
		Title:          models.LocalizedText{models.LocaleTR: demoTitle, models.LocaleEN: demoTitle},
		Description:    models.LocalizedText{models.LocaleTR: "Geliştirme için örnek yarışma.", models.LocaleEN: "Sample competition for development."},
		Status:         models.CompetitionDraft,
		ContentLocales: models.StringArray{models.LocaleTR, models.LocaleEN},
		DefaultLocale:  models.LocaleTR,
		AnswerMode:     models.ModePlayers,
		PlayersEnabled: true, // GORM sıfır değeri (false) yazmasın diye açıkça verilir
	}
	if err := tx.Create(&comp).Error; err != nil {
		return models.Competition{}, false, fmt.Errorf("demo yarışma oluşturma: %w", err)
	}
	return comp, true, nil
}

func findOrCreateDemoStage(tx *gorm.DB, comp models.Competition) (models.Stage, error) {
	var stage models.Stage
	err := tx.Where("competition_id = ? AND position = 0", comp.ID).First(&stage).Error
	if err == nil {
		return stage, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return models.Stage{}, fmt.Errorf("demo etap sorgusu: %w", err)
	}
	stage = models.Stage{
		CompetitionID: comp.ID,
		Position:      0,
		Title:         models.LocalizedText{models.LocaleTR: "1. Etap", models.LocaleEN: "Stage 1"},
		ScoringRule:   "fixed",
		Status:        models.StagePending,
	}
	if err := tx.Create(&stage).Error; err != nil {
		return models.Stage{}, fmt.Errorf("demo etap oluşturma: %w", err)
	}
	return stage, nil
}

// ensureDemoTeams etapa want kadar grup bağlar. Mevcut grupların kodu ve kimliği değişmez; eksikler
// kanonik sıradaki boş kimliklerle ve yeni kodlarla eklenir; fazlalar silinmez.
func ensureDemoTeams(tx *gorm.DB, comp models.Competition, stage models.Stage, want int, editable bool, logger *slog.Logger) error {
	var sts []models.StageTeam
	if err := tx.Where("stage_id = ?", stage.ID).Find(&sts).Error; err != nil {
		return fmt.Errorf("etap grupları: %w", err)
	}
	if len(sts) > want {
		logger.Info("etapta istenenden fazla grup var; fazlalar silinmedi", "mevcut", len(sts), "istenen", want)
		return nil
	}
	if len(sts) == want {
		return nil
	}
	if !editable {
		return fmt.Errorf("yarışma %q durumunda; grup eklenemez", comp.Status)
	}

	var existing []models.Team
	if err := tx.Where("competition_id = ?", comp.ID).Find(&existing).Error; err != nil {
		return fmt.Errorf("yarışma grupları: %w", err)
	}
	used := map[teamIdentity]bool{}
	usedColors := map[string]bool{}
	for _, t := range existing {
		id := teamIdentity{Color: t.Color, Shape: t.Shape, Fill: t.Fill}
		used[id] = true
		usedColors[t.Color] = true
	}
	usedPos := map[int16]bool{}
	for _, st := range sts {
		usedPos[st.Position] = true
	}

	for len(sts) < want {
		id, err := nextFreeIdentity(used, usedColors)
		if err != nil {
			return err
		}
		pos := int16(0)
		for usedPos[pos] {
			pos++
		}
		code, err := uniqueJoinCode(tx)
		if err != nil {
			return err
		}
		team := models.Team{
			CompetitionID:     comp.ID,
			Name:              models.LocalizedText{models.LocaleTR: fmt.Sprintf("Grup %d", pos+1), models.LocaleEN: fmt.Sprintf("Group %d", pos+1)},
			Color:             id.Color,
			Shape:             id.Shape,
			Fill:              id.Fill,
			JoinCode:          code,
			JoinCodeRotatedAt: time.Now().UTC(),
		}
		if err := tx.Create(&team).Error; err != nil {
			return fmt.Errorf("grup oluşturma: %w", err)
		}
		st := models.StageTeam{
			StageID:  stage.ID,
			TeamID:   team.ID,
			Position: pos,
			Status:   models.StageTeamActive,
			Entry:    models.EntryManual,
		}
		if err := tx.Create(&st).Error; err != nil {
			return fmt.Errorf("etap grubu oluşturma: %w", err)
		}
		used[id] = true
		usedColors[id.Color] = true
		usedPos[pos] = true
		sts = append(sts, st)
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
		if err := tx.Model(&models.Team{}).Where("join_code = ?", code).Count(&n).Error; err != nil {
			return "", fmt.Errorf("grup kodu sorgusu: %w", err)
		}
		if n == 0 {
			return code, nil
		}
	}
	return "", errors.New("benzersiz grup kodu üretilemedi")
}

// ensureDemoQuestions etapa want kadar soru ekler; mevcut sorular değiştirilmez.
func ensureDemoQuestions(tx *gorm.DB, stage models.Stage, want int, editable bool, logger *slog.Logger) error {
	var n int64
	if err := tx.Model(&models.Question{}).Where("stage_id = ?", stage.ID).Count(&n).Error; err != nil {
		return fmt.Errorf("soru sayısı: %w", err)
	}
	if int(n) >= want {
		if int(n) > want {
			logger.Info("etapta istenenden fazla soru var; fazlalar silinmedi", "mevcut", n, "istenen", want)
		}
		return nil
	}
	if !editable {
		return errors.New("yarışma düzenlenemez durumda; soru eklenemez")
	}
	for pos := int(n); pos < want; pos++ {
		if err := createDemoQuestion(tx, stage, pos, demoBank[pos]); err != nil {
			return err
		}
	}
	return nil
}

func createDemoQuestion(tx *gorm.DB, stage models.Stage, pos int, dq demoQuestion) error {
	q := models.Question{
		StageID:      stage.ID,
		Position:     int16(pos),
		Type:         "multiple_choice",
		Text:         models.LocalizedText{models.LocaleTR: dq.TextTR, models.LocaleEN: dq.TextEN},
		TimeLimitSec: demoTimeSec,
		Points:       demoPoints,
	}
	if err := tx.Create(&q).Error; err != nil {
		return fmt.Errorf("soru oluşturma: %w", err)
	}
	correct := pos % demoOptCount
	opts := make([]models.Option, 0, demoOptCount)
	w := 0
	for j := 0; j < demoOptCount; j++ {
		o := models.Option{QuestionID: q.ID, Position: int16(j), IsCorrect: j == correct}
		if j == correct {
			o.Text = models.LocalizedText{models.LocaleTR: dq.CorrectTR, models.LocaleEN: dq.CorrectEN}
		} else {
			o.Text = models.LocalizedText{models.LocaleTR: dq.WrongTR[w], models.LocaleEN: dq.WrongEN[w]}
			w++
		}
		opts = append(opts, o)
	}
	if err := tx.Create(&opts).Error; err != nil {
		return fmt.Errorf("şık oluşturma: %w", err)
	}
	return nil
}

// ensureDemoPIN host PIN'ini ayarlar. Hiç ayarlı değilse ya da pinExplicit ise yazar; aksi hâlde
// mevcut PIN'e dokunmaz ve false döner.
func ensureDemoPIN(tx *gorm.DB, comp models.Competition, pin string, pinExplicit bool) (bool, error) {
	if comp.HostPINHash != nil && !pinExplicit {
		return false, nil
	}
	hash, err := hashHostPIN(pin)
	if err != nil {
		return false, err
	}
	now := time.Now().UTC()
	if err := tx.Model(&models.Competition{}).Where("id = ?", comp.ID).Updates(map[string]any{
		"host_pin_hash":         hash,
		"host_pin_set_at":       now,
		"host_pin_failed_count": 0,
		"host_pin_locked_until": nil,
		"updated_at":            now,
	}).Error; err != nil {
		return false, fmt.Errorf("host PIN yazma: %w", err)
	}
	// PIN yeniden belirlenince IP başına sayaç ve kilitler de sıfırlanır (PC §9.3).
	if err := tx.Where("competition_id = ?", comp.ID).Delete(&models.HostPINAttempt{}).Error; err != nil {
		return false, fmt.Errorf("host PIN denemeleri temizleme: %w", err)
	}
	return true, nil
}

// markDemoReady taslak demoyu PC §3.3 doğrulamasından geçerse ready yapar. Geçemezse uyarı loglar
// ve taslakta bırakır. ready/live/finished/archived durumlarına dokunmaz.
func markDemoReady(tx *gorm.DB, comp *models.Competition, stage models.Stage, logger *slog.Logger) error {
	if comp.Status != models.CompetitionDraft {
		return nil
	}
	problems, err := readinessProblems(tx, *comp, stage)
	if err != nil {
		return err
	}
	if len(problems) > 0 {
		logger.Warn("demo yarışma hazır (ready) yapılamadı", "sorunlar", problems)
		return nil
	}
	if err := tx.Model(&models.Competition{}).Where("id = ?", comp.ID).Updates(map[string]any{
		"status":     models.CompetitionReady,
		"updated_at": time.Now().UTC(),
	}).Error; err != nil {
		return fmt.Errorf("yarışma ready: %w", err)
	}
	comp.Status = models.CompetitionReady
	return nil
}

// readinessProblems PC §3.3 ready doğrulamasının seed için gereken alt kümesini denetler:
// varsayılan dilde başlık, ilk etapta en az 2 aktif grup, her soruda 2-6 şık ve tam 1 doğru şık.
func readinessProblems(tx *gorm.DB, comp models.Competition, stage models.Stage) ([]string, error) {
	var problems []string
	if comp.Title[comp.DefaultLocale] == "" {
		problems = append(problems, "varsayılan dilde başlık yok")
	}
	var active int64
	if err := tx.Model(&models.StageTeam{}).Where("stage_id = ? AND status = ?", stage.ID, models.StageTeamActive).Count(&active).Error; err != nil {
		return nil, fmt.Errorf("aktif grup sayısı: %w", err)
	}
	if active < minTeams {
		problems = append(problems, "ilk etapta en az 2 grup gerekli")
	}
	type qStat struct {
		ID      string
		Options int64
		Correct int64
	}
	var stats []qStat
	if err := tx.Raw(`SELECT q.id::text AS id, COUNT(o.id) AS options,
		COUNT(o.id) FILTER (WHERE o.is_correct) AS correct
		FROM questions q LEFT JOIN options o ON o.question_id = q.id
		WHERE q.stage_id = ? GROUP BY q.id`, stage.ID).Scan(&stats).Error; err != nil {
		return nil, fmt.Errorf("soru denetimi: %w", err)
	}
	if len(stats) == 0 {
		problems = append(problems, "etapta soru yok")
	}
	for _, s := range stats {
		if s.Options < 2 || s.Options > 6 || s.Correct != 1 {
			problems = append(problems, fmt.Sprintf("soru %s: şık sayısı %d, doğru şık %d", s.ID, s.Options, s.Correct))
		}
	}
	return problems, nil
}

func loadSummaryTeams(tx *gorm.DB, stageID uuid.UUID) ([]summaryTeam, error) {
	var rows []struct {
		Position int16
		JoinCode string
		NameTR   string
		Color    string
		Shape    string
		Fill     string
	}
	if err := tx.Table("stage_teams").
		Select("stage_teams.position AS position, teams.join_code AS join_code, teams.name ->> 'tr' AS name_tr, teams.color AS color, teams.shape AS shape, teams.fill AS fill").
		Joins("JOIN teams ON teams.id = stage_teams.team_id").
		Where("stage_teams.stage_id = ?", stageID).
		Order("stage_teams.position").
		Scan(&rows).Error; err != nil {
		return nil, fmt.Errorf("özet grupları: %w", err)
	}
	out := make([]summaryTeam, 0, len(rows))
	for _, r := range rows {
		out = append(out, summaryTeam{
			Position: r.Position,
			Code:     displayJoinCode(r.JoinCode),
			Name:     r.NameTR,
			Color:    r.Color,
			Shape:    r.Shape,
			Fill:     r.Fill,
		})
	}
	return out, nil
}

// printSummary demo özetini yazar. Bu çıktı yalnızca yerel geliştirme içindir.
func printSummary(w io.Writer, s demoSummary) {
	state := "mevcut"
	if s.Created {
		state = "oluşturuldu"
	}
	fmt.Fprintf(w, "Demo yarışma %s: %s (id %s, durum %s)\n", state, demoTitle, s.CompetitionID, s.Status)
	if s.PINSet {
		fmt.Fprintf(w, "Host PIN (bu çalıştırmada ayarlandı): %s\n", s.PIN)
	} else {
		fmt.Fprintln(w, "Host PIN: mevcut, değiştirilmedi (yeniden ayarlamak için --pin kullanın)")
	}
	fmt.Fprintf(w, "Sorular: %d\n", s.Questions)
	fmt.Fprintln(w, "Gruplar:")
	for _, t := range s.Teams {
		fmt.Fprintf(w, "  %d  %s  %s  (%s, %s, %s)\n", t.Position+1, t.Code, t.Name, t.Color, t.Shape, t.Fill)
	}
}
