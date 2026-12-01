package controllers

import (
	"context"

	"github.com/MSheker20/Sorla/backend/internal/dto"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
)

// play GET /play/state gövdesini üretir. Oturum yoksa (henüz açılmadı) oturumsuz durum döner.
func (b *stateBuilder) play(ctx context.Context, p *services.PlayerPrincipal, lang string) (*dto.PlayState, error) {
	s, err := b.game.LatestSession(ctx, p.CompetitionID)
	if err != nil {
		return nil, err
	}
	in := dto.PlayInput{TeamID: p.TeamID, Now: b.game.Now(), Lang: lang}
	if s == nil {
		if in.Dir, err = b.game.Directory(ctx, p.CompetitionID, uuid.Nil); err != nil {
			return nil, err
		}
	} else {
		if in.View, err = b.game.PublicState(ctx, services.PublicViewRequest{SessionID: s.ID, Audience: services.AudiencePlay,
			TeamID: p.TeamID, Locale: lang}); err != nil {
			return nil, err
		}
		if in.Dir, err = b.game.Directory(ctx, p.CompetitionID, s.StageID); err != nil {
			return nil, err
		}
		pc, err := b.game.PlayerContext(ctx, s.ID, p.TeamID)
		if err != nil {
			return nil, err
		}
		in.CanAnswer = pc.CanAnswer
		in.HostConnected = b.hostConnected(s.ID)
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
func (b *stateBuilder) display(ctx context.Context, p *services.DisplayPrincipal) (*dto.DisplayState, error) {
	s, err := b.game.LatestSession(ctx, p.CompetitionID)
	if err != nil {
		return nil, err
	}
	in := dto.DisplayInput{Now: b.game.Now()}
	if s == nil {
		if in.Dir, err = b.game.Directory(ctx, p.CompetitionID, uuid.Nil); err != nil {
			return nil, err
		}
	} else {
		if in.View, err = b.game.PublicState(ctx, services.PublicViewRequest{SessionID: s.ID, Audience: services.AudienceDisplay}); err != nil {
			return nil, err
		}
		if in.Dir, err = b.game.Directory(ctx, p.CompetitionID, s.StageID); err != nil {
			return nil, err
		}
		in.HostConnected = b.hostConnected(s.ID)
	}
	var viewMedia []uuid.UUID
	if in.View != nil {
		viewMedia = in.View.MediaIDs()
	}
	if in.Media, err = b.media(ctx, in.Dir.MediaIDs(true), viewMedia); err != nil {
		return nil, err
	}
	return dto.NewDisplayState(in), nil
}

// host verilen oturumun HostState'ini üretir.
func (b *stateBuilder) host(ctx context.Context, sessionID uuid.UUID) (*dto.HostState, error) {
	v, err := b.game.HostState(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	dir, err := b.game.Directory(ctx, v.Session.CompetitionID, v.Session.StageID)
	if err != nil {
		return nil, err
	}
	total, err := b.game.QuestionCount(ctx, v.Session.StageID)
	if err != nil {
		return nil, err
	}
	media, err := b.media(ctx, dir.MediaIDs(false), v.MediaIDs())
	if err != nil {
		return nil, err
	}
	return dto.NewHostState(dto.HostInput{Now: v.ServerNow, View: v, Dir: dir, Media: media, Total: total,
		HostConnected: b.hostConnected(sessionID)}), nil
}
