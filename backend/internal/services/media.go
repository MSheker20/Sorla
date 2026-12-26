package services

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"path/filepath"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/internal/repository"
	"github.com/MSheker20/Sorla/backend/pkg/mediaproc"
	"github.com/google/uuid"
)

// Medya hata kodları (PC §8.6, §11 E37/E38).
var (
	ErrImageTooLargeDimensions = newErr("image_too_large_dimensions")
	ErrCorruptFile             = newErr("corrupt_file")
	ErrMediaInUse              = newErr("media_in_use")
	ErrStorageFull             = newErr("storage_full")
	// ErrStorageQuota hesabın depolama kotası doldu.
	ErrStorageQuota = newErr("storage_quota")
)

// MediaInUseError silinmek istenen medyanın referans sayısını taşır (409 media_in_use + usage_count).
type MediaInUseError struct {
	UsageCount int
}

func (e *MediaInUseError) Error() string { return ErrMediaInUse.Code }

// Unwrap errors.Is(err, ErrMediaInUse) ve Code eşlemesini sağlar.
func (e *MediaInUseError) Unwrap() error { return ErrMediaInUse }

const (
	// OrphanMinAge yetim temizliğinin dokunmadığı en genç dosya yaşıdır: dosyası yazılmış ama kaydı
	// henüz commit edilmemiş, süren bir yüklemenin dosyası silinmesin.
	OrphanMinAge = time.Hour
	// maxMediaLabelRunes media_assets.label sınırıdır.
	maxMediaLabelRunes = 80
	// maxMissingLogged DB'de olup diskte olmayan kayıtlardan en çok kaçının kimliğinin loglanacağı.
	maxMissingLogged = 20
	// DefaultMediaDecodeSlots aynı anda çözülebilen görsel sayısının güvenli varsayılanıdır (PC §9.6):
	// bir görsel çözülürken en çok 128 MB tutar (mediaproc); tek yuva bellek tavanını öngörülebilir kılar.
	DefaultMediaDecodeSlots = 1
)

// MediaOptions Media yapılandırmasıdır.
type MediaOptions struct {
	Store   *repository.Store
	Storage *mediaproc.Storage
	// Processor nil ise DecodeSlots (boşsa DefaultMediaDecodeSlots) eşzamanlı çözmeli işlemci kullanılır.
	Processor   *mediaproc.Processor
	DecodeSlots int
	// QuotaBytes site varsayılanı ayarlanmamışken hesabın toplam medya sınırıdır (MEDIA_QUOTA_MB); 0 ise hiçbir hesapta kota uygulanmaz (seed).
	QuotaBytes int64
	// Disk yükleme kökünün boş yerini ölçer; nil ise disk koruması yoktur (seed).
	Disk  func() (DiskSpace, error)
	Clock Clock
}

// Media medya kütüphanesi servisidir (PC §3.10, §8.6, §9.6).
type Media struct {
	store   *repository.Store
	storage *mediaproc.Storage
	proc    *mediaproc.Processor
	heavy   chan struct{}
	clock   Clock
	quota   int64
	disk    func() (DiskSpace, error)
}

// NewMedia Media üretir.
func NewMedia(o MediaOptions) *Media {
	if o.Processor == nil {
		slots := o.DecodeSlots
		if slots < 1 {
			slots = DefaultMediaDecodeSlots
		}
		o.Processor = mediaproc.NewProcessor(slots)
	}
	if o.Clock == nil {
		o.Clock = RealClock{}
	}
	return &Media{store: o.Store, storage: o.Storage, proc: o.Processor, heavy: make(chan struct{}, o.Processor.Capacity()), clock: o.Clock, quota: o.QuotaBytes, disk: o.Disk}
}

