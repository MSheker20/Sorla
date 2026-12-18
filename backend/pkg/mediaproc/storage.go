package mediaproc

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"
)

// Dosya izinleri: API yazar, web (nginx) aynı grupla salt okur (DEPLOY §6: api `user: 65532:101`).
const (
	FileMode fs.FileMode = 0o640
	DirMode  fs.FileMode = 0o750
)

// tempPrefix yarım yazımların önekidir: nokta ile başladığı için nginx deseni asla sunmaz,
// yetim temizliği eski olanları siler.
const tempPrefix = ".tmp-"

var (
	// ErrInvalidKey anahtar beklenen `<32 hex>.<izinli uzantı>` biçiminde değil.
	ErrInvalidKey = errors.New("mediaproc: invalid storage key")
	// ErrPathEscape hedef yol yükleme kökünün dışına çıkıyor (ör. sembolik bağ).
	ErrPathEscape = errors.New("mediaproc: path escapes upload root")

	errNoSpace = syscall.ENOSPC

	keyPattern    = regexp.MustCompile(`^[0-9a-f]{32}\.(jpg|png|mp3|ogg|wav|m4a|woff2)$`)
	prefixPattern = regexp.MustCompile(`^[0-9a-f]{2}$`)
)

// NewKey 128 bit crypto/rand anahtar + sunucunun belirlediği uzantıdan depolama anahtarı üretir.
func NewKey(ext string) (string, error) {
	if !ValidExt(ext) {
		return "", ErrUnsupported
	}
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return "", fmt.Errorf("random key: %w", err)
	}
	return hex.EncodeToString(b) + "." + ext, nil
}

// ValidKey anahtarın tam olarak `<32 küçük hex>.<izinli uzantı>` olup olmadığını döner.
func ValidKey(key string) bool { return keyPattern.MatchString(key) }

// Storage yükleme kökü altındaki `<ilk 2 hex>/<anahtar>` düzenini yönetir.
type Storage struct {
	root string
	// beforeRename yalnızca testlerde yazma hatası benzetimi içindir.
	beforeRename func(*os.File) error
}

// NewStorage kökü (yoksa) oluşturur ve sembolik bağlarından arındırılmış mutlak yolunu sabitler.
func NewStorage(root string) (*Storage, error) {
	if root == "" {
		return nil, errors.New("mediaproc: empty upload root")
	}
	if err := os.MkdirAll(root, DirMode); err != nil {
		return nil, fmt.Errorf("create upload root: %w", err)
	}
	abs, err := filepath.Abs(root)
	if err != nil {
		return nil, fmt.Errorf("upload root abs: %w", err)
	}
	real, err := filepath.EvalSymlinks(abs)
	if err != nil {
		return nil, fmt.Errorf("upload root resolve: %w", err)
	}
	return &Storage{root: real}, nil
}

// Root çözümlenmiş kök dizindir.
func (s *Storage) Root() string { return s.root }

// paths anahtarı doğrular ve alt dizin ile tam yolu döner; sonuç her zaman kökün içindedir.
func (s *Storage) paths(key string) (dir, full string, err error) {
	if !ValidKey(key) {
		return "", "", ErrInvalidKey
	}
	dir = filepath.Join(s.root, key[:2])
	full = filepath.Join(dir, key)
	rel, err := filepath.Rel(s.root, full)
	if err != nil || rel != filepath.Join(key[:2], key) {
		return "", "", ErrPathEscape
	}
	return dir, full, nil
}

// ensureDir alt dizini oluşturur ve gerçek bir dizin olduğunu (sembolik bağ değil) doğrular.
func (s *Storage) ensureDir(dir string) error {
	err := os.Mkdir(dir, DirMode)
	switch {
	case err == nil:
		if err := os.Chmod(dir, DirMode); err != nil { // umask'tan bağımsız izin
			return fmt.Errorf("chmod upload dir: %w", err)
		}
	case !errors.Is(err, fs.ErrExist):
		return fmt.Errorf("create upload dir: %w", err)
	}
	fi, err := os.Lstat(dir)
	if err != nil {
		return fmt.Errorf("stat upload dir: %w", err)
	}
	if !fi.IsDir() || fi.Mode()&fs.ModeSymlink != 0 {
		return ErrPathEscape
	}
	return nil
}

