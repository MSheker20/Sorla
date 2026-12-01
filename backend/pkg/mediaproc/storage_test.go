package mediaproc

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sync"
	"testing"
	"time"
)

var keyRe = regexp.MustCompile(`^[0-9a-f]{32}\.png$`)

func newStorage(t *testing.T) (*Storage, string) {
	t.Helper()
	root := t.TempDir()
	s, err := NewStorage(root)
	if err != nil {
		t.Fatal(err)
	}
	return s, s.Root()
}

func TestNewKeyRandomAndWellFormed(t *testing.T) {
	t.Parallel()
	seen := map[string]bool{}
	prefixes := map[string]bool{}
	for i := 0; i < 2000; i++ {
		k, err := NewKey("png")
		if err != nil {
			t.Fatal(err)
		}
		if !keyRe.MatchString(k) || !ValidKey(k) {
			t.Fatalf("bad key %q", k)
		}
		if seen[k] {
			t.Fatalf("duplicate key %q", k)
		}
		seen[k] = true
		prefixes[k[:2]] = true
	}
	// 2000 anahtar 256 önekin büyük kısmına yayılmalı (sıralı/sabit üretim yok).
	if len(prefixes) < 200 {
		t.Fatalf("only %d distinct prefixes", len(prefixes))
	}
	if _, err := NewKey("php"); !errors.Is(err, ErrUnsupported) {
		t.Fatalf("NewKey(php) err = %v", err)
	}
	if _, err := NewKey("../png"); !errors.Is(err, ErrUnsupported) {
		t.Fatalf("NewKey(../png) err = %v", err)
	}
}

func TestValidKey(t *testing.T) {
	t.Parallel()
	good := "0123456789abcdef0123456789abcdef"
	for _, k := range []string{good + ".jpg", good + ".png", good + ".mp3", good + ".ogg", good + ".wav", good + ".m4a", good + ".woff2"} {
		if !ValidKey(k) {
			t.Errorf("ValidKey(%q) = false", k)
		}
	}
	for _, k := range []string{
		"", good, good + ".", good + ".webp", good + ".svg", good + ".html", good + ".php", good + ".png.php",
		good + ".PNG", "0123456789ABCDEF0123456789ABCDEF.png", good[:31] + ".png", good + "0.png",
		"../" + good + ".png", "..%2f" + good + ".png", "/" + good + ".png", "ab/" + good + ".png",
		good + ".png\x00.php", ".tmp-123", good + ".png/", " " + good + ".png",
	} {
		if ValidKey(k) {
			t.Errorf("ValidKey(%q) = true", k)
		}
	}
}

func TestWriteLayoutAndPermissions(t *testing.T) {
	t.Parallel()
	s, root := newStorage(t)
	key, err := NewKey("png")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Write(key, []byte("data")); err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(root, key[:2], key)
	got, err := os.ReadFile(p)
	if err != nil || string(got) != "data" {
		t.Fatalf("read back: %q %v", got, err)
	}
	if runtime.GOOS != "windows" {
		fi, _ := os.Stat(p)
		if fi.Mode().Perm() != FileMode {
			t.Fatalf("file mode %v, want %v", fi.Mode().Perm(), FileMode)
		}
		di, _ := os.Stat(filepath.Dir(p))
		if di.Mode().Perm() != DirMode {
			t.Fatalf("dir mode %v, want %v", di.Mode().Perm(), DirMode)
		}
	}
	assertNoTemp(t, root)
	if !s.Exists(key) {
		t.Fatal("Exists = false")
	}
	if err := s.Write(key, []byte("again")); !errors.Is(err, fs.ErrExist) {
		t.Fatalf("overwrite err = %v, want ErrExist", err)
	}
	if err := s.Remove(key); err != nil {
		t.Fatal(err)
	}
	if s.Exists(key) {
		t.Fatal("still exists after Remove")
	}
}

func TestWriteRejectsTraversalKeys(t *testing.T) {
	t.Parallel()
	s, root := newStorage(t)
	outside := filepath.Dir(root)
	for _, k := range []string{"../evil.png", "..%2fevil.png", "ab/../../evil.png", "/etc/passwd", "../../" + "0123456789abcdef0123456789abcdef.png"} {
		if err := s.Write(k, []byte("x")); !errors.Is(err, ErrInvalidKey) {
			t.Fatalf("Write(%q) err = %v", k, err)
		}
		if err := s.Remove(k); !errors.Is(err, ErrInvalidKey) {
			t.Fatalf("Remove(%q) err = %v", k, err)
		}
	}
	if _, err := os.Stat(filepath.Join(outside, "evil.png")); err == nil {
		t.Fatal("file escaped root")
	}
}