// AcquireSlot dosyayı belleğe alan işler (yükleme, geri yükleme, içe aktarma) için ortak yuva alır; sıra
// gelene ya da istek iptal edilene dek bekler. Kapasite görsel çözme yuvası kadardır.
func (m *Media) AcquireSlot(ctx context.Context) (release func(), err error) {
	select {
	case m.heavy <- struct{}{}:
		return func() { <-m.heavy }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// Storage dosya deposunu döner (geliştirme sunumu için).
func (m *Media) Storage() *mediaproc.Storage { return m.storage }

// MediaURL depolama anahtarının herkese açık yoludur: `/uploads/<ilk 2 hex>/<anahtar>`.
func MediaURL(key string) string {
	if len(key) < 2 {
		return ""
	}
	return "/uploads/" + key[:2] + "/" + key
}

// MediaItem kayıt + kullanım sayısıdır.
type MediaItem struct {
	Asset      models.MediaAsset
	UsageCount int
}

// UploadInput yükleme girdisidir. Kind boşsa türden belirlenir; doluysa tespit edilen türle eşleşmelidir.
type UploadInput struct {
	Data         []byte
	OriginalName string
	Label        string
	Kind         string
	OwnerID      uuid.UUID // uuid.Nil: sistem medyası (S42)
}

// Upload dosyayı doğrular, (görselse) yeniden kodlar, rastgele adla diske yazar ve kaydı açar.
// Kayıt yazılamazsa dosya silinir; yarım dosya ya da kaydı olmayan dosya bırakılmaz.
func (m *Media) Upload(ctx context.Context, in UploadInput) (*MediaItem, error) {
	if in.Kind != "" && !validMediaKind(in.Kind) {
		return nil, ErrValidation
	}
	label, err := normalizeLabel(in.Label)
	if err != nil {
		return nil, err
	}
	res, err := m.proc.Process(ctx, in.Data)
	if err != nil {
		return nil, mapProcessError(err)
	}
	if in.Kind != "" && in.Kind != string(res.Format.Kind) {
		return nil, ErrUnsupportedMediaType
	}
	asset := models.MediaAsset{Kind: string(res.Format.Kind), Mime: res.Format.Mime,
		SizeBytes: len(res.Data), SHA256: res.SHA256, OriginalName: mediaproc.SanitizeName(in.OriginalName), Label: label}
	if in.OwnerID != uuid.Nil {
		owner := in.OwnerID
		asset.OwnerID = &owner
	}
	if res.Format.Kind == mediaproc.KindImage {
		w, h := res.Width, res.Height
		asset.Width, asset.Height = &w, &h
	}
	if err := m.save(ctx, &asset, res.Format.Ext, res.Data); err != nil {
		return nil, err
	}
	return &MediaItem{Asset: asset}, nil
}

// checkDisk yazılacak dosyadan sonra yeterli boş yer kalacağını denetler. Ölçüm okunamazsa yükleme engellenmez.
func (m *Media) checkDisk(ctx context.Context, size int) error {
	if m.disk == nil {
		return nil
	}
	d, err := m.disk()
	if err != nil {
		slog.WarnContext(ctx, "disk space unavailable; upload guard skipped", "err", err)
		return nil
	}
	if d.refuses(size) {
		return ErrStorageFull
	}
	return nil
}

// save dosyayı rastgele adla yazar ve kaydını kota içinde açar; kayıt açılamazsa dosyayı siler. Medya dosyası yazan
// her yol buradan geçer.
func (m *Media) save(ctx context.Context, asset *models.MediaAsset, ext string, data []byte) error {
	key, err := mediaproc.NewKey(ext)
	if err != nil {
		return fmt.Errorf("media key: %w", err)
	}
	if err := m.checkDisk(ctx, len(data)); err != nil {
		return err
	}
	if err := m.storage.Write(key, data); err != nil {
		if mediaproc.IsNoSpace(err) {
			return ErrStorageFull
		}
		return fmt.Errorf("write media: %w", err)
	}
	asset.StorageKey = key
	if err := m.createWithinQuota(ctx, asset); err != nil {
		if rerr := m.storage.Remove(key); rerr != nil {
			slog.WarnContext(ctx, "media cleanup after failed insert", "err", rerr)
		}
		return err
	}
	return nil
}

// copyAsset başka hesabın medyasını bayt bayt kopyalar: yeniden kodlamak JPEG'i bozar, SHA'yı değiştirirdi. Hesapta aynı
// içerik varsa onu döner (isNew=false). Özgün ad ve etiket kopyalanmaz. Dosya diskte yoksa ErrFileMissing.
func (m *Media) copyAsset(ctx context.Context, owner uuid.UUID, src models.MediaAsset) (id uuid.UUID, isNew bool, err error) {
	release, err := m.AcquireSlot(ctx)
	if err != nil {
		return uuid.Nil, false, err
	}
	defer release()
	same, err := m.store.Repo(ctx).FindMediaBySHA(owner, src.Kind, src.SHA256)
	if err == nil {
		return same.ID, false, nil
	}
	if !errors.Is(err, repository.ErrNotFound) {
		return uuid.Nil, false, err
	}
	f, err := m.storage.Open(src.StorageKey)
	if errors.Is(err, fs.ErrNotExist) {
		return uuid.Nil, false, ErrFileMissing
	}
	if err != nil {
		return uuid.Nil, false, fmt.Errorf("open media: %w", err)
	}
	defer f.Close()
	data, err := io.ReadAll(f)
	if err != nil {
		return uuid.Nil, false, fmt.Errorf("read media: %w", err)
	}
	asset := models.MediaAsset{Kind: src.Kind, Mime: src.Mime, SizeBytes: len(data), SHA256: src.SHA256, Width: src.Width, Height: src.Height,
		OriginalName: mediaproc.SanitizeName(""), OwnerID: &owner}
	if err := m.save(ctx, &asset, strings.TrimPrefix(filepath.Ext(src.StorageKey), "."), data); err != nil {
		return uuid.Nil, false, err
	}
	return asset.ID, true, nil
}

// createWithinQuota kaydı hesabın kotası içinde açar. Hesap satırı kilitlenir: eşzamanlı yüklemeler aynı
// boş yeri iki kez sayamaz.
func (m *Media) createWithinQuota(ctx context.Context, asset *models.MediaAsset) error {
	if m.quota <= 0 || asset.OwnerID == nil {
		return m.store.Repo(ctx).CreateMedia(asset)
	}
	return m.store.InTx(ctx, func(r *repository.Repo) error {
		u, err := r.LockUserByID(*asset.OwnerID)
		if err != nil {
			return err
		}
		quota, err := defaultQuota(r, m.quota)
		if err != nil {
			return err
		}
		caps, err := loadCapabilities(r, u, m.clock.Now(), quota)
		if err != nil {
			return err
		}
		used, err := r.MediaBytes(*asset.OwnerID)
		if err != nil {
			return err
		}
		if used+int64(asset.SizeBytes) > caps.MediaQuota {
			return ErrStorageQuota
		}
		return r.CreateMedia(asset)
	})
}

func mapProcessError(err error) error {
	switch {
	case errors.Is(err, mediaproc.ErrEmpty):
		return ErrFileMissing
	case errors.Is(err, mediaproc.ErrUnsupported):
		return ErrUnsupportedMediaType
	case errors.Is(err, mediaproc.ErrTooLarge):
		return ErrFileTooLarge
	case errors.Is(err, mediaproc.ErrDimensions):
		return ErrImageTooLargeDimensions
	case errors.Is(err, mediaproc.ErrCorrupt):
		return ErrCorruptFile
	}
	return fmt.Errorf("process media: %w", err)
}

func validMediaKind(k string) bool {
	return k == string(mediaproc.KindImage) || k == string(mediaproc.KindAudio) || k == string(mediaproc.KindFont)
}

// normalizeLabel etiketi kırpar; boş → NULL; 80 rune'u aşan ya da kontrol karakteri içeren 400.
func normalizeLabel(s string) (*string, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil, nil
	}
	if !utf8.ValidString(s) || utf8.RuneCountInString(s) > maxMediaLabelRunes {
		return nil, ErrValidation
	}
	for _, r := range s {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
			return nil, ErrValidation
		}
	}
	return &s, nil
}

