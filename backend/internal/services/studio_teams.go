package services

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya grup ve etap-grup atama uçlarıdır (PC §3.6, §3.7, §8.4).

const (
	maxTeamsPerCompetition = 40
	maxTeamsPerGame        = 40
	maxTeamsPerStage       = 40 // hazır gruplu etap; açık giriş sınırı join.go'da (maxOpenTeams)
	joinCodeTries          = 8
	fillSolid              = "solid"
	fillRing               = "ring"
)

// teamShapes DESIGN.md §3.1.4'teki 10 temel şekil (CHECK listesiyle aynı sıra).
var teamShapes = []string{"circle", "square", "triangle", "diamond", "plus", "star", "triangle_down", "cross", "pentagon", "half_disc"}

func validTeamColor(c string) bool {
	var n int
	if _, err := fmt.Sscanf(c, "team-%d", &n); err != nil {
		return false
	}
	return n >= 1 && n <= teamColorCount && c == fmt.Sprintf("team-%d", n)
}

// TeamInput POST /competitions/:id/teams gövdesidir. Boş bırakılan color/shape/fill sıradaki boş
// kimlikle otomatik doldurulur (PC §3.6).
type TeamInput struct {
	Name        models.LocalizedText `json:"name"`
	Color       *string              `json:"color"`
	Shape       *string              `json:"shape"`
	Fill        *string              `json:"fill"`
	LogoAssetID *uuid.UUID           `json:"logo_asset_id"`
}

// TeamPatch PATCH /competition-teams/:id gövdesidir.
type TeamPatch struct {
	Name        *models.LocalizedText `json:"name"`
	Color       *string               `json:"color"`
	Shape       *string               `json:"shape"`
	Fill        *string               `json:"fill"`
	LogoAssetID Opt[*uuid.UUID]       `json:"logo_asset_id"`
}

// StageTeamView etap kaydı ve grubudur.
type StageTeamView struct {
	StageTeam models.StageTeam
	Team      models.GameTeam
}

// identity bir grubun renk ve şekil kimliğidir (hazır grup ya da oyun grubu).
type identity struct{ Color, Shape, Fill string }

func identities[T models.CompetitionTeam | models.GameTeam](teams []T) []identity {
	out := make([]identity, len(teams))
	for i, t := range teams {
		switch v := any(t).(type) {
		case models.CompetitionTeam:
			out[i] = identity{v.Color, v.Shape, v.Fill}
		case models.GameTeam:
			out[i] = identity{v.Color, v.Shape, v.Fill}
		}
	}
	return out
}

// identityClash yeni kimliğin mevcut kimliklerle çakışmasını denetler (PC §3.6): renk ya da şekil
// tek başına tekrar edebilir; benzersiz olan (renk, şekil, dolgu) üçlüsüdür (20 × 20 = 400 kimlik).
func identityClash(existing []identity, id identity) error {
	if slices.Contains(existing, id) {
		return ErrTeamIdentityTaken
	}
	return nil
}

// Palet: 20 renk × (10 şekil × 2 dolgu) = 400 kimlik (DESIGN §3.1.4).
const (
	teamColorCount     = 20
	teamShapeFillCount = 20
	identityCount      = teamColorCount * teamShapeFillCount
)

// identityAt i. önerilen kimliktir (0 tabanlı). İlk 20 grup bugünkü gibi hem renk hem şekil+dolgu
// bakımından ayrıdır: color = team-(i+1), shape = şekil[i mod 10], fill = i < 10 ? solid : ring.
// Sonraki her 20'lik turda şekil+dolgu renge göre bir adım kayar; böylece 400 kimliğin hepsi tekrarsız
// gezilir ve komşu gruplar renk ya da şekille ayrılır.
func identityAt(i int) identity {
	c := i % teamColorCount
	sf := (c + i/teamColorCount) % teamShapeFillCount
	fill := fillSolid
	if sf >= len(teamShapes) {
		fill = fillRing
	}
	return identity{fmt.Sprintf("team-%d", c+1), teamShapes[sf%len(teamShapes)], fill}
}

