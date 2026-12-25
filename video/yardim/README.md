# Yardım videoları

`/help` sayfasındaki her konunun kısa, seslendirmeli videosu ve kapak resmi. Her konu ayrı dosyadır; bir konu değişince yalnız onun videosu yeniden üretilir.

| Klasör | İçerik |
|---|---|
| `konular/<konu>.json` | Sahneler: hangi görüntü (`shot`), Türkçe ve İngilizce cümle. `poster` sayfadaki kapak resmidir. |
| `kareler/<dil>/<ad>.webp` | Ekran görüntüleri |
| `ses/<dil>/<konu>.mp3` | Seslendirme: sahne cümlelerinin boşlukla birleşimi, tek kayıt |
| `manifest.json` | Üretilen videoların girdi özeti; elle düzenlenmez |

Çıktı: `frontend/public/yardim/<dil>/<konu>.mp4` ve `.webp`. Videodaki başlık `frontend/src/locales/<dil>/help.json` içindeki konu başlığıdır.

## Değiştirme

```bash
node video/yardim/build.mjs
```

`ffmpeg`, `cwebp` ve `npm --prefix frontend ci` gerekir. Neyi değiştirince ne gerekir:

- **Ekran değişti:** ilgili `kareler/` dosyasını yenileyin, betiği çalıştırın. Ses gerekmez.
- **Başlık değişti:** `help.json`'u düzenleyin, betiği çalıştırın. Ses gerekmez.
- **Cümle değişti:** `konular/` dosyasını düzenleyin. Betik seslendirilecek metni yazar; yeni mp3'ü yerine koyup yeniden çalıştırın. Bir konu yaklaşık 100 ElevenLabs kredisidir.
- **Yeni konu:** `konular/`, `ses/`, `help.json` ve `frontend/src/lib/helpTopics.ts`.

Ses: ElevenLabs, Şevval Kılınç (`8LQS4H6IYf1unP46qbKD`), model `eleven_v4`.

## Ekran görüntülerini yeniden çekme

Boş bir veritabanı gerekir; e2e veritabanını kullanmayın. Hazır temalar için önce `go run ./cmd/seed sound-packs` aynı `DATABASE_URL` ve `UPLOAD_DIR=$TMPDIR/sorla-e2e-uploads` ile çalıştırılır. Her dil için ayrı boş veritabanı kullanın, yoksa quiz listesinde iki dil karışır.

```bash
cd frontend && HELP_SHOTS=/tmp/kareler E2E_API_PORT=18101 E2E_WEB_PORT=15201 E2E_PUBLIC_ORIGIN=https://sorla.msheker.dev E2E_DATABASE_URL='postgres://…' npx playwright test help-shots -g '\(tr\)'
```

Çıkan PNG'ler `cwebp -q 88 <ad>.png -o video/yardim/kareler/<dil>/<ad>.webp` ile kaynağa alınır. Betik, görüntüde yerel adres kalırsa hata verir.
