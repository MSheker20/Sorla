package services

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/google/uuid"
)

// Bu dosya grup ve etap-grup atama uçlarıdır (PC §3.6, §3.7, §8.4).

const (
	maxTeamsPerCompetition = 40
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
	return n >= 1 && n <= 20 && c == fmt.Sprintf("team-%d", n)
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

// TeamPatch PATCH /teams/:id gövdesidir.
type TeamPatch struct {
	Name        *models.LocalizedText `json:"name"`
	Color       *string               `json:"color"`
	Shape       *string               `json:"shape"`
	Fill        *string               `json:"fill"`
	LogoAssetID Opt[*uuid.UUID]       `json:"logo_asset_id"`
}

// TeamView grup ve geçerli cihaz sayısıdır.
type TeamView struct {
	Team        models.Team
	DeviceCount int
}

// StageTeamView etap kaydı ve grubudur.
type StageTeamView struct {
	StageTeam models.StageTeam
	Team      models.Team
}

// suggestIdentity yarışmadaki gruplarca kullanılmayan ilk (renk, şekil+dolgu) kimliğini seçer:
// grup i için color = team-(i+1), shape = şekil[i mod 10], fill = i < 10 ? solid : ring. Hepsi
// doluysa (20+ grup) sıradaki i'ye sarılır; benzersizlik etap düzeyindedir (PC §3.6).
func suggestIdentity(existing []models.Team) (color, shape, fill string) {
	usedColor := map[string]bool{}
	usedShape := map[string]bool{}
	for _, t := range existing {
		usedColor[t.Color] = true
		usedShape[t.Shape+"/"+t.Fill] = true
	}
	ident := func(i int) (string, string, string) {
		f := fillSolid
		if i >= len(teamShapes) {
			f = fillRing
		}
		return fmt.Sprintf("team-%d", i+1), teamShapes[i%len(teamShapes)], f
	}
	for i := 0; i < 20; i++ {
		c, sh, f := ident(i)
		if !usedColor[c] && !usedShape[sh+"/"+f] {
			return c, sh, f
		}
	}
	return ident(len(existing) % 20)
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
func checkLogo(r *repository.Repo, id *uuid.UUID) error {
	if id == nil {
		return nil
	}
	return checkAssets(r, assetCheck{id: id, kind: "image"})
}

type assetCheck struct {
	id   *uuid.UUID
	kind string
}

// checkAssets medya kimliklerinin var olduğunu (yoksa validation_failed) ve beklenen türde olduğunu
// (değilse asset_kind_mismatch) doğrular. Önce TÜM "yok" durumları, sonra "tür" durumları denetlenir.
func checkAssets(r *repository.Repo, checks ...assetCheck) error {
	kinds, err := lookupAssetKinds(r, checks)
	if err != nil {
		return err
	}
	if err := assetsExist(kinds, checks); err != nil {
		return err
	}
	return assetKindsMatch(kinds, checks)
}

func lookupAssetKinds(r *repository.Repo, checks []assetCheck) (map[uuid.UUID]string, error) {
	var ids []uuid.UUID
	for _, c := range checks {
		if c.id != nil {
			ids = append(ids, *c.id)
		}
	}
	return r.MediaKinds(ids)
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

// ListTeams yarışmanın gruplarını katılım kodu ve cihaz sayısıyla döner.
func (s *Studio) ListTeams(ctx context.Context, competitionID uuid.UUID) ([]TeamView, error) {
	r := s.store.Repo(ctx)
	if _, err := r.FindCompetition(competitionID); err != nil {
		return nil, mapRepoErr(err)
	}
	teams, err := r.ListCompetitionTeams(competitionID)
	if err != nil {
		return nil, fmt.Errorf("list teams: %w", err)
	}
	ids := make([]uuid.UUID, len(teams))
	for i, t := range teams {
		ids[i] = t.ID
	}
	counts, err := r.CountActiveDevicesByTeam(ids)
	if err != nil {
		return nil, err
	}
	out := make([]TeamView, len(teams))
	for i, t := range teams {
		out[i] = TeamView{Team: t, DeviceCount: counts[t.ID]}
	}
	return out, nil
}

// CreateTeam grup ekler; katılım kodu üretilir (Crockford 8, benzersiz). Yarışma başına en fazla 40.
func (s *Studio) CreateTeam(ctx context.Context, competitionID uuid.UUID, in TeamInput) (*TeamView, string, error) {
	if err := validateIdentity(in.Color, in.Shape, in.Fill); err != nil {
		return nil, "", err
	}
	var lastErr error
	for try := 0; try < joinCodeTries; try++ {
		code, err := GenerateJoinCode()
		if err != nil {
			return nil, "", err
		}
		var tv TeamView
		var status string
		err = s.store.InTx(ctx, func(r *repository.Repo) error {
			c, err := r.LockCompetition(competitionID)
			if err != nil {
				return mapRepoErr(err)
			}
			status = c.Status
			name, err := normalizeText(in.Name, ruleTitle, c.ContentLocales, c.DefaultLocale)
			if err != nil {
				return err
			}
			if err := checkLogo(r, in.LogoAssetID); err != nil {
				return err
			}
			existing, err := r.ListCompetitionTeams(competitionID)
			if err != nil {
				return err
			}
			if len(existing) >= maxTeamsPerCompetition {
				return ErrTeamLimit
			}
			color, shape, fill := suggestIdentity(existing)
			if in.Color != nil {
				color = *in.Color
			}
			if in.Shape != nil {
				shape = *in.Shape
			}
			if in.Fill != nil {
				fill = *in.Fill
			}
			t := models.Team{CompetitionID: competitionID, Name: name, Color: color, Shape: shape, Fill: fill,
				LogoAssetID: in.LogoAssetID, JoinCode: code, JoinCodeRotatedAt: s.clock.Now()}
			if err := r.CreateTeam(&t); err != nil {
				return err
			}
			tv = TeamView{Team: t}
			return touchContent(r, competitionID, s.clock.Now(), &status)
		})
		if repository.IsUniqueViolation(err, "") {
			lastErr = err
			continue
		}
		if err != nil {
			return nil, "", err
		}
		s.contentChanged(competitionID, status)
		return &tv, status, nil
	}
	return nil, "", fmt.Errorf("create team: no unique join code found: %w", lastErr)
}

// GetTeam tek grubu (katılım kodu ve cihaz sayısıyla) döner.
func (s *Studio) GetTeam(ctx context.Context, id uuid.UUID) (*TeamView, error) {
	r := s.store.Repo(ctx)
	t, err := r.FindTeam(id)
	if err != nil {
		return nil, mapRepoErr(err)
	}
	counts, err := r.CountActiveDevicesByTeam([]uuid.UUID{id})
	if err != nil {
		return nil, err
	}
	return &TeamView{Team: *t, DeviceCount: counts[id]}, nil
}

// PatchTeam grubu kısmen günceller. Renk/şekil/dolgu değişirse grubun bulunduğu her etapta
// (etap satırı kilitli) çakışma denetlenir: 409 team_color_taken / team_shape_taken (PC §3.6).
func (s *Studio) PatchTeam(ctx context.Context, id uuid.UUID, in TeamPatch) (*TeamView, string, error) {
	if err := validateIdentity(in.Color, in.Shape, in.Fill); err != nil {
		return nil, "", err
	}
	var compID uuid.UUID
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		t0, err := r.FindTeam(id)
		if err != nil {
			return mapRepoErr(err)
		}
		c, err := r.LockCompetition(t0.CompetitionID)
		if err != nil {
			return mapRepoErr(err)
		}
		t, err := r.LockTeam(id)
		if err != nil {
			return mapRepoErr(err)
		}
		compID, status = c.ID, c.Status
		fields := map[string]any{"updated_at": s.clock.Now()}
		if in.Name != nil {
			n, err := normalizeText(*in.Name, ruleTitle, c.ContentLocales, c.DefaultLocale)
			if err != nil {
				return err
			}
			fields["name"] = n
		}
		if in.LogoAssetID.Set {
			if err := checkLogo(r, in.LogoAssetID.Val); err != nil {
				return err
			}
			fields["logo_asset_id"] = in.LogoAssetID.Val
		}
		color, shape, fill := t.Color, t.Shape, t.Fill
		if in.Color != nil {
			color = *in.Color
		}
		if in.Shape != nil {
			shape = *in.Shape
		}
		if in.Fill != nil {
			fill = *in.Fill
		}
		if color != t.Color || shape != t.Shape || fill != t.Fill {
			if err := s.checkIdentityFree(r, t, color, shape, fill); err != nil {
				return err
			}
			fields["color"], fields["shape"], fields["fill"] = color, shape, fill
		}
		if err := r.UpdateTeam(id, fields); err != nil {
			return fmt.Errorf("update team: %w", err)
		}
		return touchContent(r, compID, s.clock.Now(), &status)
	})
	if err != nil {
		return nil, "", err
	}
	s.contentChanged(compID, status)
	tv, err := s.GetTeam(ctx, id)
	if err != nil {
		return nil, "", err
	}
	return tv, status, nil
}

// checkIdentityFree t'nin yeni kimliğini, bulunduğu her etabın (withdrawn olmayan) diğer grupları
// karşısında denetler; etap satırları kimlik sırasıyla kilitlenir.
func (s *Studio) checkIdentityFree(r *repository.Repo, t *models.Team, color, shape, fill string) error {
	rows, err := r.ListTeamStageTeams(t.ID)
	if err != nil {
		return err
	}
	stageIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		stageIDs = append(stageIDs, row.StageID)
	}
	if err := r.LockStages(stageIDs); err != nil {
		return err
	}
	for _, sid := range stageIDs {
		members, err := stageMembers(r, sid)
		if err != nil {
			return err
		}
		for _, m := range members {
			if m.Team.ID == t.ID || m.StageTeam.Status == models.StageTeamWithdrawn {
				continue
			}
			if m.Team.Color == color {
				return ErrTeamColorTaken
			}
			if m.Team.Shape == shape && m.Team.Fill == fill {
				return ErrTeamShapeTaken
			}
		}
	}
	return nil
}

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
	byID := make(map[uuid.UUID]models.Team, len(teams))
	for _, t := range teams {
		byID[t.ID] = t
	}
	out := make([]StageTeamView, len(sts))
	for i, st := range sts {
		out[i] = StageTeamView{StageTeam: st, Team: byID[st.TeamID]}
	}
	return out, nil
}