// Write içeriği önce aynı dizinde geçici dosyaya yazar, fsync eder, sonra adına taşır (atomik).
// Herhangi bir hatada geçici dosya silinir; yarım dosya kalmaz. Hedef varsa fs.ErrExist döner.
func (s *Storage) Write(key string, data []byte) (err error) {
	dir, full, err := s.paths(key)
	if err != nil {
		return err
	}
	if err := s.ensureDir(dir); err != nil {
		return err
	}
	if _, err := os.Lstat(full); err == nil {
		return fs.ErrExist
	}
	f, err := os.CreateTemp(dir, tempPrefix+"*")
	if err != nil {
		return fmt.Errorf("create temp: %w", err)
	}
	tmp := f.Name()
	closed := false
	defer func() {
		if err == nil {
			return
		}
		if !closed {
			_ = f.Close() // hata yolu: asıl hata döner, kapanış hatası ikincildir
		}
		_ = os.Remove(tmp) // hata yolu: geçici dosya kalırsa yetim temizliği siler
	}()
	if _, err = f.Write(data); err != nil {
		return fmt.Errorf("write temp: %w", err)
	}
	if err = f.Chmod(FileMode); err != nil {
		return fmt.Errorf("chmod temp: %w", err)
	}
	if err = f.Sync(); err != nil {
		return fmt.Errorf("sync temp: %w", err)
	}
	if s.beforeRename != nil {
		if err = s.beforeRename(f); err != nil {
			return err
		}
	}
	closed = true
	if err = f.Close(); err != nil {
		return fmt.Errorf("close temp: %w", err)
	}
	if err = os.Rename(tmp, full); err != nil {
		return fmt.Errorf("rename temp: %w", err)
	}
	return nil
}

// Open medya dosyasını okumak için açar; yoksa fs.ErrNotExist döner.
func (s *Storage) Open(key string) (*os.File, error) {
	_, full, err := s.paths(key)
	if err != nil {
		return nil, err
	}
	return os.Open(full)
}

// Spool adsız geçici dosya açar: ad hemen silinir, içerik Close ile yok olur. Kök dizindedir, çünkü
// üretimde /tmp bellektedir (tmpfs) ve konteynerin bellek sınırına sayılır.
func (s *Storage) Spool() (*os.File, error) {
	f, err := os.CreateTemp(s.root, tempPrefix+"*")
	if err != nil {
		return nil, fmt.Errorf("create spool: %w", err)
	}
	if err := os.Remove(f.Name()); err != nil {
		_ = f.Close() // asıl hata silmedir
		return nil, fmt.Errorf("unlink spool: %w", err)
	}
	return f, nil
}

// Remove dosyayı siler; zaten yoksa hata değildir.
func (s *Storage) Remove(key string) error {
	_, full, err := s.paths(key)
	if err != nil {
		return err
	}
	if err := os.Remove(full); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("remove media file: %w", err)
	}
	return nil
}

// Exists anahtarın diskte normal dosya olarak bulunup bulunmadığını döner.
func (s *Storage) Exists(key string) bool {
	_, full, err := s.paths(key)
	if err != nil {
		return false
	}
	fi, err := os.Lstat(full)
	return err == nil && fi.Mode().IsRegular()
}

// IsNoSpace hatanın disk dolu / kota aşımı olup olmadığını döner.
func IsNoSpace(err error) bool {
	return errors.Is(err, syscall.ENOSPC) || errors.Is(err, syscall.EDQUOT)
}

// CleanReport yetim temizliğinin sayılarıdır (dosya adı loglanmaz).
type CleanReport struct {
	RemovedFiles int // kaydı olmayan, eşikten eski medya dosyaları
	RemovedTemps int // eşikten eski yarım yazımlar
	Unknown      int // tanınmayan adlar (dokunulmadı)
	Failed       int // silinemeyenler
}

// CleanOrphans kökün `<2 hex>/` alt dizinlerini tarar: known(anahtar) false dönen ve cutoff'tan
// eski medya dosyalarını ve cutoff'tan eski geçici dosyaları siler. Sembolik bağlar izlenmez;
// biçimi tanınmayan dosyalara dokunulmaz. Eşik, süren bir yüklemenin (dosya yazıldı, kayıt henüz
// commit edilmedi) dosyasını silmemek içindir.
func (s *Storage) CleanOrphans(known func(key string) bool, cutoff time.Time) (CleanReport, error) {
	var rep CleanReport
	top, err := os.ReadDir(s.root)
	if err != nil {
		return rep, fmt.Errorf("read upload root: %w", err)
	}
	for _, d := range top {
		if !d.IsDir() || d.Type()&fs.ModeSymlink != 0 || !prefixPattern.MatchString(d.Name()) {
			if !d.IsDir() {
				rep.Unknown++
			}
			continue
		}
		sub := filepath.Join(s.root, d.Name())
		entries, err := os.ReadDir(sub)
		if err != nil {
			return rep, fmt.Errorf("read upload dir: %w", err)
		}
		for _, e := range entries {
			if !e.Type().IsRegular() {
				rep.Unknown++
				continue
			}
			info, err := e.Info()
			if err != nil {
				continue // tarama sırasında silinmiş
			}
			name := e.Name()
			isTemp := strings.HasPrefix(name, tempPrefix)
			isOrphan := ValidKey(name) && name[:2] == d.Name() && !known(name)
			switch {
			case !isTemp && !ValidKey(name):
				rep.Unknown++
			case (isTemp || isOrphan) && info.ModTime().Before(cutoff):
				if err := os.Remove(filepath.Join(sub, name)); err != nil && !errors.Is(err, fs.ErrNotExist) {
					rep.Failed++
					continue
				}
				if isTemp {
					rep.RemovedTemps++
				} else {
					rep.RemovedFiles++
				}
			}
		}
	}
	return rep, nil
}
