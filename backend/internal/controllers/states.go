package controllers

import (
	"context"
	"maps"
	"time"

	"github.com/MSheker20/Sorla/backend/internal/dto"
	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/services"
	"github.com/google/uuid"
)

// playKey aynı hesabı paylaşabilen play isteklerinin anahtarıdır.
type playKey struct {
	game uuid.UUID
	lang string
}

// playShared play durumunun oyundaki bütün telefonlar için ortak kısmıdır; paylaşıldığından değiştirilmez.
type playShared struct {
	now   time.Time
	sess  uuid.UUID            // oturum yoksa uuid.Nil
	view  *services.PlayShared // oturum yoksa nil
	dir   *services.Directory
	media map[uuid.UUID]string
}

func (b *stateBuilder) loadPlayShared(ctx context.Context, gameID uuid.UUID, lang string) (*playShared, error) {
	s, err := b.game.LatestSession(ctx, gameID)
	if err != nil {
		return nil, err
	}
	out := &playShared{now: b.game.Now()}
	if s == nil {
		if out.dir, err = b.game.Directory(ctx, gameID, uuid.Nil, false, nil); err != nil {
			return nil, err
		}
	} else {
		out.sess = s.ID
		if out.view, err = b.game.PlayShared(ctx, s.ID, lang); err != nil {
			return nil, err
		}
		if out.dir, err = b.game.Directory(ctx, gameID, s.StageID, false, out.view.ThemeID()); err != nil {
			return nil, err
		}
	}
	// Play soru medyası almaz (PC §5.1): yalnız grup logoları ve tema.
	if out.media, err = b.media(ctx, out.dir.MediaIDs(false)); err != nil {
		return nil, err
	}
	return out, nil
}

// play GET /play/state gövdesini üretir. Oturum yoksa (henüz açılmadı) oturumsuz durum döner.
// Ortak kısım aynı anda gelen isteklerde bir kez hesaplanır; gruba özel alanlar her istekte eklenir.
func (b *stateBuilder) play(ctx context.Context, p *services.PlayerPrincipal, lang string) (*dto.PlayState, error) {
	sh, err := b.plays.Do(ctx, playKey{p.GameID, lang}, func(ctx context.Context) (*playShared, error) {
		return b.loadPlayShared(ctx, p.GameID, lang)
	})
	if err != nil {
		return nil, err
	}
	in := dto.PlayInput{TeamID: p.TeamID, Now: sh.now, Lang: lang, Dir: sh.dir, Media: sh.media}
	if sh.view != nil {
		in.View = sh.view.ForTeam(p.TeamID)
		in.HostConnected = b.presence.HostConnected(sh.sess)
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
		// Etapta olmayan grubun logosu ortak haritada yoktur; ortak harita değiştirilmez.
		own, err := b.media(ctx, selfLogo(in.Self))
		if err != nil {
			return nil, err
		}
		in.Media = maps.Clone(sh.media)
		maps.Copy(in.Media, own)
	}
	// Etapta olmayan grubun (TeamInfo) durumu boştur; aktif sayılmaz.
	in.CanAnswer = in.View != nil && in.View.PlayerMayAnswer && in.Self.Status == models.StageTeamActive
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