// DeleteTeam grubu siler. Cevap ya da puan olayı varsa 409 team_has_history; oturumu olan bir
// etapta kayıtlıysa 409 stage_not_editable. Etap grup konumları sıkıştırılır.
func (s *Studio) DeleteTeam(ctx context.Context, id uuid.UUID) (string, error) {
	var compID uuid.UUID
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		t0, err := r.FindTeam(id)
		if err != nil {
			return mapRepoErr(err)
		}
		c, err := r.LockCompetition(t0.CompetitionID)
		if err != nil {
			return mapRepoErr(err)
		}
		if _, err := r.LockTeam(id); err != nil {
			return mapRepoErr(err)
		}
		compID, status = c.ID, c.Status
		n, err := r.TeamHistoryCount(id)
		if err != nil {
			return fmt.Errorf("team history: %w", err)
		}
		if n > 0 {
			return ErrTeamHasHistory
		}
		rows, err := r.ListTeamStageTeams(id)
		if err != nil {
			return err
		}
		stageIDs := make([]uuid.UUID, len(rows))
		for i, row := range rows {
			stageIDs[i] = row.StageID
		}
		if err := r.LockStages(stageIDs); err != nil {
			return err
		}
		for _, sid := range stageIDs {
			cnt, err := r.CountSessionsByStage(sid)
			if err != nil {
				return fmt.Errorf("count sessions: %w", err)
			}
			if cnt > 0 {
				return ErrStageNotEditable
			}
		}
		if err := r.DeleteTeam(id); err != nil {
			return fmt.Errorf("delete team: %w", err)
		}
		for _, sid := range stageIDs {
			if err := compactStageTeams(r, sid); err != nil {
				return err
			}
		}
		return touchContent(r, compID, s.clock.Now(), &status)
	})
	if err != nil {
		return "", err
	}
	s.contentChanged(compID, status)
	return status, nil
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

