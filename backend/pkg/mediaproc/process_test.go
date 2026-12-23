package mediaproc

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"sync"
	"testing"
)

// ---- örnek dosya üreticileri (testler arasında paylaşılır)

func testImage(w, h int) *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.RGBA{uint8(x), uint8(y), 128, 255})
		}
	}
	return img
}

func makeJPEG(t testing.TB, w, h int) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := jpeg.Encode(&b, testImage(w, h), &jpeg.Options{Quality: 90}); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func makePNG(t testing.TB, w, h int) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, testImage(w, h)); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

// pngChunk tek bir PNG parçası (uzunluk, tür, veri, CRC) üretir.
func pngChunk(typ string, data []byte) []byte {
	var b bytes.Buffer
	_ = binary.Write(&b, binary.BigEndian, uint32(len(data)))
	b.WriteString(typ)
	b.Write(data)
	_ = binary.Write(&b, binary.BigEndian, crc32.ChecksumIEEE(append([]byte(typ), data...)))
	return b.Bytes()
}

// pngHeaderOnly yalnızca imza + IHDR içeren PNG üretir: piksel verisi yoktur. Boyut kontrolü
// çözmeden önce yapılmıyorsa bu dosya ErrCorrupt verir; doğru davranış ErrDimensions'dır.
func pngHeaderOnly(w, h uint32) []byte {
	ihdr := make([]byte, 13)
	binary.BigEndian.PutUint32(ihdr[0:], w)
	binary.BigEndian.PutUint32(ihdr[4:], h)
	ihdr[8], ihdr[9] = 8, 6 // 8 bit RGBA
	out := []byte("\x89PNG\r\n\x1a\n")
	out = append(out, pngChunk("IHDR", ihdr)...)
	return append(out, pngChunk("IDAT", []byte{0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01})...)
}

// withPNGText IHDR'den sonra bir tEXt parçası ekler (metadata).
func withPNGText(t testing.TB, src []byte, text string) []byte {
	t.Helper()
	const ihdrEnd = 8 + 25
	out := append([]byte{}, src[:ihdrEnd]...)
	out = append(out, pngChunk("tEXt", []byte("Comment\x00"+text))...)
	return append(out, src[ihdrEnd:]...)
}

// withJPEGExif SOI'den hemen sonra bir APP1/Exif segmenti ekler.
func withJPEGExif(src []byte, payload string) []byte {
	seg := append([]byte("Exif\x00\x00"), []byte(payload)...)
	hdr := []byte{0xFF, 0xE1, byte((len(seg) + 2) >> 8), byte(len(seg) + 2)}
	out := append([]byte{}, src[:2]...)
	out = append(out, hdr...)
	out = append(out, seg...)
	return append(out, src[2:]...)
}

func mp3Bytes(n int) []byte {
	b := make([]byte, n)
	copy(b, []byte{0xFF, 0xFB, 0x90, 0x64})
	return b
}

func newProc() *Processor { return NewProcessor(2) }

// ---- testler

func TestProcessImages(t *testing.T) {
	t.Parallel()
	webp, err := os.ReadFile("testdata/sample.webp")
	if err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name     string
		data     []byte
		wantMime string
		wantExt  string
		w, h     int
	}{
		{"jpeg", makeJPEG(t, 64, 48), "image/jpeg", "jpg", 64, 48},
		{"png", makePNG(t, 32, 20), "image/png", "png", 32, 20},
		{"webp becomes png", webp, "image/png", "png", 150, 100},
		{"min side", makePNG(t, 16, 16), "image/png", "png", 16, 16},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			res, err := newProc().Process(context.Background(), tc.data)
			if err != nil {
				t.Fatalf("Process: %v", err)
			}
			if res.Format.Mime != tc.wantMime || res.Format.Ext != tc.wantExt || res.Format.Kind != KindImage {
				t.Fatalf("format = %+v", res.Format)
			}
			if res.Width != tc.w || res.Height != tc.h {
				t.Fatalf("dims = %dx%d, want %dx%d", res.Width, res.Height, tc.w, tc.h)
			}
			if len(res.SHA256) != 64 || len(res.Data) == 0 {
				t.Fatalf("bad result %q %d", res.SHA256, len(res.Data))
			}
			// Çıktı yeniden çözülebilir ve imzası beyan edilen türle aynıdır.
			f, err := Detect(res.Data)
			if err != nil || f.Mime != tc.wantMime {
				t.Fatalf("output detect = %+v %v", f, err)
			}
		})
	}
}

