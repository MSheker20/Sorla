package services

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/png"
	"io/fs"
	"path/filepath"
	"strings"
	"testing"

	"github.com/MSheker20/Sorla/backend/internal/models"
	"github.com/MSheker20/Sorla/backend/pkg/mediaproc"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func pngBytes(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	img.Set(0, 0, color.RGBA{R: 200, A: 255})
	var buf bytes.Buffer
	require.NoError(t, png.Encode(&buf, img))
	return buf.Bytes()
}

func TestMediaServiceLifecycle(t *testing.T) {
	ctx := context.Background()
	st, err := mediaproc.NewStorage(t.TempDir())
	require.NoError(t, err)
	m := NewMedia(MediaOptions{Store: testStore, Storage: st, Clock: NewFakeClock(t0)})
	assert.Same(t, st, m.Storage())

	_, err = m.Upload(ctx, UploadInput{Data: nil, OriginalName: "x.png"})
	require.ErrorIs(t, err, ErrFileMissing)
	_, err = m.Upload(ctx, UploadInput{Data: []byte("düz metin dosyası"), OriginalName: "x.txt"})
	require.ErrorIs(t, err, ErrUnsupportedMediaType)
	_, err = m.Upload(ctx, UploadInput{Data: pngBytes(t, 64, 64), Kind: "video"})
	require.ErrorIs(t, err, ErrValidation)
	_, err = m.Upload(ctx, UploadInput{Data: pngBytes(t, 64, 64), Kind: "audio"})
	require.ErrorIs(t, err, ErrUnsupportedMediaType)
	_, err = m.Upload(ctx, UploadInput{Data: pngBytes(t, 64, 64), Label: strings.Repeat("l", 81)})
	require.ErrorIs(t, err, ErrValidation)

	it, err := m.Upload(ctx, UploadInput{OwnerID: testOwner, Data: pngBytes(t, 120, 80), OriginalName: "../../logo.png", Label: " Logo ", Kind: "image"})
	require.NoError(t, err)
	a := it.Asset
	assert.Equal(t, "image", a.Kind)
	require.NotNil(t, a.Width)
	assert.Equal(t, 120, *a.Width)
	require.NotNil(t, a.Label)
	assert.Equal(t, "Logo", *a.Label)
	assert.True(t, st.Exists(a.StorageKey))
	assert.Equal(t, "/uploads/"+a.StorageKey[:2]+"/"+a.StorageKey, MediaURL(a.StorageKey))
	assert.Empty(t, MediaURL("x"))

	page, err := m.ListMedia(ctx, testOwner, "image", 1, "")
	require.NoError(t, err)
	require.Len(t, page.Items, 1)
	_, err = m.ListMedia(ctx, testOwner, "video", 10, "")
	require.ErrorIs(t, err, ErrValidation)
	_, err = m.ListMedia(ctx, testOwner, "", 1000, "")
	require.ErrorIs(t, err, ErrValidation)
	_, err = m.ListMedia(ctx, testOwner, "", 10, "bozuk")
	require.ErrorIs(t, err, ErrValidation)

	up, err := m.UpdateLabel(ctx, a.ID, "")
	require.NoError(t, err)
	assert.Nil(t, up.Asset.Label)
	_, err = m.UpdateLabel(ctx, uuid.New(), "x")
	require.ErrorIs(t, err, ErrNotFound)
	_, err = m.UpdateLabel(ctx, a.ID, "kontrol\x07")
	require.ErrorIs(t, err, ErrValidation)

	// Kullanımdaki medya silinmez.
	q := models.Quiz{OwnerID: testOwner, Title: models.LocalizedText{"tr": "Q"}, PlayersEnabled: true, CoverAssetID: &a.ID}
	require.NoError(t, testStore.DB().Create(&q).Error)
	err = m.DeleteMedia(ctx, a.ID)
	var inUse *MediaInUseError
	require.ErrorAs(t, err, &inUse)
	assert.Equal(t, 1, inUse.UsageCount)
	assert.NotEmpty(t, inUse.Error())
	require.NoError(t, testStore.DB().Model(&q).Update("cover_asset_id", nil).Error)
	require.NoError(t, m.DeleteMedia(ctx, a.ID))
	assert.False(t, st.Exists(a.StorageKey))
	require.ErrorIs(t, m.DeleteMedia(ctx, a.ID), ErrNotFound)

	rep, err := m.CleanupOrphans(ctx)
	require.NoError(t, err)
	assert.GreaterOrEqual(t, rep.MissingOnDisk, 0)
}

// Eşzamanlı yüklemeler de kotayı aşamaz; reddedilen dosya diskte kalmaz, silinen dosyanın yeri açılır.
func TestMediaQuota(t *testing.T) {
	ctx := context.Background()
	st, err := mediaproc.NewStorage(t.TempDir())
	require.NoError(t, err)
	owner := models.User{Email: uuid.NewString() + "@test.local", PasswordHash: "x"}
	require.NoError(t, testStore.Repo(ctx).CreateUser(&owner))
	probe := NewMedia(MediaOptions{Store: testStore, Storage: st, DecodeSlots: 4})
	up := func(m *Media) (*MediaItem, error) {
		return m.Upload(ctx, UploadInput{OwnerID: owner.ID, Data: pngBytes(t, 64, 64)})
	}
	first, err := up(probe)
	require.NoError(t, err)
	size := int64(first.Asset.SizeBytes)
	m := NewMedia(MediaOptions{Store: testStore, Storage: st, DecodeSlots: 4, QuotaBytes: 3 * size})

	errs := make(chan error, 8)
	for range 8 {
		go func() { _, err := up(m); errs <- err }()
	}
	ok := 0
	for range 8 {
		if err := <-errs; err == nil {
			ok++
		} else {
			assert.ErrorIs(t, err, ErrStorageQuota)
		}
	}
	assert.Equal(t, 2, ok)
	files := 0
	require.NoError(t, filepath.WalkDir(st.Root(), func(_ string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			files++
		}
		return err
	}))
	assert.Equal(t, 3, files)

	require.NoError(t, m.DeleteMedia(ctx, first.Asset.ID))
	_, err = up(m)
	require.NoError(t, err)
}