// RotateCode grubun katılım kodunu yeniler; cihazlar iptal edilir (PC §8.4, E25). `revoked` olayını
// controllers.RevocationHook yayınlar.
func (s *Studio) RotateCode(ctx context.Context, teamID uuid.UUID) (string, error) {
	t, err := s.store.Repo(ctx).FindTeam(teamID)
	if err != nil {
		return "", mapRepoErr(err)
	}
	return s.access.RotateCode(ctx, t.CompetitionID, teamID)
}

// ---- etap grupları

// ListStageTeams etabın grup kayıtlarını gruplarıyla döner.
func (s *Studio) ListStageTeams(ctx context.Context, stageID uuid.UUID) ([]StageTeamView, error) {
	r := s.store.Repo(ctx)
	if _, err := r.FindStage(stageID); err != nil {
		return nil, mapRepoErr(err)
	}
	return stageMembers(r, stageID)
}

// SetStageTeams etabın grup listesini verilen sıraya göre yazar (PC §8.4).
//
// Etapta açık oturum yoksa ve etap pending ise liste tam değiştirilir; önceki etaptan gelen
// (entry=advanced) kayıtlar listede kalmalıdır. Açık oturum varsa yalnızca lobby/revealed/scoreboard
// durumunda ve yalnızca ekleme yönünde (mevcut kayıtlar listede kalır, sırası değişmez) izin verilir.
// Diğer durumlarda 409 stage_not_editable. withdrawn kayıtlar dokunulmaz kalır ve listede olamaz.
func (s *Studio) SetStageTeams(ctx context.Context, stageID uuid.UUID, teamIDs []uuid.UUID) ([]StageTeamView, string, error) {
	var out []StageTeamView
	var compID uuid.UUID
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		st0, err := r.FindStage(stageID)
		if err != nil {
			return mapRepoErr(err)
		}
		c, err := r.LockCompetition(st0.CompetitionID)
		if err != nil {
			return mapRepoErr(err)
		}
		stage, err := r.LockStage(stageID)
		if err != nil {
			return mapRepoErr(err)
		}
		compID, status = c.ID, c.Status
		if hasDuplicate(teamIDs) {
			return ErrValidation
		}
		open, err := r.FindOpenSessionOfStage(stageID)
		hasOpen := err == nil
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
		byID := make(map[uuid.UUID]models.Team, len(teams))
		for _, t := range teams {
			if t.CompetitionID != compID {
				return ErrValidation
			}
			byID[t.ID] = t
		}
		colors, shapes := map[string]bool{}, map[string]bool{}
		for _, id := range teamIDs {
			t := byID[id]
			if colors[t.Color] {
				return ErrTeamColorTaken
			}
			if shapes[t.Shape+"/"+t.Fill] {
				return ErrTeamShapeTaken
			}
			colors[t.Color], shapes[t.Shape+"/"+t.Fill] = true, true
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
		if err := touchContent(r, compID, now, &status); err != nil {
			return err
		}
		out, err = stageMembers(r, stageID)
		return err
	})
	if err != nil {
		return nil, "", err
	}
	s.contentChanged(compID, status)
	return out, status, nil
}