func TestProcessStripsMetadata(t *testing.T) {
	t.Parallel()
	const secret = "GPS-SECRET-METADATA-48.8584N"
	t.Run("jpeg exif", func(t *testing.T) {
		t.Parallel()
		in := withJPEGExif(makeJPEG(t, 40, 40), secret)
		if !bytes.Contains(in, []byte(secret)) {
			t.Fatal("fixture missing metadata")
		}
		res, err := newProc().Process(context.Background(), in)
		if err != nil {
			t.Fatal(err)
		}
		if bytes.Contains(res.Data, []byte(secret)) || bytes.Contains(res.Data, []byte("Exif")) {
			t.Fatal("EXIF survived re-encoding")
		}
	})
	t.Run("png text", func(t *testing.T) {
		t.Parallel()
		in := withPNGText(t, makePNG(t, 40, 40), secret)
		if _, err := png.Decode(bytes.NewReader(in)); err != nil {
			t.Fatalf("fixture invalid: %v", err)
		}
		res, err := newProc().Process(context.Background(), in)
		if err != nil {
			t.Fatal(err)
		}
		if bytes.Contains(res.Data, []byte(secret)) || bytes.Contains(res.Data, []byte("tEXt")) {
			t.Fatal("tEXt survived re-encoding")
		}
	})
}

func TestProcessRejects(t *testing.T) {
	t.Parallel()
	bigJPEG := append(makeJPEG(t, 20, 20), make([]byte, MaxImageBytes)...)
	jpegHead := []byte{0xFF, 0xD8, 0xFF, 0xE0}
	cases := []struct {
		name string
		data []byte
		want error
	}{
		{"empty", nil, ErrEmpty},
		{"svg", []byte(`<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>`), ErrUnsupported},
		{"html named png", []byte("<html><body><script>alert(1)</script></body></html>"), ErrUnsupported},
		{"gif", []byte("GIF89a\x01\x00\x01\x00\x00\x00\x00;"), ErrUnsupported},
		{"null bytes", make([]byte, 1024), ErrUnsupported},
		{"polyglot jpeg head + html", append(append([]byte{}, jpegHead...), []byte("<html><script>alert(1)</script>")...), ErrCorrupt},
		{"polyglot gif + html", []byte("GIF89a<html><script>alert(1)</script>"), ErrUnsupported},
		{"truncated png", makePNG(t, 64, 64)[:60], ErrCorrupt},
		{"image too large bytes", bigJPEG, ErrTooLarge},
		{"bomb header 100k", pngHeaderOnly(100000, 100000), ErrDimensions},
		{"bomb 4096x4096 over 16MP", pngHeaderOnly(4096, 4096), ErrDimensions},
		{"long side 4097", pngHeaderOnly(4097, 100), ErrDimensions},
		{"short side 15", makePNG(t, 15, 100), ErrDimensions},
		{"zero dims", pngHeaderOnly(0, 0), ErrCorrupt},
		{"audio too large", mp3Bytes(MaxAudioBytes + 1), ErrTooLarge},
		{"font too large", append([]byte("wOF2"), make([]byte, MaxFontBytes)...), ErrTooLarge},
		{"mp3 html polyglot", append(mp3Bytes(64), []byte("<HTML><script>alert(1)</script>")...), ErrUnsupported},
		{"woff2 svg polyglot", append([]byte("wOF2\x00\x01\x00\x00"), []byte("<svg onload=alert(1)>")...), ErrUnsupported},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			res, err := newProc().Process(context.Background(), tc.data)
			if !errors.Is(err, tc.want) {
				t.Fatalf("Process = %v, %v; want %v", res, err, tc.want)
			}
		})
	}
}

func TestProcessPolyglotTrailerIsDropped(t *testing.T) {
	t.Parallel()
	// Geçerli JPEG + sonunda HTML: çözülebilir, ama yeniden kodlama kuyruğu atar.
	in := append(makeJPEG(t, 32, 32), []byte("<html><script>alert(1)</script></html>")...)
	res, err := newProc().Process(context.Background(), in)
	if err != nil {
		t.Fatalf("Process: %v", err)
	}
	if bytes.Contains(bytes.ToLower(res.Data), []byte("<script")) {
		t.Fatal("HTML trailer survived")
	}
}

