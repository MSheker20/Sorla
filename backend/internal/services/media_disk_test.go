package services

import (
	"bytes"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Yazılacak dosyadan sonra 2 GB kalmalıdır: yükleme, geri yükleme ve Keşfet kopyası durur, yarım iş kalmaz.
// Hesapta bulunan dosya yeniden kullanılır; ölçüm okunamazsa engel yoktur.
func TestDiskGuard(t *testing.T) {
	const keep = uint64(2 << 30)
	e := newExploreEnv(t)
	src, _, _, _ := e.rich()
	m := e.x.media
	free, diskErr := keep, error(nil)
	png := pngBytes(t, 64, 64)
	up := func(owner uuid.UUID) (*MediaItem, error) {
		return m.Upload(e.ctx, UploadInput{OwnerID: owner, Data: png})
	}
	a, b := e.account("Yükleyen"), e.account("Kopyalayan")
	item, err := up(a) // Disk nil: koruma yok (seed)
	require.NoError(t, err)
	size := uint64(item.Asset.SizeBytes)
	m.disk = func() (DiskSpace, error) { return DiskSpace{FreeBytes: free}, diskErr }

	free = keep + size
	_, err = up(a)
	require.NoError(t, err, "tam 2 GB kalıyor")
	free--
	before := e.mediaOf(a)
	_, err = up(a)
	require.ErrorIs(t, err, ErrStorageFull)
	assert.Equal(t, before, e.mediaOf(a))

	// Geri yükleme: dosyası hesapta olan yedek açılır, olmayan hiçbir şey bırakmaz.
	quiz := e.newQuiz()
	require.NoError(t, testStore.DB().Exec(`UPDATE quizzes SET cover_asset_id = ? WHERE id = ?`, item.Asset.ID, quiz).Error)
	backup, err := e.studio.PrepareBackup(e.ctx, quiz)
	require.NoError(t, err)
	var zip bytes.Buffer
	require.NoError(t, backup.Write(e.ctx, m.storage, &zip))
	restore := func(owner uuid.UUID) error {
		_, err := e.studio.RestoreBackup(e.ctx, m, owner, bytes.NewReader(zip.Bytes()), int64(zip.Len()))
		return err
	}
	quizzes := func(owner uuid.UUID) int {
		return e.countRows(`SELECT count(*) FROM quizzes WHERE owner_id = ?`, owner)
	}
	free = 0
	require.NoError(t, restore(a))
	require.ErrorIs(t, restore(b), ErrStorageFull)

	// Kopya: disk ortasında dolarsa yazılanlar geri alınır.
	free = keep + 1000
	m.disk = func() (DiskSpace, error) {
		d := DiskSpace{FreeBytes: free}
		free -= 400
		return d, nil
	}
	_, _, err = e.x.Copy(e.ctx, b, src, CopyInput{RequestID: uuid.New()})
	require.ErrorIs(t, err, ErrStorageFull)
	assert.Less(t, free, keep+600, "en az bir dosya yazıldıktan sonra durdu")
	assert.Zero(t, e.mediaOf(b))
	assert.Zero(t, quizzes(b))

	m.disk = func() (DiskSpace, error) { return DiskSpace{}, diskErr }
	diskErr = errors.New("ölçülemedi")
	e.copyAll(b, src)
	diskErr = nil
	e.copyAll(b, src) // hepsi hesapta: disk dolu olsa da kopyalanır
	e.newQuiz()       // dosyasız iş etkilenmez
	assert.Equal(t, 2, quizzes(b))
}
