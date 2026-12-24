package services

import (
	"context"
	"errors"
	"strings"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya durum DTO'larının ihtiyaç duyduğu yardımcı okumaları içerir: grup/tema/medya
// rehberi, medya URL çözümlemesi, oturum seçimi ve player'ın cevap verebilirlik kararı.
// Doğru cevap içeren hiçbir alan burada yoktur.

// ThemeSoundPrefix temanın yalnızca display'e verilen ses yuvalarının ön ekidir (S25).
const ThemeSoundPrefix = "sound_"

// TeamInfo bir etaptaki grubun görünür kimliğidir.
type TeamInfo struct {
	ID               uuid.UUID
	Number           int // StageTeam.position + 1
	Name             models.LocalizedText
	Color            string
	Shape            string
	Fill             string
	LogoAssetID      *uuid.UUID
	Status           string
	ConnectedDevices int
	Offline          bool // telefonundan bir süredir haber yok (yalnız host ve display doldurur)
}

// ThemeInfo tema renkleri, yazı tipi ve varlık kimlikleridir (kind → medya kimliği).
type ThemeInfo struct {
	Colors     models.JSON
	FontFamily string
	Style      string
	Assets     map[string]uuid.UUID
}

// Directory oturumun grup, tema ve oyun bilgisidir.
type Directory struct {
	GameID         uuid.UUID
	Title          models.LocalizedText
	JoinMode       string
	Status         string // oyun durumu: open | finished
	PIN            string // yalnız açık girişte ve oyun açıkken
	JoinClosed     bool   // host yeni grup katılımını kapattı
	DefaultLocale  string
	ContentLocales []string
	Teams          []TeamInfo // StageTeam sırasıyla
	Theme          *ThemeInfo // yoksa nil
}

// MediaIDs rehberin gerektirdiği medya kimliklerini döner; includeSounds false ise ses
// yuvaları hariçtir (play/host ses almaz).
func (d *Directory) MediaIDs(includeSounds bool) []uuid.UUID {
	var ids []uuid.UUID
	for _, t := range d.Teams {
		if t.LogoAssetID != nil {
			ids = append(ids, *t.LogoAssetID)
		}
	}
	if d.Theme != nil {
		for kind, id := range d.Theme.Assets {
			if !includeSounds && strings.HasPrefix(kind, ThemeSoundPrefix) {
				continue
			}
			ids = append(ids, id)
		}
	}
	return ids
}

// Directory oyunun rehberini üretir. stageID uuid.Nil ise (oturum yok) grup listesi boştur.
// devices false ise bağlı cihaz sayıları sorgulanmaz (ConnectedDevices 0 kalır; play kullanmaz).
// themeID geçerli sorunun kendi temasıdır (PublicView.ThemeID); nil ise oyunun teması verilir.
func (g *Game) Directory(ctx context.Context, gameID, stageID uuid.UUID, devices bool, themeID *uuid.UUID) (*Directory, error) {
	r := g.store.Repo(ctx)
	comp, err := r.FindGame(gameID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	d := &Directory{GameID: comp.ID, Title: comp.Title, JoinMode: comp.JoinMode, Status: comp.Status, JoinClosed: comp.JoinClosed, DefaultLocale: comp.DefaultLocale,
		ContentLocales: []string(comp.ContentLocales)}
	if comp.PIN != nil {
		d.PIN = *comp.PIN
	}
	var sts []models.StageTeam
	if stageID != uuid.Nil {
		if sts, err = r.ListStageTeams(stageID); err != nil {
			return nil, err
		}
	}
	ids := make([]uuid.UUID, 0, len(sts))
	for _, st := range sts {
		ids = append(ids, st.TeamID)
	}
	teams, err := r.ListTeamsByIDs(ids)
	if err != nil {
		return nil, err
	}
	byID := map[uuid.UUID]models.GameTeam{}
	for _, t := range teams {
		byID[t.ID] = t
	}
	counts := map[uuid.UUID]int{}
	if devices {
		if counts, err = r.CountActiveDevicesByTeam(ids); err != nil {
			return nil, err
		}
	}
	for _, st := range sts {
		t, ok := byID[st.TeamID]
		if !ok {
			continue
		}
		d.Teams = append(d.Teams, TeamInfo{ID: t.ID, Number: int(st.Position) + 1, Name: t.Name, Color: t.Color,
			Shape: t.Shape, Fill: t.Fill, LogoAssetID: t.LogoAssetID, Status: st.Status, ConnectedDevices: counts[t.ID]})
	}
	if themeID == nil {
		themeID = comp.ThemeID
	}
	if themeID != nil {
		th, err := r.FindTheme(*themeID)
		if err != nil && !errors.Is(err, repository.ErrNotFound) {
			return nil, err
		}
		if err == nil {
			assets, err := r.ListThemeAssets(th.ID)
			if err != nil {
				return nil, err
			}
			ti := &ThemeInfo{Colors: th.Colors, FontFamily: th.FontFamily, Style: th.Style, Assets: map[string]uuid.UUID{}}
			for _, a := range assets {
				ti.Assets[a.Kind] = a.MediaAssetID
			}
			d.Theme = ti
		}
	}
	return d, nil
}

// MediaURLs medya kimliklerini herkese açık URL'ye çözer: /uploads/<ilk 2 hex>/<storage_key> (PC §3.10).
// Bulunamayan kimlikler haritada yoktur.
func (g *Game) MediaURLs(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]string, error) {
	out := map[uuid.UUID]string{}
	if len(ids) == 0 {
		return out, nil
	}
	seen := map[uuid.UUID]bool{}
	uniq := make([]uuid.UUID, 0, len(ids))
	for _, id := range ids {
		if !seen[id] {
			seen[id] = true
			uniq = append(uniq, id)
		}
	}
	assets, err := g.store.Repo(ctx).ListMediaAssets(uniq)
	if err != nil {
		return nil, err
	}
	for _, a := range assets {
		key := a.StorageKey
		if len(key) < 2 {
			continue
		}
		out[a.ID] = "/uploads/" + key[:2] + "/" + key
	}
	return out, nil
}

// MediaIDs görünümün soru ve şık medya kimlikleridir (display dışı görünümde ses zaten boştur).
func (v *PublicView) MediaIDs() []uuid.UUID {
	var ids []uuid.UUID
	if v.Slide != nil && v.Slide.ImageAssetID != nil {
		ids = append(ids, *v.Slide.ImageAssetID)
	}
	if v.Champion != nil && v.Champion.ImageAssetID != nil {
		ids = append(ids, *v.Champion.ImageAssetID)
	}
	if v.Question == nil {
		return ids
	}
	if v.Question.ImageAssetID != nil {
		ids = append(ids, *v.Question.ImageAssetID)
	}
	if v.Question.AudioAssetID != nil {
		ids = append(ids, *v.Question.AudioAssetID)
	}
	for _, o := range v.Question.Options {
		if o.AudioAssetID != nil {
			ids = append(ids, *o.AudioAssetID)
		}
	}
	return append(ids, v.Question.Versus.mediaIDs()...)
}

func (v *VersusView) mediaIDs() []uuid.UUID {
	var ids []uuid.UUID
	if v == nil {
		return nil
	}
	for _, e := range v.Entries {
		if e.ImageAssetID != nil {
			ids = append(ids, *e.ImageAssetID)
		}
	}
	return ids
}

// MediaIDs host görünümünün görsel kimlikleridir; host ses indirmez (S25).
func (v *HostView) MediaIDs() []uuid.UUID {
	var ids []uuid.UUID
	if v.Question != nil && v.Question.ImageAssetID != nil {
		ids = append(ids, *v.Question.ImageAssetID)
	}
	if v.Question != nil {
		ids = append(ids, v.Question.Versus.mediaIDs()...)
	}
	if v.Champion != nil && v.Champion.ImageAssetID != nil {
		ids = append(ids, *v.Champion.ImageAssetID)
	}
	for _, sl := range []*SlideView{v.Slide, v.NextSlide} {
		if sl != nil && sl.ImageAssetID != nil {
			ids = append(ids, *sl.ImageAssetID)
		}
	}
	return ids
}

// SessionGameID oturumun oyununu döner (host kapsam kontrolü; tembel kapanış yapmaz).
func (g *Game) SessionGameID(ctx context.Context, sessionID uuid.UUID) (uuid.UUID, error) {
	s, err := g.store.Repo(ctx).FindSession(sessionID)
	if err != nil {
		return uuid.Nil, mapRepoErr(err)
	}
	return s.GameID, nil
}

// OpenSession yarışmanın açık oturumunu döner; yoksa (nil, nil).
func (g *Game) OpenSession(ctx context.Context, gameID uuid.UUID) (*models.GameSession, error) {
	s, err := g.store.Repo(ctx).FindOpenSession(gameID)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, nil
	}
	return s, err
}

