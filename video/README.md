# Sorla tanıtım videosu

Remotion ile kodla üretilen tanıtım videosu. İki kesim × iki dil: ana (~55 sn: `Sorla-TR`, `Sorla-EN`) ve ayrıntı (bütün sahneler, ~80 sn: `Sorla-TR-Ayrinti`, `Sorla-EN-Ayrinti`). Ana kesimin sahneleri `src/scenes/index.ts` içindeki `MAIN` listesindedir.

## Yapı

- `src/scenes/<NN-ad>/` — her özellik bir sahne: `Scene.tsx` (görsel), `tr.json` / `en.json` (ekran metinleri + `voice` seslendirme metni + `seconds` yedek süre).
- `src/scenes/index.ts` — sahne sırası. **Yeni özellik:** klasörü kopyala, metinleri yaz, buraya bir satır ekle, `npm run voice`.
- `src/ui.tsx`, `src/theme.ts` — ortak parçalar ve Sorla tokenları (`frontend/src/index.css` ile aynı; grup şekilleri doğrudan frontend'den alınır).
- Başlıkta `*kelime*` vurgu rengiyle yazılır.
- Sahne süresi seslendirmenin uzunluğundan hesaplanır (`public/voice/manifest.json`).

## Komutlar

```bash
npm install
npm run dev            # Remotion Studio
npm run voice -- --dry # ElevenLabs'e gitmeden karakter (kredi) sayısı
npm run voice          # yalnız metni değişen sahneleri seslendirir
npm run render         # out/sorla-tr.mp4 ve out/sorla-en.mp4
```

Ses: ElevenLabs "Derya – Youthful Female Narrator", `eleven_multilingual_v2`, iki dilde aynı ses. Sesler ElevenLabs MCP'siyle de üretilebilir: mp3'ü `public/voice/<dil>/<sahne>.mp3` olarak koyup `npm run voice -- sync` çalıştırın (süreleri manifest'e yazar).

Betikle üretim için `video/.env` dosyasına `ELEVENLABS_API_KEY=...` yazılır (git'e girmez). Ses kimlikleri ve ayarları `voice.config.json`'dadır; aday sesler: `node scripts/voice.mjs voices tr`.

Remotion lisansı: 3 kişiye kadar ekipler için ücretsiz.
