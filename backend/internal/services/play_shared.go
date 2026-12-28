package services

import (
	"context"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/google/uuid"
)

// playOwn play görünümünün gruba özel alanlarını üretmeye yarayan ham veridir. Bütün grupların cevabını
// taşır, bu yüzden paket dışına çıkmaz: dışarıya yalnız PlayShared.ForTeam'in seçtiği grup verilir.
type playOwn struct {
	answers    []models.Answer
	correct    map[uuid.UUID]bool // cevap kimliği → doğru mu; yalnız açılmış ve oylama olmayan soruda dolu
	deltas     map[uuid.UUID]int  // yalnız açılmış soruda ve puanlar açıkken dolu
	open       bool               // oyuncular şu an cevap verebilir
	tiebreak   models.StringArray // eşitlik turunda cevap verebilen gruplar; nil ise herkes
	summary    *GameSummary       // yalnız oyun bitince ve puanlar açıkken
	grandFinal bool
	endedAt    *time.Time
}

// PlayShared play görünümünün oyundaki bütün gruplar için ortak kısmıdır. Üretildikten sonra değişmez;
// eşzamanlı isteklerce paylaşılabilir.
type PlayShared struct {
	view PublicView
	own  playOwn
}

// PlayShared ortak görünümü bir kez üretir; gruplara ForTeam ile ayrılır.
func (g *Game) PlayShared(ctx context.Context, sessionID uuid.UUID, lang string) (*PlayShared, error) {
	p := &PlayShared{}
	v, err := g.publicState(ctx, sessionID, AudiencePlay, lang, &p.own)
	if err != nil {
		return nil, err
	}
	p.view = *v
	return p, nil
}

// ThemeID geçerli sorunun kendi teması; nil ise oyunun teması.
func (p *PlayShared) ThemeID() *uuid.UUID { return p.view.ThemeID }

// ForTeam görünümü tek gruba ayırır: yalnız o grubun cevabı, puanı ve özeti eklenir.
func (p *PlayShared) ForTeam(teamID uuid.UUID) *PublicView {
	v := p.view
	for _, a := range p.own.answers {
		if a.TeamID != teamID {
			continue
		}
		v.OwnAnswer = &OwnAnswer{OptionID: a.OptionID, Value: a.NumericValue, AcceptedAt: a.AcceptedAt}
		if c, ok := p.own.correct[a.ID]; ok {
			v.OwnAnswer.Correct = &c
		}
	}
	v.PlayerMayAnswer = p.own.open && v.OwnAnswer == nil && (p.own.tiebreak == nil || p.own.tiebreak.Contains(teamID.String()))
	if d, ok := p.own.deltas[teamID]; ok {
		v.QuestionDeltas = map[uuid.UUID]int{teamID: d}
	}
	if sum := p.own.summary; sum != nil {
		for _, t := range sum.Teams {
			if t.TeamID != teamID {
				continue
			}
			v.Won = p.own.grandFinal && t.Rank != nil && *t.Rank == 1 && t.Questions > 0
			v.OwnSummary = &OwnSummary{TeamFinding: t, TeamCount: sum.TeamCount, FinishedAt: p.own.endedAt}
			// Herkesin bildiği soru "en zor" diye övülmez.
			v.OwnSummary.KnewHardest = t.KnewHardest && contains(sum.Views(), models.FinalHardest)
			if sum.Hardest != nil {
				v.OwnSummary.HardestOrdinal, v.OwnSummary.HardestCorrect = sum.Hardest.Ordinal, sum.Hardest.Correct
			}
		}
	}
	return &v
}

// PhoneShowsStandings telefon ekranında öteki grupları içeren bir sıralama ("3 / 12" ya da liste) var mı.
// Yoksa öteki grupların satırı gönderilmez ve yeni grup katılınca telefonlar uyandırılmaz. Yarışmacı ekranı
// kapalıyken soru sırasında da sıra kartı görünür. Ekranların karşılığı: frontend features/play/PlayScreen.tsx.
func PhoneShowsStandings(status string, playersDisabled bool) bool {
	switch status {
	case models.StatusLobby, models.StatusSlideShown:
		return false
	case models.StatusQuestionShown, models.StatusAnswering, models.StatusPaused, models.StatusLocked, models.StatusRevealed:
		return playersDisabled
	}
	return true
}