func TestProcessAudioAndFontKeptAsIs(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		data []byte
		mime string
		kind Kind
	}{
		{mp3Bytes(4096), "audio/mpeg", KindAudio},
		{append([]byte("OggS\x00\x02"), make([]byte, 100)...), "audio/ogg", KindAudio},
		{append([]byte("RIFF\x10\x00\x00\x00WAVEfmt "), make([]byte, 100)...), "audio/wav", KindAudio},
		{append([]byte("\x00\x00\x00\x20ftypM4A "), make([]byte, 100)...), "audio/mp4", KindAudio},
		{append([]byte("wOF2\x00\x01\x00\x00"), make([]byte, 100)...), "font/woff2", KindFont},
		{mp3Bytes(MaxAudioBytes), "audio/mpeg", KindAudio},
	} {
		res, err := newProc().Process(context.Background(), tc.data)
		if err != nil {
			t.Fatalf("%s: %v", tc.mime, err)
		}
		if res.Format.Mime != tc.mime || res.Format.Kind != tc.kind || !bytes.Equal(res.Data, tc.data) {
			t.Fatalf("%s: got %+v", tc.mime, res.Format)
		}
		if res.Width != 0 || res.Height != 0 {
			t.Fatalf("%s: non-image has dims", tc.mime)
		}
	}
}

func TestProcessConcurrent(t *testing.T) {
	t.Parallel()
	p := NewProcessor(2)
	in := makePNG(t, 200, 200)
	var wg sync.WaitGroup
	errs := make(chan error, 16)
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := p.Process(context.Background(), in)
			errs <- err
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
}

func TestProcessCanceledContext(t *testing.T) {
	t.Parallel()
	p := NewProcessor(1)
	p.sem <- struct{}{} // tek yuva dolu: çözme beklemek zorunda
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := p.Process(ctx, makePNG(t, 20, 20)); !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v, want context.Canceled", err)
	}
}

func TestProcessorCapacity(t *testing.T) {
	t.Parallel()
	if got := NewProcessor(1).Capacity(); got != 1 {
		t.Fatalf("Capacity = %d, want 1", got)
	}
	if got := NewProcessor(0).Capacity(); got != 1 {
		t.Fatalf("Capacity(0) = %d, want 1 (alt sınır)", got)
	}
}

// TestDecodeMemoryBudget: piksel sınırındaki görsel, renk derinliği ya da kademeli kodlama yüzünden
// bellek tavanını aşacaksa çözülmeden reddedilir; sıradan 16 MP görsel geçer.
func TestDecodeMemoryBudget(t *testing.T) {
	sof := func(marker, luma byte) []byte {
		return []byte{0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xff, marker, 0, 17, 8, 0, 1, 0, 1, 3, 1, luma, 0, 2, 0x11, 0, 3, 0x11, 0}
	}
	pngInterlace := func(v byte) []byte { return append(make([]byte, 28), v) }
	cases := []struct {
		name  string
		f     Format
		model color.Model
		data  []byte
		mp    int
		ok    bool
	}{
		{"png 8 bit", fmtPNG, color.NRGBAModel, pngInterlace(0), 16, true},
		{"png 16 bit", fmtPNG, color.NRGBA64Model, pngInterlace(0), 16, true},
		{"png 16 bit geçişli", fmtPNG, color.NRGBA64Model, pngInterlace(1), 16, false},
		{"jpeg", fmtJPEG, color.YCbCrModel, sof(0xc0, 0x11), 16, true},
		{"kademeli 4:2:0 telefon", fmtJPEG, color.YCbCrModel, sof(0xc2, 0x22), 12, true},
		{"kademeli 4:4:4", fmtJPEG, color.YCbCrModel, sof(0xc2, 0x11), 16, false},
		{"kademeli 4:4:4 küçük", fmtJPEG, color.YCbCrModel, sof(0xc2, 0x11), 8, true},
		{"başlıksız", fmtJPEG, color.YCbCrModel, []byte{0xff, 0xd8}, 16, false},
	}
	for _, tc := range cases {
		got := decodeMemory(tc.f, image.Config{ColorModel: tc.model, Width: 1000 * tc.mp, Height: 1000}, tc.data)
		if (got <= maxDecodeMemory) != tc.ok {
			t.Errorf("%s: %d bayt, kabul=%v bekleniyordu", tc.name, got, tc.ok)
		}
	}
}
