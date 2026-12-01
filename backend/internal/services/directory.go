package services

import (
	"context"
	"errors"
	"sort"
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
}

// ThemeInfo tema renkleri, yazı tipi ve varlık kimlikleridir (kind → medya kimliği).
type ThemeInfo struct {
	Colors     models.JSON
	FontFamily string
	Assets     map[string]uuid.UUID
}

// Directory oturumun grup, tema ve yarışma bilgisidir.
type Directory struct {
	CompetitionID    uuid.UUID
	CompetitionTitle models.LocalizedText
	DefaultLocale    string
	ContentLocales   []string
	Teams            []TeamInfo // StageTeam sırasıyla
	Theme            *ThemeInfo // yoksa nil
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

// Directory yarışmanın rehberini üretir. stageID uuid.Nil ise (oturum yok) grup listesi boştur.
func (g *Game) Directory(ctx context.Context, competitionID, stageID uuid.UUID) (*Directory, error) {
	r := g.store.Repo(ctx)
	comp, err := r.FindCompetition(competitionID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	d := &Directory{CompetitionID: comp.ID, CompetitionTitle: comp.Title, DefaultLocale: comp.DefaultLocale,
		ContentLocales: []string(comp.ContentLocales)}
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
	byID := map[uuid.UUID]models.Team{}
	for _, t := range teams {
		byID[t.ID] = t
	}
	counts, err := r.CountActiveDevicesByTeam(ids)
	if err != nil {
		return nil, err
	}
	for _, st := range sts {
		t, ok := byID[st.TeamID]
		if !ok {
			continue
		}
		d.Teams = append(d.Teams, TeamInfo{ID: t.ID, Number: int(st.Position) + 1, Name: t.Name, Color: t.Color,
			Shape: t.Shape, Fill: t.Fill, LogoAssetID: t.LogoAssetID, Status: st.Status, ConnectedDevices: counts[t.ID]})
	}
	if comp.ThemeID != nil {
		th, err := r.FindTheme(*comp.ThemeID)
		if err != nil && !errors.Is(err, repository.ErrNotFound) {
			return nil, err
		}
		if err == nil {
			assets, err := r.ListThemeAssets(th.ID)
			if err != nil {
				return nil, err
			}
			ti := &ThemeInfo{Colors: th.Colors, FontFamily: th.FontFamily, Assets: map[string]uuid.UUID{}}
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
	return ids
}

// MediaIDs host görünümünün görsel kimlikleridir; host ses indirmez (S25).
func (v *HostView) MediaIDs() []uuid.UUID {
	if v.Question != nil && v.Question.ImageAssetID != nil {
		return []uuid.UUID{*v.Question.ImageAssetID}
	}
	return nil
}

// SessionCompetitionID oturumun yarışmasını döner (host kapsam kontrolü; tembel kapanış yapmaz).
func (g *Game) SessionCompetitionID(ctx context.Context, sessionID uuid.UUID) (uuid.UUID, error) {
	s, err := g.store.Repo(ctx).FindSession(sessionID)
	if err != nil {
		return uuid.Nil, mapRepoErr(err)
	}
	return s.CompetitionID, nil
}

// OpenSession yarışmanın açık oturumunu döner; yoksa (nil, nil).
func (g *Game) OpenSession(ctx context.Context, competitionID uuid.UUID) (*models.GameSession, error) {
	s, err := g.store.Repo(ctx).FindOpenSession(competitionID)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, nil
	}
	return s, err
}

// LatestSession yarışmanın en son oturumunu (açık, bitmiş ya da iptal) döner; yoksa (nil, nil).
func (g *Game) LatestSession(ctx context.Context, competitionID uuid.UUID) (*models.GameSession, error) {
	s, err := g.store.Repo(ctx).FindLatestSession(competitionID)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, nil
	}
	return s, err
}

// PlayerContext player'ın isteyen grup için kararıdır.
type PlayerContext struct {
	CanAnswer bool
}

// PlayerContext sunucunun o anki kararını verir: durum answering + oyuncular açık + etkin mod
// player'a izin veriyor + grup etapta aktif + grubun geçerli cevabı yok (PC §8.10). Kesin karar
// cevap POST'undadır.
func (g *Game) PlayerContext(ctx context.Context, sessionID, teamID uuid.UUID) (*PlayerContext, error) {
	r := g.store.Repo(ctx)
	s, err := r.FindSession(sessionID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	pc := &PlayerContext{}
	if s.Status != models.StatusAnswering || !s.PlayersEnabled || s.CurrentSQID == nil {
		return pc, nil
	}
	sq, err := r.FindSQ(*s.CurrentSQID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if sq.AnswerMode == models.ModeHost {
		return pc, nil
	}
	st, err := r.FindStageTeam(s.StageID, teamID)
	if errors.Is(err, repository.ErrNotFound) || (err == nil && st.Status != models.StageTeamActive) {
		return pc, nil
	}
	if err != nil {
		return nil, err
	}
	if _, err := r.FindValidAnswer(sq.ID, teamID); err == nil {
		return pc, nil
	} else if !errors.Is(err, repository.ErrNotFound) {
		return nil, err
	}
	pc.CanAnswer = true
	return pc, nil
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
	return g.store.Repo(ctx).CountQuestions(stageID)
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

// Overview host'un yarışma özeti (PC §8.9). Doğru cevap, PIN ve grup kodu içermez.
type Overview struct {
	Competition   models.Competition
	Stages        []OverviewStage
	Teams         []models.Team
	Numbers       map[uuid.UUID]int // grup → görünür numara (teamNumbers)
	OpenSessionID *uuid.UUID
}

// CompetitionOverview yarışmanın etap, grup ve açık oturum özetini döner.
func (g *Game) CompetitionOverview(ctx context.Context, competitionID uuid.UUID) (*Overview, error) {
	r := g.store.Repo(ctx)
	comp, err := r.FindCompetition(competitionID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	o := &Overview{Competition: *comp}
	stages, err := r.ListStages(competitionID)
	if err != nil {
		return nil, err
	}
	for _, st := range stages {
		n, err := r.CountQuestions(st.ID)
		if err != nil {
			return nil, err
		}
		o.Stages = append(o.Stages, OverviewStage{ID: st.ID, Title: st.Title, Status: st.Status,
			AdvanceCount: st.AdvanceCount, CarryPoints: st.CarryPoints, QuestionCount: n})
	}
	if o.Teams, err = r.ListCompetitionTeams(competitionID); err != nil {
		return nil, err
	}
	if o.Numbers, err = teamNumbers(r, stages, o.Teams); err != nil {
		return nil, err
	}
	open, err := r.FindOpenSession(competitionID)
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
func teamNumbers(r *repository.Repo, stages []models.Stage, teams []models.Team) (map[uuid.UUID]int, error) {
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

// TeamCard yazdırma kartı: grup kimliği ve katılım kodu (yalnızca host ucu; PC §8.9).
type TeamCard struct {
	Team     models.Team
	Number   int
	JoinCode string
}

// TeamCards yarışmanın tüm gruplarını katılım kodlarıyla, numara sırasıyla döner. Kod yalnızca
// çağıran yanıta yazılır; loglanmaz.
func (g *Game) TeamCards(ctx context.Context, competitionID uuid.UUID) ([]TeamCard, error) {
	r := g.store.Repo(ctx)
	if _, err := r.FindCompetition(competitionID); err != nil {
		return nil, mapRepoErr(err)
	}
	stages, err := r.ListStages(competitionID)
	if err != nil {
		return nil, err
	}
	teams, err := r.ListCompetitionTeams(competitionID)
	if err != nil {
		return nil, err
	}
	nums, err := teamNumbers(r, stages, teams)
	if err != nil {
		return nil, err
	}
	out := make([]TeamCard, 0, len(teams))
	for _, t := range teams {
		out = append(out, TeamCard{Team: t, Number: nums[t.ID], JoinCode: t.JoinCode})
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Number < out[j].Number })
	return out, nil
}