// WithdrawTeam grubu etaptan çeker (PC §8.4, E15; geri alma yok, S19). Satır silinmez: status
// `withdrawn`; `withdrawn_at`, `withdraw_reason` ve çeken rol (`withdrawn_by`: scope doluysa host,
// değilse admin) kalıcı denetim izi olarak yazılır. Grup sıralamaya ve ilerlemeye girmez, cevap
// yetkisi biter (403 team_not_in_stage) ve puanlamada cevabı sayılmaz. Etap tamamlanmışsa 409
// stage_finalized. Zaten çekilmişse idempotent (ilk kayıt korunur). scope doluysa (host) etap o
// yarışmaya ait olmalıdır, yoksa 404.
//
// Yarışma durumu (PC §3.3): withdraw yalnızca readiness'ı bozuyorsa (`ready` yarışmada ilk etapta
// etkin grup 2'nin altına inerse) `draft`'a düşürür; aksi hâlde durum ve updated_at değişmez. İkinci
// dönüş değeri yarışmanın son durumudur.
func (s *Studio) WithdrawTeam(ctx context.Context, stageID, teamID uuid.UUID, reason string, scope *uuid.UUID) (*models.StageTeam, string, error) {
	reason = strings.TrimSpace(reason)
	if !validReason(reason) {
		return nil, "", ErrValidation
	}
	by := models.ActorAdmin
	if scope != nil {
		by = models.ActorHost
	}
	var out models.StageTeam
	var compID uuid.UUID
	var status string
	err := s.store.InTx(ctx, func(r *repository.Repo) error {
		st0, err := r.FindStage(stageID)
		if err != nil {
			return mapRepoErr(err)
		}
		if scope != nil && st0.CompetitionID != *scope {
			return ErrNotFound
		}
		c, err := r.LockCompetition(st0.CompetitionID)
		if err != nil {
			return mapRepoErr(err)
		}
		stage, err := r.LockStage(stageID)
		if err != nil {
			return mapRepoErr(err)
		}
		compID, status = c.ID, c.Status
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
		if c.Status != models.CompetitionReady {
			return nil
		}
		rep, err := computeReadiness(r, c)
		if err != nil {
			return err
		}
		if rep.Ready {
			return nil
		}
		return touchContent(r, compID, now, &status)
	})
	if err != nil {
		return nil, "", err
	}
	s.contentChanged(compID, status)
	return &out, status, nil
}
