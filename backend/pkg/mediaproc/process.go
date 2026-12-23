package mediaproc

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"runtime/debug"

	"golang.org/x/image/webp"
)

// jpegQuality yeniden kodlama kalitesidir (PC §9.6).
const jpegQuality = 85

// maxEncodedBytes yeniden kodlanmış görselin üst sınırıdır: WebP → PNG dönüşümü dosyayı büyütebilir;
// 16 MP gürültülü görsel bellek ve diski şişirmesin.
const maxEncodedBytes = 4 * MaxImageBytes

// markupMarkers ses ve yazı tipi dosyalarında (olduğu gibi saklanır) aranan biçimlendirme/betik
// imzalarıdır: imzası geçerli ama içine HTML/SVG/PHP gömülmüş çok dilli (polyglot) dosyalar reddedilir.
// nginx `nosniff` + CSP `sandbox` ile sunduğu için asıl savunma oradadır; bu ek katmandır.
var markupMarkers = [][]byte{[]byte("<script"), []byte("<html"), []byte("<svg"), []byte("<?php"), []byte("<!doctype"),
	[]byte("<iframe"), []byte("<body"), []byte("javascript:")}

// Result işlenmiş dosyadır. Data diske yazılacak son içeriktir (görsellerde yeniden kodlanmış).
type Result struct {
	Format Format
	Data   []byte
	Width  int
	Height int
	SHA256 string
}

// Processor eşzamanlı görsel çözme sayısını sınırlar (bellek koruması; PC §9.6: varsayılan 1, MEDIA_DECODE_CONCURRENCY).
type Processor struct {
	sem chan struct{}
}

// NewProcessor en çok maxDecodes görseli aynı anda çözen işlemci üretir.
func NewProcessor(maxDecodes int) *Processor {
	if maxDecodes < 1 {
		maxDecodes = 1
	}
	return &Processor{sem: make(chan struct{}, maxDecodes)}
}

// Capacity eşzamanlı çözme yuvası sayısını döner.
func (p *Processor) Capacity() int { return cap(p.sem) }

// Process dosyayı tespit eder, türüne göre boyutunu denetler ve görselleri yeniden kodlar.
func (p *Processor) Process(ctx context.Context, data []byte) (*Result, error) {
	if len(data) == 0 {
		return nil, ErrEmpty
	}
	f, err := Detect(data)
	if err != nil {
		return nil, err
	}
	if len(data) > f.maxSize {
		return nil, ErrTooLarge
	}
	if f.Kind != KindImage {
		if containsMarkup(data) {
			return nil, ErrUnsupported
		}
		return &Result{Format: f, Data: data, SHA256: sum(data)}, nil
	}
	return p.processImage(ctx, f, data)
}

func (p *Processor) processImage(ctx context.Context, f Format, data []byte) (*Result, error) {
	decodeConfig, decode := codec(f)
	cfg, err := decodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrCorrupt, err)
	}
	if err := checkDimensions(cfg.Width, cfg.Height); err != nil {
		return nil, err
	}
	need := decodeMemory(f, cfg, data)
	if need > maxDecodeMemory {
		return nil, ErrDimensions
	}
	select {
	case p.sem <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	defer func() { <-p.sem }()
	if need > maxDecodeMemory/4 {
		// Önceki görselin artığı dururken yenisi ayrılırsa ikisinin toplamı konteyner sınırını aşar.
		debug.FreeOSMemory()
	}

	img, err := safeDecode(decode, data)
	if err != nil {
		return nil, err
	}
	b := img.Bounds()
	if b.Dx() != cfg.Width || b.Dy() != cfg.Height {
		return nil, ErrCorrupt
	}
	out := f
	var buf bytes.Buffer
	switch f.Mime {
	case fmtJPEG.Mime:
		err = jpeg.Encode(&buf, img, &jpeg.Options{Quality: jpegQuality})
	default:
		// PNG → PNG; WebP → PNG (standart kütüphanede ve x/image'da WebP kodlayıcı yok).
		out = fmtPNG
		err = png.Encode(&buf, img)
	}
	if err != nil {
		return nil, fmt.Errorf("%w: encode: %v", ErrCorrupt, err)
	}
	if buf.Len() > maxEncodedBytes {
		return nil, ErrTooLarge
	}
	enc := buf.Bytes()
	return &Result{Format: out, Data: enc, Width: cfg.Width, Height: cfg.Height, SHA256: sum(enc)}, nil
}