// suggestIdentity gruplarca kullanılmayan ilk kimliği (identityAt sırasıyla) seçer. 400 kimliğin hepsi
// doluysa ilkine sarılır; benzersizlik etap düzeyindedir (PC §3.6).
func suggestIdentity[T models.CompetitionTeam | models.GameTeam](teams []T) (color, shape, fill string) {
	existing := identities(teams)
	for i := range identityCount {
		if id := identityAt(i); !slices.Contains(existing, id) {
			return id.Color, id.Shape, id.Fill
		}
	}
	id := identityAt(0)
	return id.Color, id.Shape, id.Fill
}

// validateIdentity verilen (boş olmayan) renk/şekil/dolgu değerlerini doğrular.
func validateIdentity(color, shape, fill *string) error {
	if color != nil && !validTeamColor(*color) {
		return ErrValidation
	}
	if shape != nil && !slices.Contains(teamShapes, *shape) {
		return ErrValidation
	}
	if fill != nil && *fill != fillSolid && *fill != fillRing {
		return ErrValidation
	}
	return nil
}

// checkLogo logo medyasının var olduğunu ve görsel olduğunu doğrular.
func checkLogo(r *repository.Repo, owner uuid.UUID, id *uuid.UUID) error {
	if id == nil {
		return nil
	}
	return checkAssets(r, owner, assetCheck{id: id, kind: "image"})
}

type assetCheck struct {
	id   *uuid.UUID
	kind string
}

// checkAssets medya kimliklerinin owner'ın ya da sistemin olduğunu ve var olduğunu (yoksa validation_failed) ve beklenen türde olduğunu
// (değilse asset_kind_mismatch) doğrular. Önce TÜM "yok" durumları, sonra "tür" durumları denetlenir.
func checkAssets(r *repository.Repo, owner uuid.UUID, checks ...assetCheck) error {
	kinds, err := lookupAssetKinds(r, owner, checks)
	if err != nil {
		return err
	}
	if err := assetsExist(kinds, checks); err != nil {
		return err
	}
	return assetKindsMatch(kinds, checks)
}

func lookupAssetKinds(r *repository.Repo, owner uuid.UUID, checks []assetCheck) (map[uuid.UUID]string, error) {
	var ids []uuid.UUID
	for _, c := range checks {
		if c.id != nil {
			ids = append(ids, *c.id)
		}
	}
	return r.MediaKinds(owner, ids)
}

func assetsExist(kinds map[uuid.UUID]string, checks []assetCheck) error {
	for _, c := range checks {
		if c.id == nil {
			continue
		}
		if _, ok := kinds[*c.id]; !ok {
			return ErrValidation
		}
	}
	return nil
}

func assetKindsMatch(kinds map[uuid.UUID]string, checks []assetCheck) error {
	for _, c := range checks {
		if c.id != nil && kinds[*c.id] != c.kind {
			return ErrAssetKindMismatch
		}
	}
	return nil
}

// ---- hazır gruplar (içerik, admin; PC §3.6, §8.4)

// ListCompetitionTeams yarışmanın hazır gruplarını (giriş koduyla) konum sırasıyla döner.
func (s *Studio) ListCompetitionTeams(ctx context.Context, competitionID uuid.UUID) ([]models.CompetitionTeam, error) {
	r := s.store.Repo(ctx)
	if _, err := r.FindCompetition(competitionID); err != nil {
		return nil, mapRepoErr(err)
	}
	return r.ListCompetitionTeams(competitionID)
}