func TestWriteRefusesSymlinkedPrefix(t *testing.T) {
	t.Parallel()
	s, root := newStorage(t)
	outside := t.TempDir()
	key, _ := NewKey("png")
	if err := os.Symlink(outside, filepath.Join(root, key[:2])); err != nil {
		t.Skip("symlink unsupported:", err)
	}
	if err := s.Write(key, []byte("x")); !errors.Is(err, ErrPathEscape) {
		t.Fatalf("Write via symlink err = %v, want ErrPathEscape", err)
	}
	entries, _ := os.ReadDir(outside)
	if len(entries) != 0 {
		t.Fatalf("wrote outside root: %v", entries)
	}
}

func TestWriteFailureLeavesNoPartialFile(t *testing.T) {
	t.Parallel()
	s, root := newStorage(t)
	boom := errors.New("disk full")
	s.beforeRename = func(*os.File) error { return boom }
	key, _ := NewKey("png")
	if err := s.Write(key, []byte("partial")); !errors.Is(err, boom) {
		t.Fatalf("err = %v", err)
	}
	if s.Exists(key) {
		t.Fatal("final file exists after failure")
	}
	assertNoTemp(t, root)
}

func TestIsNoSpace(t *testing.T) {
	t.Parallel()
	if IsNoSpace(errors.New("x")) {
		t.Fatal("plain error reported as no space")
	}
	if !IsNoSpace(&fs.PathError{Op: "write", Path: "x", Err: errNoSpace}) {
		t.Fatal("ENOSPC not detected")
	}
}

func TestConcurrentWrites(t *testing.T) {
	t.Parallel()
	s, root := newStorage(t)
	var wg sync.WaitGroup
	keys := make(chan string, 64)
	for i := 0; i < 64; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			k, err := NewKey("mp3")
			if err != nil {
				t.Error(err)
				return
			}
			if err := s.Write(k, []byte(k)); err != nil {
				t.Error(err)
				return
			}
			keys <- k
		}()
	}
	wg.Wait()
	close(keys)
	n := 0
	for k := range keys {
		got, err := os.ReadFile(filepath.Join(root, k[:2], k))
		if err != nil || string(got) != k {
			t.Fatalf("content mismatch for %s", k)
		}
		n++
	}
	if n != 64 {
		t.Fatalf("wrote %d files", n)
	}
	assertNoTemp(t, root)
}

func TestCleanOrphans(t *testing.T) {
	t.Parallel()
	s, root := newStorage(t)
	now := time.Now()
	old := now.Add(-2 * time.Hour)
	write := func(ext string, mod time.Time) string {
		k, _ := NewKey(ext)
		if err := s.Write(k, []byte("x")); err != nil {
			t.Fatal(err)
		}
		p := filepath.Join(root, k[:2], k)
		if err := os.Chtimes(p, mod, mod); err != nil {
			t.Fatal(err)
		}
		return k
	}
	known := write("png", old)
	oldOrphan := write("jpg", old)
	freshOrphan := write("mp3", now)
	// Eski ve yeni geçici dosyalar (yarım kalmış yükleme).
	oldTmp := filepath.Join(root, known[:2], ".tmp-old")
	freshTmp := filepath.Join(root, known[:2], ".tmp-fresh")
	for _, p := range []string{oldTmp, freshTmp} {
		if err := os.WriteFile(p, []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Chtimes(oldTmp, old, old); err != nil {
		t.Fatal(err)
	}
	// Bilinmeyen dosya ve kök dosyası silinmez (yalnızca kendi ürettiğimiz biçimler).
	stray := filepath.Join(root, "README")
	if err := os.WriteFile(stray, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	_ = os.Chtimes(stray, old, old)
	// Kök dışına işaret eden sembolik bağ izlenmez.
	outside := t.TempDir()
	victim := filepath.Join(outside, "0123456789abcdef0123456789abcdef.png")
	_ = os.WriteFile(victim, []byte("x"), 0o600)
	_ = os.Chtimes(victim, old, old)
	_ = os.Symlink(outside, filepath.Join(root, "01"))

	rep, err := s.CleanOrphans(func(k string) bool { return k == known }, now.Add(-time.Hour))
	if err != nil {
		t.Fatal(err)
	}
	if !s.Exists(known) || !s.Exists(freshOrphan) {
		t.Fatal("known or fresh file removed")
	}
	if s.Exists(oldOrphan) {
		t.Fatal("old orphan kept")
	}
	if _, err := os.Stat(oldTmp); err == nil {
		t.Fatal("old temp kept")
	}
	if _, err := os.Stat(freshTmp); err != nil {
		t.Fatal("fresh temp removed")
	}
	if _, err := os.Stat(stray); err != nil {
		t.Fatal("stray file removed")
	}
	if _, err := os.Stat(victim); err != nil {
		t.Fatal("followed symlink outside root")
	}
	if rep.RemovedFiles != 1 || rep.RemovedTemps != 1 {
		t.Fatalf("report = %+v", rep)
	}
}

func assertNoTemp(t *testing.T, root string) {
	t.Helper()
	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && len(d.Name()) > 4 && d.Name()[:5] == ".tmp-" {
			t.Errorf("temp file left: %s", p)
		}
		return nil
	})
}
