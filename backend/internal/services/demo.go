package services

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Canlı demo (PC §3.3, S52): yerleşik geçici quiz'le ya da hesabın kendi quiz'i veya yarışmasıyla açılan gerçek
// oyun. Kurallar öbür oyunlarla aynıdır; yalnız listelerde görünmez ve kapanınca silinir. Kaynağa dokunulmaz.

const (
	demoQuizQuestions = 6
	demoTimeSec       = 20 // PC §3.8 varsayılanı
	demoPoints        = 10 // PC §3.8 varsayılanı
	demoOptCount      = 4
	// demoMaxAge sekmesi kapanıp silinmeden kalan demonun ömrüdür.
	demoMaxAge = 3 * time.Hour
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

// DemoQuestion havuzun pos'uncu sorusunu ve şıklarını üretir (geliştirme seed'i de kullanır).
func DemoQuestion(quizID uuid.UUID, pos int) (models.Question, []models.Option) {
	dq := demoBank[pos]
	q := models.Question{ID: uuid.New(), QuizID: quizID, Position: int16(pos), Type: "multiple_choice",
		Text:         models.LocalizedText{models.LocaleTR: dq.TextTR, models.LocaleEN: dq.TextEN},
		TimeLimitSec: demoTimeSec, Points: demoPoints}
	correct := pos % demoOptCount
	opts := make([]models.Option, demoOptCount)
	w := 0
	for j := range opts {
		tr, en := dq.CorrectTR, dq.CorrectEN
		if j != correct {
			tr, en = dq.WrongTR[w], dq.WrongEN[w]
			w++
		}
		opts[j] = models.Option{QuestionID: q.ID, Position: int16(j), IsCorrect: j == correct,
			Text: models.LocalizedText{models.LocaleTR: tr, models.LocaleEN: en}}
	}
	return q, opts
}

// DemoInput demonun kaynağıdır; ikisi de boşsa yerleşik demo quiz'i Lang diliyle kurulur.
type DemoInput struct {
	Lang          string
	QuizID        *uuid.UUID
	CompetitionID *uuid.UUID
}

// DemoBot yarışma demosundaki bir grubun oyuncu belirtecidir. Belirteç kartla alınmaz: kart, yarışmanın açık
// gerçek oyununa geçerdi.
type DemoBot struct {
	TeamID uuid.UUID `json:"team_id"`
	Token  string    `json:"token"`
}

// StartDemo hesabın önceki demosunu siler, yenisini açar. Kaynak başka hesabınsa yalnız Keşfet'te görünen quiz olabilir,
// yoksa ErrNotFound; o oyunun sahibi demoyu açan hesaptır.
func (s *Studio) StartDemo(ctx context.Context, owner uuid.UUID, in DemoInput, cl Client) (*OpenGameResult, error) {
	if in.QuizID != nil && in.CompetitionID != nil {
		return nil, ErrValidation
	}
	kind, source := repository.OwnedQuiz, in.QuizID
	if in.CompetitionID != nil {
		kind, source = repository.OwnedCompetition, in.CompetitionID
	}
	var demoOwner *uuid.UUID
	if source != nil {
		of, found, err := s.store.Repo(ctx).OwnerOf(kind, *source)
		if err != nil {
			return nil, err
		}
		if !found || of == nil {
			return nil, ErrNotFound
		}
		if *of != owner {
			if in.QuizID == nil {
				return nil, ErrNotFound
			}
			if err := s.canDemoShared(ctx, owner, *source); err != nil {
				return nil, err
			}
			demoOwner = &owner
		}
	}
	if err := s.EndDemo(ctx, owner); err != nil {
		return nil, err
	}
	if source == nil {
		id, err := s.createDemoQuiz(ctx, owner, in.Lang)
		if err != nil {
			return nil, fmt.Errorf("create demo quiz: %w", err)
		}
		source = &id
	}
	return s.OpenGame(ctx, *source, OpenGameInput{Competition: in.CompetitionID != nil, RequestID: uuid.New(), demo: true, demoOwner: demoOwner}, cl)
}

// canDemoShared hesabın Keşfet yetkisini ve quiz'in görünürlüğünü denetler; ikisi de aynı ErrNotFound'dur.
func (s *Studio) canDemoShared(ctx context.Context, account, quiz uuid.UUID) error {
	r, now := s.store.Repo(ctx), s.clock.Now().UTC()
	u, err := r.FindUserByID(account)
	if err != nil {
		return mapRepoErr(err)
	}
	caps, err := loadCapabilities(r, u, now, 0) // medya kotası burada kullanılmaz
	if err != nil {
		return err
	}
	if !caps.Explore {
		return ErrNotFound
	}
	_, err = r.FindVisibleQuiz(quiz, now)
	return mapRepoErr(err)
}

// dropPrivateThemes quiz'in, soruların ve slaytların özel temalarını kaldırır: Keşfet demosunda sahibin teması görünmez.
func (p *gamePlan) dropPrivateThemes(r *repository.Repo) error {
	refs := []**uuid.UUID{&p.game.ThemeID}
	for _, qs := range p.questions {
		for i := range qs {
			refs = append(refs, &qs[i].ThemeID)
		}
	}
	for _, ss := range p.slides {
		for i := range ss {
			refs = append(refs, &ss[i].ThemeID)
		}
	}
	ids := make([]*uuid.UUID, len(refs))
	for i, ref := range refs {
		ids[i] = *ref
	}
	system, err := systemThemes(r, ids)
	if err != nil {
		return err
	}
	for _, ref := range refs {
		*ref = system(*ref)
	}
	return nil
}

// DeleteMedia medyayı siler. Onu yalnız başka hesapların Keşfet demosu kullanıyorsa o demolar kapatılır: sahibi göremediği
// bir oyun yüzünden dosyasını silemez kalmaz.
func (s *Studio) DeleteMedia(ctx context.Context, media *Media, id uuid.UUID) error {
	for {
		err := media.DeleteMedia(ctx, id)
		var used *mediaInDemoError
		if !errors.As(err, &used) {
			return err
		}
		for _, game := range used.games {
			g, err := s.store.Repo(ctx).FindGame(game)
			if errors.Is(err, repository.ErrNotFound) {
				continue
			}
			if err != nil {
				return err
			}
			if err := s.deleteDemoGame(ctx, *g, systemActor); err != nil {
				return err
			}
		}
	}
}

func (s *Studio) createDemoQuiz(ctx context.Context, owner uuid.UUID, lang string) (uuid.UUID, error) {
	if !models.IsSupportedLocale(lang) {
		lang = models.LocaleTR
	}
	now := s.clock.Now()
	quiz := &models.Quiz{ID: uuid.New(), OwnerID: owner, IsDemo: true,
		Title:          models.LocalizedText{models.LocaleTR: "Canlı demo", models.LocaleEN: "Live demo"},
		ContentLocales: models.StringArray{models.LocaleTR, models.LocaleEN}, DefaultLocale: lang,
		AnswerMode: models.ModePlayers, PlayersEnabled: true, GrandFinal: true, CreatedAt: now, UpdatedAt: now}
	return quiz.ID, s.store.InTx(ctx, func(r *repository.Repo) error {
		if err := r.CreateQuiz(quiz); err != nil {
			return err
		}
		for pos := range demoQuizQuestions {
			q, opts := DemoQuestion(quiz.ID, pos)
			if err := repository.CreateRows(r, []models.Question{q}); err != nil {
				return err
			}
			if err := repository.CreateRows(r, opts); err != nil {
				return err
			}
		}
		return nil
	})
}

// EndDemo hesabın demosunu bütün oturumlarıyla siler; demo yoksa bir şey yapmaz.
func (s *Studio) EndDemo(ctx context.Context, owner uuid.UUID) error {
	return s.deleteDemos(ctx, &owner, nil, AdminActor(owner))
}

// SweepDemos sekmesi kapanıp geride kalan demoları siler.
func (s *Studio) SweepDemos(ctx context.Context) {
	before := s.clock.Now().Add(-demoMaxAge)
	if err := s.deleteDemos(ctx, nil, &before, systemActor); err != nil {
		slog.ErrorContext(ctx, "delete old demos", "error", err)
	}
}

// deleteDemos demo oyunlarını, sonra yerleşik demo quiz'lerini siler. Birinin hatası ötekileri durdurmaz.
func (s *Studio) deleteDemos(ctx context.Context, owner *uuid.UUID, before *time.Time, actor Actor) error {
	r := s.store.Repo(ctx)
	games, err := r.ListDemoGames(owner, before)
	if err != nil {
		return err
	}
	var errs []error
	for _, g := range games {
		errs = append(errs, s.deleteDemoGame(ctx, g, actor))
	}
	quizzes, err := r.ListDemoQuizzes(owner, before)
	if err != nil {
		return errors.Join(append(errs, err)...)
	}
	for _, q := range quizzes {
		if err := s.DeleteQuiz(ctx, q.ID, q.Title[q.DefaultLocale]); err != nil && !errors.Is(err, ErrNotFound) {
			errs = append(errs, fmt.Errorf("delete demo quiz %s: %w", q.ID, err))
		}
	}
	return errors.Join(errs...)
}

// deleteDemoGame önce açık oyunu bitirir: süre sayacı durur, DeleteGame bağlı ekranlara iptal gönderir.
// Aynı demoyu silen başka istek (ikinci sekme, süpürme) araya girerse kayıt zaten yoktur.
func (s *Studio) deleteDemoGame(ctx context.Context, g models.Game, actor Actor) error {
	if g.Status == models.GameOpen {
		err := s.EndGame(ctx, g.ID, actor, false)
		if err != nil && !errors.Is(err, ErrNotFound) && !errors.Is(err, ErrInvalidStatus) {
			return fmt.Errorf("end demo game %s: %w", g.ID, err)
		}
	}
	if err := s.DeleteGame(ctx, g.ID, "DELETE"); err != nil && !errors.Is(err, ErrNotFound) {
		return fmt.Errorf("delete demo game %s: %w", g.ID, err)
	}
	return nil
}