// GetCompetitionTeam hazır grubu döner.
func (s *Studio) GetCompetitionTeam(ctx context.Context, id uuid.UUID) (*models.CompetitionTeam, error) {
	t, err := s.store.Repo(ctx).FindCompetitionTeam(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	return t, nil
}

func otherIdentities(teams []models.CompetitionTeam, skip uuid.UUID) []identity {
	var out []identity
	for _, t := range teams {
		if t.ID != skip {
			out = append(out, identity{t.Color, t.Shape, t.Fill})
		}
	}
	return out
}

// CreateCompetitionTeam hazır grup ekler; giriş kodu üretilir (Crockford 8, benzersiz). Yarışma başına en çok 40.
// Boş renk/şekil/dolgu sıradaki boş kimlikle doldurulur; yarışma içinde kimlik benzersizdir.
func (s *Studio) CreateCompetitionTeam(ctx context.Context, competitionID uuid.UUID, in TeamInput) (*models.CompetitionTeam, error) {
	if err := validateIdentity(in.Color, in.Shape, in.Fill); err != nil {
		return nil, err
	}
	var out *models.CompetitionTeam
	err := s.teamTx(ctx, competitionID, func(r *repository.Repo, q *models.Competition) (err error) {
		out, err = s.addTeam(r, q, in)
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// teamTx yarışmayı kilitleyip fn'i tek transaction'da çalıştırır; üretilen giriş kodu başka bir grupla
// çakışırsa hepsini yeniden dener.
func (s *Studio) teamTx(ctx context.Context, competitionID uuid.UUID, fn func(*repository.Repo, *models.Competition) error) error {
	var err error
	for try := 0; try < joinCodeTries; try++ {
		err = s.store.InTx(ctx, func(r *repository.Repo) error {
			q, err := r.LockCompetition(competitionID)
			if err != nil {
				return mapRepoErr(err)
			}
			return fn(r, q)
		})
		if !repository.IsUniqueViolation(err, models.ConstraintCompetitionTeamJoinCode) {
			return err
		}
	}
	return fmt.Errorf("create competition team: no unique join code found: %w", err)
}

// addTeam kilitli yarışmaya tek grup yazar.
func (s *Studio) addTeam(r *repository.Repo, q *models.Competition, in TeamInput) (*models.CompetitionTeam, error) {
	name, err := normalizeText(in.Name, ruleTitle, q.ContentLocales, q.DefaultLocale)
	if err != nil {
		return nil, err
	}
	if err := checkLogo(r, q.OwnerID, in.LogoAssetID); err != nil {
		return nil, err
	}
	existing, err := r.ListCompetitionTeams(q.ID)
	if err != nil {
		return nil, err
	}
	if len(existing) >= maxTeamsPerCompetition {
		return nil, ErrTeamLimit
	}
	id := identity{}
	id.Color, id.Shape, id.Fill = suggestIdentity(existing)
	if in.Color != nil {
		id.Color = *in.Color
	}
	if in.Shape != nil {
		id.Shape = *in.Shape
	}
	if in.Fill != nil {
		id.Fill = *in.Fill
	}
	if err := identityClash(identities(existing), id); err != nil {
		return nil, err
	}
	pos, err := r.NextCompetitionTeamPosition(q.ID)
	if err != nil {
		return nil, err
	}
	code, err := GenerateJoinCode()
	if err != nil {
		return nil, err
	}
	now := s.clock.Now()
	out := models.CompetitionTeam{CompetitionID: q.ID, Position: pos, Name: name, Color: id.Color, Shape: id.Shape, Fill: id.Fill,
		LogoAssetID: in.LogoAssetID, JoinCode: code, JoinCodeRotatedAt: now, CreatedAt: now, UpdatedAt: now}
	if err := r.CreateCompetitionTeam(&out); err != nil {
		return nil, err
	}
	return &out, r.TouchCompetition(q.ID, now)
}

// PatchCompetitionTeam hazır grubu kısmen günceller; açık oyundaki kopyayı değiştirmez.
func (s *Studio) PatchCompetitionTeam(ctx context.Context, id uuid.UUID, in TeamPatch) (*models.CompetitionTeam, error) {
	if err := validateIdentity(in.Color, in.Shape, in.Fill); err != nil {
		return nil, err
	}
	var out *models.CompetitionTeam
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		t0, err := r.FindCompetitionTeam(id)
		if err != nil {
			return mapRepoErr(err)
		}
		q, err := r.LockCompetition(t0.CompetitionID)
		if err != nil {
			return mapRepoErr(err)
		}
		t, err := r.LockCompetitionTeam(id)
		if err != nil {
			return mapRepoErr(err)
		}
		now := s.clock.Now()
		fields := map[string]any{"updated_at": now}
		if in.Name != nil {
			n, err := normalizeText(*in.Name, ruleTitle, q.ContentLocales, q.DefaultLocale)
			if err != nil {
				return err
			}
			fields["name"] = n
		}
		if in.LogoAssetID.Set {
			if err := checkLogo(r, q.OwnerID, in.LogoAssetID.Val); err != nil {
				return err
			}
			fields["logo_asset_id"] = in.LogoAssetID.Val
		}
		id2 := identity{t.Color, t.Shape, t.Fill}
		if in.Color != nil {
			id2.Color = *in.Color
		}
		if in.Shape != nil {
			id2.Shape = *in.Shape
		}
		if in.Fill != nil {
			id2.Fill = *in.Fill
		}
		if id2 != (identity{t.Color, t.Shape, t.Fill}) {
			all, err := r.ListCompetitionTeams(q.ID)
			if err != nil {
				return err
			}
			if err := identityClash(otherIdentities(all, id), id2); err != nil {
				return err
			}
			fields["color"], fields["shape"], fields["fill"] = id2.Color, id2.Shape, id2.Fill
		}
		if err := r.UpdateCompetitionTeam(id, fields); err != nil {
			return fmt.Errorf("update competition team: %w", err)
		}
		if err := r.TouchCompetition(q.ID, now); err != nil {
			return err
		}
		out, err = r.FindCompetitionTeam(id)
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// DeleteCompetitionTeam hazır grubu siler; konumlar sıkıştırılır. Açık oyundaki kopya kalır (bağı NULL olur).
func (s *Studio) DeleteCompetitionTeam(ctx context.Context, id uuid.UUID) error {
	return s.store.InTx(ctx, func(r *repository.Repo) error {
		t0, err := r.FindCompetitionTeam(id)
		if err != nil {
			return mapRepoErr(err)
		}
		if _, err := r.LockCompetition(t0.CompetitionID); err != nil {
			return mapRepoErr(err)
		}
		if err := r.DeleteCompetitionTeam(id); err != nil {
			return fmt.Errorf("delete competition team: %w", err)
		}
		rest, err := r.ListCompetitionTeams(t0.CompetitionID)
		if err != nil {
			return err
		}
		ids := make([]uuid.UUID, len(rest))
		for i, t := range rest {
			ids[i] = t.ID
		}
		if err := r.SetCompetitionTeamPositions(t0.CompetitionID, ids); err != nil {
			return err
		}
		return r.TouchCompetition(t0.CompetitionID, s.clock.Now())
	})
}

// ReorderCompetitionTeams hazır grupları verilen tam listeye göre sıralar; uyuşmazlık 400 order_mismatch.
func (s *Studio) ReorderCompetitionTeams(ctx context.Context, competitionID uuid.UUID, ids []uuid.UUID) ([]models.CompetitionTeam, error) {
	var out []models.CompetitionTeam
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		if _, err := r.LockCompetition(competitionID); err != nil {
			return mapRepoErr(err)
		}
		cur, err := r.ListCompetitionTeams(competitionID)
		if err != nil {
			return err
		}
		curIDs := make([]uuid.UUID, len(cur))
		for i, t := range cur {
			curIDs[i] = t.ID
		}
		if hasDuplicate(ids) || !sameSet(curIDs, ids) {
			return ErrOrderMismatch
		}
		if err := r.SetCompetitionTeamPositions(competitionID, ids); err != nil {
			return err
		}
		if err := r.TouchCompetition(competitionID, s.clock.Now()); err != nil {
			return err
		}
		out, err = r.ListCompetitionTeams(competitionID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// RotateCode hazır grubun giriş kodunu yeniler (PC §8.4, E25).
func (s *Studio) RotateCode(ctx context.Context, competitionTeamID uuid.UUID) (string, error) {
	return s.access.RotateCode(ctx, competitionTeamID)
}

// ---- oyun grupları ve etap grupları (host; PC §8.4)

// stageMembers etabın tüm etap kayıtlarını gruplarıyla konum sırasıyla döner.
func stageMembers(r *repository.Repo, stageID uuid.UUID) ([]StageTeamView, error) {
	sts, err := r.ListStageTeams(stageID)
	if err != nil {
		return nil, err
	}
	ids := make([]uuid.UUID, len(sts))
	for i, st := range sts {
		ids[i] = st.TeamID
	}
	teams, err := r.ListTeamsByIDs(ids)
	if err != nil {
		return nil, err
	}
	byID := make(map[uuid.UUID]models.GameTeam, len(teams))
	for _, t := range teams {
		byID[t.ID] = t
	}
	out := make([]StageTeamView, len(sts))
	for i, st := range sts {
		out[i] = StageTeamView{StageTeam: st, Team: byID[st.TeamID]}
	}
	return out, nil
}

// stageIdentities etabın çekilmemiş gruplarının kimlikleridir (skip hariç).
func stageIdentities(members []StageTeamView, skip uuid.UUID) []identity {
	var out []identity
	for _, m := range members {
		if m.StageTeam.Status != models.StageTeamWithdrawn && m.Team.ID != skip {
			out = append(out, identity{m.Team.Color, m.Team.Shape, m.Team.Fill})
		}
	}
	return out
}

// compactStageTeams etap kayıtlarının konumlarını mevcut sırayla 0..n-1'e sıkıştırır.
func compactStageTeams(r *repository.Repo, stageID uuid.UUID) error {
	sts, err := r.ListStageTeams(stageID)
	if err != nil {
		return err
	}
	ids := make([]uuid.UUID, len(sts))
	pos := make([]int16, len(sts))
	changed := false
	for i, st := range sts {
		ids[i], pos[i] = st.ID, int16(i)
		if st.Position != int16(i) {
			changed = true
		}
	}
	if !changed {
		return nil
	}
	return r.ReplaceStageTeamPositions(stageID, ids, pos)
}

// lockGameStage oyunu ve oyunun etabını sırayla kilitler (PC §4.4); etap başka oyundaysa ErrNotFound.
func lockGameStage(r *repository.Repo, gameID, stageID uuid.UUID) (*models.Game, *models.GameStage, error) {
	g, err := r.LockGame(gameID)
	if err != nil {
		return nil, nil, mapRepoErr(err)
	}
	st, err := r.LockStage(stageID)
	if err != nil {
		return nil, nil, mapRepoErr(err)
	}
	if st.GameID != g.ID {
		return nil, nil, ErrNotFound
	}
	return g, st, nil
}

// addableSession oturum lobby/revealed/scoreboard iken (E14) açık oturumu döner; aksi hâlde stage_not_editable.
func addableSession(r *repository.Repo, gameID uuid.UUID) (*models.GameSession, error) {
	s, err := r.FindOpenSession(gameID)
	if errors.Is(err, repository.ErrNotFound) {
		return nil, ErrStageNotEditable
	}
	if err != nil {
		return nil, err
	}
	switch s.Status {
	case models.StatusLobby, models.StatusRevealed, models.StatusScoreboard:
		return s, nil
	}
	return nil, ErrStageNotEditable
}

// AddGameTeam hazır grubu açık hazır grup oyununa kopyalar ve güncel etabın sonuna ekler
// (POST /host/game/teams; E14).
func (s *Studio) AddGameTeam(ctx context.Context, gameID, competitionTeamID uuid.UUID) (*models.GameTeam, error) {
	var out *models.GameTeam
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		out = nil
		g, err := r.LockGame(gameID)
		if err != nil {
			return mapRepoErr(err)
		}
		if g.Status != models.GameOpen {
			return ErrGameFinished
		}
		if g.JoinMode != models.JoinTeams {
			return ErrValidation
		}
		qt, err := r.FindCompetitionTeam(competitionTeamID)
		if errors.Is(err, repository.ErrNotFound) || (err == nil && (g.CompetitionID == nil || qt.CompetitionID != *g.CompetitionID)) {
			return ErrValidation
		}
		if err != nil {
			return err
		}
		if _, err := r.FindGameTeamBySource(g.ID, qt.ID); err == nil {
			return ErrTeamAlreadyInGame
		} else if !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		n, err := r.CountGameTeams(g.ID)
		if err != nil {
			return err
		}
		if n >= int64(min(maxTeamsPerGame, int(g.MaxTeams))) {
			return ErrTeamLimit
		}
		sess, err := addableSession(r, g.ID)
		if err != nil {
			return err
		}
		if _, err := r.LockStage(sess.StageID); err != nil {
			return mapRepoErr(err)
		}
		members, err := stageMembers(r, sess.StageID)
		if err != nil {
			return err
		}
		ids := stageIdentities(members, uuid.Nil)
		if len(ids) >= maxTeamsPerStage {
			return ErrStageTeamLimit
		}
		if err := identityClash(ids, identity{qt.Color, qt.Shape, qt.Fill}); err != nil {
			return err
		}
		now := s.clock.Now()
		src := qt.ID
		t := &models.GameTeam{GameID: g.ID, CompetitionTeamID: &src, Name: qt.Name, Color: qt.Color, Shape: qt.Shape, Fill: qt.Fill,
			LogoAssetID: qt.LogoAssetID, CreatedAt: now, UpdatedAt: now}
		if err := r.CreateGameTeam(t); err != nil {
			return fmt.Errorf("create game team: %w", err)
		}
		if _, err := r.AddStageTeamIfAbsent(sess.StageID, t.ID, models.EntryManual, now); err != nil {
			return err
		}
		out = t
		return nil
	})
	if err != nil {
		return nil, err
	}
	s.revoker.ContentChanged(gameID)
	return out, nil
}

// RemoveGameTeam grubu oyundan çıkarır (DELETE /host/game/teams/:teamId; PC §3.6): cevap/puan geçmişi
// yoksa grup silinir (açık girişte ad serbest kalır); varsa güncel etapta withdrawn yapılır. Her iki
// durumda grubun cihazları iptal edilir. deleted true ise satır silinmiştir.
func (s *Studio) RemoveGameTeam(ctx context.Context, gameID, teamID uuid.UUID, reason string) (bool, error) {
	reason = strings.TrimSpace(reason)
	if reason != "" && !validReason(reason) {
		return false, ErrValidation
	}
	deleted := false
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		if _, err := r.LockGame(gameID); err != nil {
			return mapRepoErr(err)
		}
		var err error
		deleted, err = removeGameTeam(r, gameID, teamID, reason, optional(models.ActorHost), s.clock.Now())
		return err
	})
	if err != nil {
		return false, err
	}
	s.revoker.RevokeTeam(teamID)
	s.revoker.ContentChanged(gameID)
	return deleted, nil
}

// RemoveGameTeams açık girişte seçilen grupları tek işlemde çıkarır (POST /host/game/teams/remove);
// bu arada silinmiş gruplar atlanır. Çıkarılan grup sayısını döner.
func (s *Studio) RemoveGameTeams(ctx context.Context, gameID uuid.UUID, teamIDs []uuid.UUID) (int, error) {
	if len(teamIDs) == 0 || len(teamIDs) > maxOpenStageRows {
		return 0, ErrValidation
	}
	var removed []uuid.UUID
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		removed = nil
		g, err := r.LockGame(gameID)
		if err != nil {
			return mapRepoErr(err)
		}
		if g.JoinMode != models.JoinOpen {
			return ErrValidation
		}
		now := s.clock.Now()
		for _, id := range teamIDs {
			if _, err := removeGameTeam(r, gameID, id, "", optional(models.ActorHost), now); errors.Is(err, ErrNotFound) {
				continue
			} else if err != nil {
				return err
			}
			removed = append(removed, id)
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	for _, id := range removed {
		s.revoker.RevokeTeam(id)
	}
	s.revoker.ContentChanged(gameID)
	return len(removed), nil
}

// removeGameTeam tek grubu çıkarır; çağıran oyun satırını kilitlemiştir. true ise grup silinmiştir.
// by çıkaran roldür; nil: oyuncu kendisi çıktı.
func removeGameTeam(r *repository.Repo, gameID, teamID uuid.UUID, reason string, by *string, now time.Time) (bool, error) {
	if _, err := teamInGame(r, gameID, teamID); err != nil {
		return false, err
	}
	deleted, err := deleteTeamIfNoHistory(r, teamID)
	if err != nil || deleted {
		return deleted, err
	}
	if err := r.RevokeTeamDevices(teamID, now); err != nil {
		return false, err
	}
	rows, err := r.ListTeamStageTeams(teamID)
	if err != nil {
		return false, err
	}
	stageIDs := make([]uuid.UUID, len(rows))
	for i, row := range rows {
		stageIDs[i] = row.StageID
	}
	if err := r.LockStages(stageIDs); err != nil {
		return false, err
	}
	for _, row := range rows {
		if row.Status != models.StageTeamActive {
			continue
		}
		st, err := r.FindStage(row.StageID)
		if err != nil {
			return false, err
		}
		if st.Status == models.StageCompleted {
			continue
		}
		if err := r.UpdateStageTeam(row.ID, map[string]any{"status": models.StageTeamWithdrawn, "withdrawn_at": now,
			"withdraw_reason": optional(reason), "withdrawn_by": by, "updated_at": now}); err != nil {
			return false, fmt.Errorf("withdraw stage team: %w", err)
		}
	}
	return false, nil
}

// ListStageTeams oyunun etabının grup kayıtlarını gruplarıyla döner; etap başka oyundaysa ErrNotFound.
func (s *Studio) ListStageTeams(ctx context.Context, gameID, stageID uuid.UUID) ([]StageTeamView, error) {
	r := s.store.Repo(ctx)
	st, err := r.FindStage(stageID)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	if st.GameID != gameID {
		return nil, ErrNotFound
	}
	return stageMembers(r, stageID)
}

// SetStageTeams etabın grup listesini verilen sıraya göre yazar (PUT /host/game/stages/:id/teams).
//
// Etapta açık oturum yoksa ve etap pending ise liste tam değiştirilir; önceki etaptan gelen
// (entry=advanced) kayıtlar listede kalmalıdır. Açık oturum varsa yalnızca lobby/revealed/scoreboard
// durumunda ve yalnızca ekleme yönünde izin verilir. Diğer durumlarda 409 stage_not_editable.
// withdrawn kayıtlar dokunulmaz kalır ve listede olamaz.
func (s *Studio) SetStageTeams(ctx context.Context, gameID, stageID uuid.UUID, teamIDs []uuid.UUID) ([]StageTeamView, error) {
	var out []StageTeamView
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		_, stage, err := lockGameStage(r, gameID, stageID)
		if err != nil {
			return err
		}
		if hasDuplicate(teamIDs) {
			return ErrValidation
		}
		open, err := r.FindOpenSession(gameID)
		hasOpen := err == nil && open.StageID == stageID
		if err != nil && !errors.Is(err, repository.ErrNotFound) {
			return err
		}
		addOnly := false
		switch {
		case hasOpen:
			switch open.Status {
			case models.StatusLobby, models.StatusRevealed, models.StatusScoreboard:
				addOnly = true
			default:
				return ErrStageNotEditable
			}
		case stage.Status != models.StagePending:
			return ErrStageNotEditable
		}

		existing, err := r.ListStageTeams(stageID)
		if err != nil {
			return err
		}
		keep := map[uuid.UUID]models.StageTeam{} // team_id → mevcut kayıt (withdrawn olmayan)
		reserved := map[int16]bool{}
		for _, e := range existing {
			if e.Status == models.StageTeamWithdrawn {
				reserved[e.Position] = true
				continue
			}
			keep[e.TeamID] = e
		}
		want := make(map[uuid.UUID]bool, len(teamIDs))
		for _, id := range teamIDs {
			want[id] = true
		}
		for _, e := range existing {
			if e.Status == models.StageTeamWithdrawn && want[e.TeamID] {
				return ErrValidation
			}
		}
		for tid, e := range keep {
			if want[tid] {
				continue
			}
			if addOnly || e.Entry == models.EntryAdvanced {
				return ErrStageNotEditable
			}
		}
		if len(teamIDs) > maxTeamsPerStage {
			return ErrStageTeamLimit
		}
		teams, err := r.ListTeamsByIDs(teamIDs)
		if err != nil {
			return err
		}
		if len(teams) != len(teamIDs) {
			return ErrValidation
		}
		byID := make(map[uuid.UUID]models.GameTeam, len(teams))
		for _, t := range teams {
			if t.GameID != gameID {
				return ErrValidation
			}
			byID[t.ID] = t
		}
		var seen []identity
		for _, id := range teamIDs {
			t := byID[id]
			ident := identity{t.Color, t.Shape, t.Fill}
			if err := identityClash(seen, ident); err != nil {
				return err
			}
			seen = append(seen, ident)
		}

		// Uygula: önce kaldırılanlar, sonra kalanların konumu, en son yeni kayıtlar.
		var removed []uuid.UUID
		for tid, e := range keep {
			if !want[tid] {
				removed = append(removed, e.ID)
			}
		}
		if err := r.DeleteStageTeams(removed); err != nil {
			return err
		}
		var keptIDs []uuid.UUID
		var keptPos []int16
		var fresh []models.StageTeam
		next := int16(0)
		if addOnly {
			for _, e := range existing {
				if e.Position >= next {
					next = e.Position + 1
				}
			}
		}
		take := func() int16 {
			for reserved[next] {
				next++
			}
			p := next
			next++
			return p
		}
		now := s.clock.Now()
		for _, tid := range teamIDs {
			if e, ok := keep[tid]; ok {
				if !addOnly {
					keptIDs, keptPos = append(keptIDs, e.ID), append(keptPos, take())
				}
				continue
			}
			fresh = append(fresh, models.StageTeam{StageID: stageID, TeamID: tid, Position: take(),
				Status: models.StageTeamActive, Entry: models.EntryManual, CreatedAt: now, UpdatedAt: now})
		}
		if err := r.ReplaceStageTeamPositions(stageID, keptIDs, keptPos); err != nil {
			return err
		}
		if err := r.InsertStageTeams(fresh); err != nil {
			return err
		}
		out, err = stageMembers(r, stageID)
		return err
	})
	if err != nil {
		return nil, err
	}
	s.revoker.ContentChanged(gameID)
	return out, nil
}

// WithdrawTeam grubu etaptan çeker (PC §3.7, E15; geri alma yok, S19). Satır silinmez: status
// `withdrawn`; `withdrawn_at`, `withdraw_reason` ve `withdrawn_by` (host) kalıcı denetim izidir.
// Etap tamamlanmışsa 409 stage_finalized; zaten çekilmişse ilk kayıt döner (idempotent).
func (s *Studio) WithdrawTeam(ctx context.Context, gameID, stageID, teamID uuid.UUID, reason string) (*models.StageTeam, error) {
	reason = strings.TrimSpace(reason)
	if !validReason(reason) {
		return nil, ErrValidation
	}
	by := models.ActorHost
	var out models.StageTeam
	changed := false
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		changed = false
		_, stage, err := lockGameStage(r, gameID, stageID)
		if err != nil {
			return err
		}
		row, err := r.FindStageTeam(stageID, teamID)
		if err != nil {
			return mapRepoErr(err)
		}
		out = *row
		if row.Status == models.StageTeamWithdrawn {
			return nil
		}
		if stage.Status == models.StageCompleted || row.Status != models.StageTeamActive {
			return ErrStageFinalized
		}
		now := s.clock.Now()
		if err := r.UpdateStageTeam(row.ID, map[string]any{"status": models.StageTeamWithdrawn, "withdrawn_at": now,
			"withdraw_reason": reason, "withdrawn_by": by, "updated_at": now}); err != nil {
			return fmt.Errorf("withdraw stage team: %w", err)
		}
		out.Status, out.WithdrawnAt, out.WithdrawReason, out.WithdrawnBy, out.UpdatedAt = models.StageTeamWithdrawn, &now, &reason, &by, now
		changed = true
		return nil
	})
	if err != nil {
		return nil, err
	}
	if changed {
		s.revoker.ContentChanged(gameID)
	}
	return &out, nil
}