// MediaPage liste sayfasıdır; NextCursor boşsa son sayfadır.
type MediaPage struct {
	Items      []MediaItem
	NextCursor string
}

// OwnerOf kaydın sahibini döner (repository.OwnerOf; S42).
func (m *Media) OwnerOf(ctx context.Context, kind string, id uuid.UUID) (*uuid.UUID, bool, error) {
	return m.store.Repo(ctx).OwnerOf(kind, id)
}

// ListMedia medyayı türe göre süzerek sayfalı döner (PC §8.1: limit 1–200, opak imleç).
func (m *Media) ListMedia(ctx context.Context, owner uuid.UUID, kind string, limit int, cursor string) (*MediaPage, error) {
	if kind != "" && !validMediaKind(kind) {
		return nil, ErrValidation
	}
	if limit == 0 {
		limit = defaultPageLimit
	}
	if limit < 1 || limit > maxPageLimit {
		return nil, ErrValidation
	}
	at, id, err := decodeCursor(cursor)
	if err != nil {
		return nil, err
	}
	repo := m.store.Repo(ctx)
	rows, err := repo.ListMedia(owner, kind, at, id, limit+1)
	if err != nil {
		return nil, err
	}
	page := &MediaPage{}
	if len(rows) > limit {
		rows = rows[:limit]
		last := rows[limit-1]
		page.NextCursor = encodeCursor(last.CreatedAt, last.ID)
	}
	ids := make([]uuid.UUID, len(rows))
	for i, r := range rows {
		ids[i] = r.ID
	}
	counts, _, err := mediaUsage(repo, ids)
	if err != nil {
		return nil, err
	}
	page.Items = make([]MediaItem, len(rows))
	for i, r := range rows {
		page.Items[i] = MediaItem{Asset: r, UsageCount: counts[r.ID]}
	}
	return page, nil
}

