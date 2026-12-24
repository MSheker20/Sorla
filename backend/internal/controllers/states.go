package controllers

import (
	"context"

	"github.com/MSheker20/Sorla/backend/internal/dto"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
)

// play GET /play/state gövdesini üretir. Oturum yoksa (henüz açılmadı) oturumsuz durum döner.
func (b *stateBuilder) play(ctx context.Context, p *services.PlayerPrincipal, lang string) (*dto.PlayState, error) {
	s, err := b.game.LatestSession(ctx, p.GameID)
	if err != nil {
		return nil, err
	}
	in := dto.PlayInput{TeamID: p.TeamID, Now: b.game.Now(), Lang: lang}
	if s == nil {
		if in.Dir, err = b.game.Directory(ctx, p.GameID, uuid.Nil, false, nil); err != nil {
			return nil, err
		}
	} else {
		if in.View, err = b.game.PublicState(ctx, services.PublicViewRequest{SessionID: s.ID, Audience: services.AudiencePlay,
			TeamID: p.TeamID, Locale: lang}); err != nil {
			return nil, err
		}
		if in.Dir, err = b.game.Directory(ctx, p.GameID, s.StageID, false, in.View.ThemeID); err != nil {
			return nil, err
		}
		in.HostConnected = b.presence.HostConnected(s.ID)
	}
	found := false
	for _, t := range in.Dir.Teams {
		if t.ID == p.TeamID {
			in.Self, found = t, true
			break
		}
	}
	if !found {
		ti, err := b.game.TeamInfo(ctx, p.TeamID)
		if err != nil {
			return nil, err
		}
		in.Self = *ti
	}
	// Etapta olmayan grubun (TeamInfo) durumu boştur; aktif sayılmaz.
	in.CanAnswer = in.View != nil && in.View.PlayerMayAnswer && in.Self.Status == models.StageTeamActive
	// Sızıntı kapısı: PublicState revealed dışında Reveal üretmez; lang yalnızca play'de uygulanır.
	var viewMedia []uuid.UUID
	if in.View != nil {
		viewMedia = in.View.MediaIDs()
	}
	if in.Media, err = b.media(ctx, in.Dir.MediaIDs(false), viewMedia, selfLogo(in.Self)); err != nil {
		return nil, err
	}
	return dto.NewPlayState(in), nil
}

func selfLogo(t services.TeamInfo) []uuid.UUID {
	if t.LogoAssetID == nil {
		return nil
	}
	return []uuid.UUID{*t.LogoAssetID}
}

// display GET /display/state gövdesini üretir.
func (b *stateBuilder) display(ctx context.Context, p *services.DisplayPrincipal, origin string) (*dto.DisplayState, error) {
	s, err := b.game.LatestSession(ctx, p.GameID)
	if err != nil {
		return nil, err
	}
	in := dto.DisplayInput{Now: b.game.Now(), PublicOrigin: origin}
	if s == nil {
		if in.Dir, err = b.game.Directory(ctx, p.GameID, uuid.Nil, false, nil); err != nil {
			return nil, err
		}
	} else {
		if in.View, err = b.game.PublicState(ctx, services.PublicViewRequest{SessionID: s.ID, Audience: services.AudienceDisplay}); err != nil {
			return nil, err
		}
		// Display bağlı cihaz işaretini yalnız lobide gösterir.
		if in.Dir, err = b.game.Directory(ctx, p.GameID, s.StageID, s.Status == models.StatusLobby, in.View.ThemeID); err != nil {
			return nil, err
		}
		in.HostConnected = b.presence.HostConnected(s.ID)
	}
	b.markOffline(in.Dir)
	var viewMedia []uuid.UUID
	if in.View != nil {
		viewMedia = in.View.MediaIDs()
	}
	if in.Media, err = b.media(ctx, in.Dir.MediaIDs(true), viewMedia); err != nil {
		return nil, err
	}
	return dto.NewDisplayState(in), nil
}

// host HostState'i üretir. sessionID uuid.Nil ise (açık oturum yok) session null döner; oyun, host
// cihazları ve display bağlantısı yine doldurulur.
func (b *stateBuilder) host(ctx context.Context, p *services.HostPrincipal, sessionID uuid.UUID, origin string) (*dto.HostState, error) {
	in := dto.HostInput{Now: b.game.Now(), PublicOrigin: origin, DisplayConnected: b.presence.DisplayConnected(p.GameID)}
	stageID := uuid.Nil
	if sessionID != uuid.Nil {
		v, err := b.game.HostState(ctx, sessionID)
		if err != nil {
			return nil, err
		}
		in.View, in.Now, stageID = v, v.ServerNow, v.Session.StageID
		if in.Total, err = b.game.QuestionCount(ctx, stageID); err != nil {
			return nil, err
		}
		in.HostConnected = b.presence.HostConnected(sessionID)
	}
	dir, err := b.game.Directory(ctx, p.GameID, stageID, true, nil)
	if err != nil {
		return nil, err
	}
	b.markOffline(dir)
	in.Dir = dir
	in.Rejoins = b.access.PendingRejoins(p.GameID)
	hs, err := b.access.ListHostSessions(ctx, p.GameID)
	if err != nil {
		return nil, err
	}
	for _, h := range hs {
		label := ""
		if h.Label != nil {
			label = *h.Label
		}
		in.Devices = append(in.Devices, dto.HostDevice{ID: h.ID, Label: label, Origin: h.Origin,
			Connected: b.presence.HostSessionConnected(h.ID), IsSelf: h.ID == p.SessionID})
	}
	var viewMedia []uuid.UUID
	if in.View != nil {
		viewMedia = in.View.MediaIDs()
	}
	if in.Media, err = b.media(ctx, dir.MediaIDs(false), viewMedia); err != nil {
		return nil, err
	}
	return dto.NewHostState(in), nil
}

func (b *stateBuilder) markOffline(d *services.Directory) {
	for i := range d.Teams {
		d.Teams[i].Offline = b.access.TeamOffline(d.Teams[i].ID)
	}
}
