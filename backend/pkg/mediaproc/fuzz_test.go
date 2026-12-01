package mediaproc

import (
	"bytes"
	"context"
	"errors"
	"os"
	"strings"
	"testing"
	"unicode/utf8"
)

// FuzzDetect: Detect hiçbir girdide panik yapmaz ve yalnızca izinli biçim ya da ErrUnsupported döner.
func FuzzDetect(f *testing.F) {
	for _, s := range [][]byte{
		{0xFF, 0xD8, 0xFF}, []byte("\x89PNG\r\n\x1a\n"), []byte("RIFF\x00\x00\x00\x00WEBP"), []byte("RIFF\x00\x00\x00\x00WAVE"),
		[]byte("OggS"), []byte("ID3"), {0xFF, 0xFB, 0x90, 0x64}, []byte("\x00\x00\x00\x20ftypM4A "), []byte("wOF2"),
		[]byte("<svg"), []byte("GIF89a"), nil,
	} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, data []byte) {
		fm, err := Detect(data)
		if err != nil {
			if !errors.Is(err, ErrUnsupported) {
				t.Fatalf("unexpected error type %v", err)
			}
			return
		}
		if !ValidExt(fm.Ext) && fm.Mime != "image/webp" {
			t.Fatalf("detected disallowed format %+v", fm)
		}
	})
}

// FuzzProcess: rastgele girdi panik üretmez; başarılı sonuç her zaman izinli, yeniden tespit edilebilir
// bir biçimdir ve görsellerde sınırlar içindedir.
func FuzzProcess(f *testing.F) {
	f.Add(makePNG(f, 16, 16))
	f.Add(makeJPEG(f, 16, 16))
	if w, err := os.ReadFile("testdata/sample.webp"); err == nil {
		f.Add(w)
	}
	f.Add(pngHeaderOnly(5000, 5000))
	f.Add(mp3Bytes(64))
	f.Add([]byte("wOF2\x00\x01"))
	p := NewProcessor(2)
	f.Fuzz(func(t *testing.T, data []byte) {
		res, err := p.Process(context.Background(), data)
		if err != nil {
			for _, want := range []error{ErrEmpty, ErrUnsupported, ErrTooLarge, ErrDimensions, ErrCorrupt} {
				if errors.Is(err, want) {
					return
				}
			}
			t.Fatalf("unexpected error %v", err)
		}
		if !ValidExt(res.Format.Ext) {
			t.Fatalf("bad ext %q", res.Format.Ext)
		}
		if res.Format.Kind == KindImage {
			if res.Width < MinImageSide || res.Height < MinImageSide || res.Width > MaxImageSide || res.Height > MaxImageSide {
				t.Fatalf("dims out of range %dx%d", res.Width, res.Height)
			}
			if f2, err := Detect(res.Data); err != nil || f2.Mime != res.Format.Mime {
				t.Fatalf("re-encoded output not detected as %s", res.Format.Mime)
			}
		} else if !bytes.Equal(res.Data, data) {
			t.Fatal("non-image data modified")
		}
	})
}

// FuzzSanitizeName: çıktı geçerli UTF-8, yol ayırıcı/kontrol karakteri içermez ve sınır içindedir.
func FuzzSanitizeName(f *testing.F) {
	for _, s := range []string{"a.png", "../../x", "a\x00b", "\u202Ex", `C:\x\y.jpg`} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, in string) {
		out := SanitizeName(in)
		if !utf8.ValidString(out) || out == "" || utf8.RuneCountInString(out) > MaxNameRunes {
			t.Fatalf("bad output %q", out)
		}
		if strings.ContainsAny(out, "/\\\x00") || out == ".." || out == "." {
			t.Fatalf("unsafe output %q", out)
		}
	})
}