// mediaUsage medyanın sahibinin gördüğü kullanım sayılarıdır. Başka hesapların Keşfet demoları sayılmaz, ayrıca döner.
func mediaUsage(r *repository.Repo, ids []uuid.UUID) (counts map[uuid.UUID]int, demos []uuid.UUID, err error) {
	if counts, err = r.MediaUsageCounts(ids); err != nil {
		return nil, nil, err
	}
	uses, err := r.DemoMediaUses(ids)
	if err != nil {
		return nil, nil, err
	}
	for _, u := range uses {
		counts[u.ID] = max(0, counts[u.ID]-u.N) // iki sorgu arasında açılan demo sayıyı eksiye düşürmesin
		demos = append(demos, u.GameID)
	}
	return counts, demos, nil
}

// mediaInDemoError medyayı yalnız başka hesapların Keşfet demoları kullanıyordur; Studio.DeleteMedia onları kapatıp yeniden dener.
type mediaInDemoError struct{ games []uuid.UUID }

func (e *mediaInDemoError) Error() string { return ErrMediaInUse.Code }
func (e *mediaInDemoError) Unwrap() error { return ErrMediaInUse }

// UpdateLabel etiketi değiştirir (boş → NULL).
func (m *Media) UpdateLabel(ctx context.Context, id uuid.UUID, label string) (*MediaItem, error) {
	l, err := normalizeLabel(label)
	if err != nil {
		return nil, err
	}
	repo := m.store.Repo(ctx)
	if err := repo.UpdateMediaLabel(id, l); err != nil {
		return nil, mapRepoNotFound(err)
	}
	a, err := repo.FindMedia(id)
	if err != nil {
		return nil, mapRepoNotFound(err)
	}
	counts, _, err := mediaUsage(repo, []uuid.UUID{id})
	if err != nil {
		return nil, err
	}
	return &MediaItem{Asset: *a, UsageCount: counts[id]}, nil
}

// DeleteMedia referansı olmayan medyayı siler; varsa *MediaInUseError. Dosya commit'ten sonra
// silinir; silme hatası loglanır, kayıt silinmiş kalır (yetim temizliği sonra siler).
func (m *Media) DeleteMedia(ctx context.Context, id uuid.UUID) error {
	var key string
	err := m.store.InTx(ctx, func(r *repository.Repo) error {
		a, err := r.LockMedia(id)
		if err != nil {
			return mapRepoNotFound(err)
		}
		counts, demos, err := mediaUsage(r, []uuid.UUID{id})
		if err != nil {
			return err
		}
		if n := counts[id]; n > 0 {
			return &MediaInUseError{UsageCount: n}
		}
		if len(demos) > 0 {
			return &mediaInDemoError{games: demos}
		}
		if err := r.DeleteMedia(id); err != nil {
			if repository.IsForeignKeyViolation(err) {
				return &MediaInUseError{UsageCount: 1}
			}
			return err
		}
		key = a.StorageKey
		return nil
	})
	if err != nil {
		return err
	}
	if rerr := m.storage.Remove(key); rerr != nil {
		slog.WarnContext(ctx, "media file remove failed", "media_id", id, "err", rerr)
	}
	return nil
}

func mapRepoNotFound(err error) error {
	if errors.Is(err, repository.ErrNotFound) {
		return ErrNotFound
	}
	return err
}

// OrphanReport başlangıç taramasının sonucudur.
type OrphanReport struct {
	mediaproc.CleanReport
	// MissingOnDisk kaydı olup dosyası diskte olmayan medya sayısıdır (yalnızca raporlanır; E23).
	MissingOnDisk int
}

// CleanupOrphans diskte olup kaydı olmayan, OrphanMinAge'den eski dosyaları ve yarım yazımları siler;
// kaydı olup diskte olmayanları loglar. API açılışında bir kez çalışır.
func (m *Media) CleanupOrphans(ctx context.Context) (OrphanReport, error) {
	var rep OrphanReport
	rows, err := m.store.Repo(ctx).AllMediaKeys()
	if err != nil {
		return rep, err
	}
	known := make(map[string]bool, len(rows))
	for _, r := range rows {
		known[r.StorageKey] = true
	}
	clean, err := m.storage.CleanOrphans(func(k string) bool { return known[k] }, m.clock.Now().Add(-OrphanMinAge))
	rep.CleanReport = clean
	if err != nil {
		return rep, err
	}
	for _, r := range rows {
		if m.storage.Exists(r.StorageKey) {
			continue
		}
		if rep.MissingOnDisk < maxMissingLogged {
			slog.WarnContext(ctx, "media file missing on disk", "media_id", r.ID)
		}
		rep.MissingOnDisk++
	}
	return rep, nil
}