// LatestSession yarışmanın en son oturumunu (açık, bitmiş ya da iptal) döner; yoksa (nil, nil).
func (g *Game) LatestSession(ctx context.Context, gameID uuid.UUID) (*models.GameSession, error) {
	s, err := g.store.Repo(ctx).FindLatestSession(gameID)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, nil
	}
	return s, err
}

// FinalSession biten oyunun son etap oturumudur (host özeti); oyun bitmediyse (nil, nil).
func (g *Game) FinalSession(ctx context.Context, gameID uuid.UUID) (*models.GameSession, error) {
	comp, err := g.store.Repo(ctx).FindGame(gameID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if comp.Status != models.GameFinished {
		return nil, nil
	}
	s, err := g.LatestSession(ctx, gameID)
	if err != nil || s == nil || s.Status != models.StatusFinished {
		return nil, err
	}
	return s, nil
}

// TeamInfo tek grubun kimliğini döner (oturum yokken player'ın kendi grubu için); Number 0'dır.
func (g *Game) TeamInfo(ctx context.Context, teamID uuid.UUID) (*TeamInfo, error) {
	t, err := g.store.Repo(ctx).FindTeam(teamID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	return &TeamInfo{ID: t.ID, Name: t.Name, Color: t.Color, Shape: t.Shape, Fill: t.Fill, LogoAssetID: t.LogoAssetID}, nil
}

// QuestionCount etaptaki toplam soru sayısını döner.
func (g *Game) QuestionCount(ctx context.Context, stageID uuid.UUID) (int64, error) {
	return g.store.Repo(ctx).CountGameQuestions(stageID)
}

// OverviewStage host özetindeki etap satırı.
type OverviewStage struct {
	ID            uuid.UUID
	Title         models.LocalizedText
	Status        string
	AdvanceCount  *int16
	CarryPoints   bool
	QuestionCount int64
}

// Overview host'un oyun özeti (PC §8.9). Doğru cevap ve grup kodu içermez.
type Overview struct {
	Game          models.Game
	Stages        []OverviewStage
	Teams         []models.GameTeam
	Numbers       map[uuid.UUID]int // grup → görünür numara (teamNumbers)
	OpenSessionID *uuid.UUID
}

// GameOverview oyunun etap, grup ve açık oturum özetini döner.
func (g *Game) GameOverview(ctx context.Context, gameID uuid.UUID) (*Overview, error) {
	r := g.store.Repo(ctx)
	comp, err := r.FindGame(gameID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	o := &Overview{Game: *comp}
	stages, err := r.ListStages(gameID)
	if err != nil {
		return nil, err
	}
	for _, st := range stages {
		n, err := r.CountGameQuestions(st.ID)
		if err != nil {
			return nil, err
		}
		o.Stages = append(o.Stages, OverviewStage{ID: st.ID, Title: st.Title, Status: st.Status,
			AdvanceCount: st.AdvanceCount, CarryPoints: st.CarryPoints, QuestionCount: n})
	}
	if o.Teams, err = r.ListGameTeams(gameID); err != nil {
		return nil, err
	}
	if o.Numbers, err = teamNumbers(r, stages, o.Teams); err != nil {
		return nil, err
	}
	open, err := r.FindOpenSession(gameID)
	if err != nil && !errors.Is(err, repository.ErrNotFound) {
		return nil, err
	}
	if err == nil {
		o.OpenSessionID = &open.ID
	}
	return o, nil
}

// teamNumbers gruplara görünür numara verir: ilk etabın StageTeam.position + 1; ilk etapta
// olmayan gruplar oluşturulma sırasındaki sıralarıyla (teams zaten o sırada gelir).
func teamNumbers(r *repository.Repo, stages []models.GameStage, teams []models.GameTeam) (map[uuid.UUID]int, error) {
	out := make(map[uuid.UUID]int, len(teams))
	if len(stages) > 0 {
		sts, err := r.ListStageTeams(stages[0].ID)
		if err != nil {
			return nil, err
		}
		for _, st := range sts {
			out[st.TeamID] = int(st.Position) + 1
		}
	}
	for i, t := range teams {
		if _, ok := out[t.ID]; !ok {
			out[t.ID] = i + 1
		}
	}
	return out, nil
}
