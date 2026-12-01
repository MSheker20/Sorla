// Package mediaproc yüklenen medya dosyalarını doğrular, görselleri yeniden kodlar ve diske güvenli
// biçimde yazar (PC §9.6). Tür yalnızca bayt imzasından belirlenir; dosya adı, uzantı ve istemcinin
// Content-Type başlığı hiçbir karara girmez. Paket internal/ paketlerine bağımlı değildir.
package mediaproc

import (
	"bytes"
	"errors"
)

// Kind medya türüdür (media_assets.kind).
type Kind string

// Medya türleri.
const (
	KindImage Kind = "image"
	KindAudio Kind = "audio"
	KindFont  Kind = "font"
)

// Boyut sınırları (PC §9.6; ortam değişkeni değildir).
const (
	MaxImageBytes = 5 << 20
	MaxAudioBytes = 10 << 20
	MaxFontBytes  = 2 << 20
	// MaxUploadBytes herhangi bir türün en büyük dosya sınırıdır (controller bu kadarını okur).
	MaxUploadBytes = MaxAudioBytes

	// Görsel piksel sınırları: uzun kenar ≤ 4096, toplam ≤ 16 MP, kısa kenar ≥ 16. Çözmeden önce
	// başlıktan denetlenir (decompression bomb).
	MaxImageSide   = 4096
	MaxImagePixels = 16_000_000
	MinImageSide   = 16
)

// Hatalar; çağıran errors.Is ile ayırt eder.
var (
	ErrEmpty       = errors.New("mediaproc: empty file")
	ErrUnsupported = errors.New("mediaproc: unsupported media type")
	ErrTooLarge    = errors.New("mediaproc: file too large")
	ErrDimensions  = errors.New("mediaproc: image dimensions out of range")
	ErrCorrupt     = errors.New("mediaproc: corrupt file")
)

// Format imzadan tespit edilen biçimdir. Ext sunucunun belirlediği uzantıdır (kullanıcı adından değil).
type Format struct {
	Kind    Kind
	Mime    string
	Ext     string
	maxSize int
}

var (
	fmtJPEG  = Format{Kind: KindImage, Mime: "image/jpeg", Ext: "jpg", maxSize: MaxImageBytes}
	fmtPNG   = Format{Kind: KindImage, Mime: "image/png", Ext: "png", maxSize: MaxImageBytes}
	fmtWebP  = Format{Kind: KindImage, Mime: "image/webp", Ext: "webp", maxSize: MaxImageBytes}
	fmtMP3   = Format{Kind: KindAudio, Mime: "audio/mpeg", Ext: "mp3", maxSize: MaxAudioBytes}
	fmtOGG   = Format{Kind: KindAudio, Mime: "audio/ogg", Ext: "ogg", maxSize: MaxAudioBytes}
	fmtWAV   = Format{Kind: KindAudio, Mime: "audio/wav", Ext: "wav", maxSize: MaxAudioBytes}
	fmtM4A   = Format{Kind: KindAudio, Mime: "audio/mp4", Ext: "m4a", maxSize: MaxAudioBytes}
	fmtWOFF2 = Format{Kind: KindFont, Mime: "font/woff2", Ext: "woff2", maxSize: MaxFontBytes}

	formats = []Format{fmtJPEG, fmtPNG, fmtWebP, fmtMP3, fmtOGG, fmtWAV, fmtM4A, fmtWOFF2}
)

// storedExts diske yazılabilen uzantılardır. WebP PNG'ye dönüştürüldüğü için listede yoktur; nginx
// deseni (frontend/nginx.conf.template) bu listeyle aynı tutulur.
var storedExts = map[string]bool{"jpg": true, "png": true, "mp3": true, "ogg": true, "wav": true, "m4a": true, "woff2": true}

// ValidExt uzantının diske yazılabilen izinli listede olup olmadığını döner.
func ValidExt(ext string) bool { return storedExts[ext] }

// m4aBrands kabul edilen ISO-BMFF ana markalarıdır (PC §9.6).
var m4aBrands = [][]byte{[]byte("M4A "), []byte("mp42"), []byte("isom")}

// Detect baştaki baytlardan biçimi tespit eder. Tanınmayan her şey (SVG, GIF, HEIC, HTML, ZIP…)
// ErrUnsupported'dır.
func Detect(head []byte) (Format, error) {
	switch {
	case len(head) >= 3 && head[0] == 0xFF && head[1] == 0xD8 && head[2] == 0xFF:
		return fmtJPEG, nil
	case bytes.HasPrefix(head, []byte("\x89PNG\r\n\x1a\n")):
		return fmtPNG, nil
	case len(head) >= 12 && bytes.Equal(head[0:4], []byte("RIFF")) && bytes.Equal(head[8:12], []byte("WEBP")):
		return fmtWebP, nil
	case len(head) >= 12 && bytes.Equal(head[0:4], []byte("RIFF")) && bytes.Equal(head[8:12], []byte("WAVE")):
		return fmtWAV, nil
	case bytes.HasPrefix(head, []byte("OggS")):
		return fmtOGG, nil
	case bytes.HasPrefix(head, []byte("ID3")):
		return fmtMP3, nil
	case isMP3Frame(head):
		return fmtMP3, nil
	case len(head) >= 12 && bytes.Equal(head[4:8], []byte("ftyp")) && isM4ABrand(head[8:12]):
		return fmtM4A, nil
	case bytes.HasPrefix(head, []byte("wOF2")):
		return fmtWOFF2, nil
	}
	return Format{}, ErrUnsupported
}

// isMP3Frame MPEG ses çerçevesi başlığını sıkı denetler: eşleme (11 bit), ayrılmış olmayan sürüm,
// Layer III, geçerli bit hızı ve örnekleme indeksi. Gevşek "FF Ex" eşlemesi UTF-16 BOM'lu metin
// gibi dosyaları da kabul ederdi.
func isMP3Frame(h []byte) bool {
	if len(h) < 4 || h[0] != 0xFF || h[1]&0xE0 != 0xE0 {
		return false
	}
	version := (h[1] >> 3) & 0x03
	layer := (h[1] >> 1) & 0x03
	bitrate := h[2] >> 4
	sampling := (h[2] >> 2) & 0x03
	return version != 0x01 && layer == 0x01 && bitrate != 0x0F && bitrate != 0x00 && sampling != 0x03
}

func isM4ABrand(b []byte) bool {
	for _, m := range m4aBrands {
		if bytes.Equal(b, m) {
			return true
		}
	}
	return false
}