// codec yalnızca tespit edilen biçimin çözücüsünü döner; image.Decode'un kayıtlı tüm biçimleri
// (GIF vb.) denemesi önlenir.
func codec(f Format) (func(io.Reader) (image.Config, error), func(io.Reader) (image.Image, error)) {
	switch f.Mime {
	case fmtJPEG.Mime:
		return jpeg.DecodeConfig, jpeg.Decode
	case fmtPNG.Mime:
		return png.DecodeConfig, png.Decode
	default:
		return webp.DecodeConfig, webp.Decode
	}
}

func checkDimensions(w, h int) error {
	if w <= 0 || h <= 0 {
		return ErrCorrupt
	}
	long, short := max(w, h), min(w, h)
	if long > MaxImageSide || short < MinImageSide || int64(w)*int64(h) > MaxImagePixels {
		return ErrDimensions
	}
	return nil
}

// maxDecodeMemory tek görselin çözülürken tutabileceği bellektir (API belleği 256 MiB). Aynı pikselde 16 bit
// PNG ve kademeli JPEG, sıradan görselin iki ila yedi katını ister; piksel sınırı bunu görmez.
const maxDecodeMemory = 128_000_000

// decodeMemory standart kütüphane çözücüsünün ayıracağı belleği başlıktan hesaplar.
func decodeMemory(f Format, cfg image.Config, data []byte) int64 {
	perPixel := 4.0
	switch f.Mime {
	case fmtPNG.Mime:
		if cfg.ColorModel == color.NRGBA64Model || cfg.ColorModel == color.RGBA64Model {
			perPixel = 8
		}
		if len(data) > 28 && data[28] != 0 { // Adam7: geçişler ayrı görsellere açılır
			perPixel *= 2
		}
	case fmtJPEG.Mime:
		if cfg.ColorModel == color.CMYKModel || cfg.ColorModel == color.RGBAModel {
			perPixel = 8 // renk dönüşümü ikinci bir görsel ayırır
		} else {
			perPixel = 3
		}
		progressive, samples := jpegFrame(data)
		if progressive {
			perPixel += 4 * samples // katsayılar örnek başına int32 olarak bellekte bekler
		}
	}
	return int64(perPixel * float64(cfg.Width) * float64(cfg.Height))
}

// jpegFrame SOF başlığından kademeli olup olmadığını ve piksel başına örnek sayısını (4:2:0 = 1,5) okur.
// İşaretçi taraması image/jpeg ile aynıdır; başlık bulunamazsa en kötü durum döner.
func jpegFrame(data []byte) (progressive bool, samples float64) {
	const worst = 4
	for i := 2; i+4 <= len(data); {
		marker := data[i+1]
		switch {
		case data[i] != 0xff || marker == 0xff:
			i++
			continue
		case marker == 0 || marker >= 0xd0 && marker <= 0xd7:
			i += 2
			continue
		}
		seg := data[i+4:]
		if marker >= 0xc0 && marker <= 0xc2 {
			if len(seg) < 6 || len(seg) < 6+3*int(seg[5]) {
				return true, worst
			}
			var sum, maxH, maxV int
			for c := range int(seg[5]) {
				h, v := int(seg[7+3*c]>>4), int(seg[7+3*c]&15)
				sum, maxH, maxV = sum+h*v, max(maxH, h), max(maxV, v)
			}
			if sum == 0 {
				return true, worst
			}
			return marker == 0xc2, float64(sum) / float64(maxH*maxV)
		}
		i += 2 + int(data[i+2])<<8 + int(data[i+3])
	}
	return true, worst
}

// safeDecode çözücü panik yaparsa (bozuk girdi) ErrCorrupt döner; istek yolunu düşürmez.
func safeDecode(decode func(io.Reader) (image.Image, error), data []byte) (img image.Image, err error) {
	defer func() {
		if r := recover(); r != nil {
			img, err = nil, ErrCorrupt
		}
	}()
	img, err = decode(bytes.NewReader(data))
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrCorrupt, err)
	}
	return img, nil
}

func containsMarkup(data []byte) bool {
	lower := bytes.ToLower(data)
	for _, m := range markupMarkers {
		if bytes.Contains(lower, m) {
			return true
		}
	}
	return false
}

func sum(data []byte) string {
	h := sha256.Sum256(data)
	return hex.EncodeToString(h[:])
}
