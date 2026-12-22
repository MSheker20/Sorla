# Sorla tanıtım videosu

Remotion ile kodla üretilen tanıtım videosu. Bütün sahneler, ~75 sn, iki biçim × iki dil: yatay 1920×1080 (`Sorla-TR`, `Sorla-EN`) ve dikey 1080×1920 Reels (`Sorla-TR-Dikey`, `Sorla-EN-Dikey`). Sahneler biçimi `useVertical()` ile okur; `Split` dikeyde başlığı üste alır.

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
node scripts/capture-themes.mjs ../frontend # tema kayıtları (05-themes); temaların olduğu dalda, vite 5174'te açıkken
npm run voice          # yalnız metni değişen sahneleri seslendirir
npm run render         # out/sorla-{tr,en}.mp4 ve out/sorla-{tr,en}-dikey.mp4
```

Ses: ElevenLabs "Derya – Youthful Female Narrator", `eleven_multilingual_v2`, iki dilde aynı ses. Sesler ElevenLabs MCP'siyle de üretilebilir: mp3'ü `public/voice/<dil>/<sahne>.mp3` olarak koyup `npm run voice -- sync` çalıştırın (süreleri manifest'e yazar).

Betikle üretim için `video/.env` dosyasına `ELEVENLABS_API_KEY=...` yazılır (git'e girmez). Ses kimlikleri ve ayarları `voice.config.json`'dadır; aday sesler: `node scripts/voice.mjs voices tr`.

Remotion lisansı: 3 kişiye kadar ekipler için ücretsiz.
