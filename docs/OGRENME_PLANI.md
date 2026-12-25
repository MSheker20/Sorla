# Öğrenme yolu: canlı demo, ilk giriş rehberi, yardım sayfası, videolar

> Durum (2026-12-25): plan onaylandı, 1. dalga sürüyor.

## Neden

Sitede özellik çoğaldı. Yeni bir kulübe ya da okula hesap verince siteyi tek tek öğretmek zor. En zor kısımlar oyunu yönetmek ve oynatmak. Amaç: yeni kullanıcı siteyi kendi başına öğrenebilsin.

## Kararlar (kullanıcı, 2026-12-25)

- **Demo motoru:** gerçek oyun, iz bırakmaz (PC S52, §3.3). S24'ün tek istisnasıdır.
- **Demo içeriği:** hazır demo quiz. Kullanıcının kendi quiz'i demoda açılmaz.
- **Rehber:** var olan hesaplar dahil herkese bir kez açılır; atlanabilir, hesap menüsünden yeniden açılır. Görüldü bilgisi tarayıcıda, hesap başına tutulur. "Neler yeni" ile aynı anda açılmaz.
- **Yardım sayfası:** herkese açık (`/help`).
- **Plan onayıyla gelen seçimler:** ses yalnız yarışma ekranından çıkar; telefonda yarışma ekranı üstte, host altta durur; sahte telefonlar yalnız izlenir.

## Adımlar

1. **Paralel**
   - [x] A. Demo altyapısı (`backend/`): `POST`/`DELETE /demo`, listelerden gizleme, otomatik silme
   - [ ] B. İlk giriş rehberi (`frontend/src/features/studio/`): 3 adım
   - [ ] C. Yardım sayfası (`/help`)
2. **A'ya bağlı**
   - [ ] D. Canlı demo ekranı: host, yarışma ekranı ve sahte telefonlar; rehbere "Şimdi canlı demoyu dene" adımı, hesap menüsüne "Yardım" bağlantısı
3. **D'ye bağlı**
   - [ ] E. Kısa videolar: temel iş başına yaklaşık bir dakika, canlı demo üzerinden çekilir; yardım sayfasındaki başlıkların altına konur. Kapsam ve barındırma o zaman konuşulur

## D için bilinenler

- Host ve yarışma ekranı aynı kökenli `iframe` ile gömülür; bunun için `/host/*` ve `/display`'e `frame-ancestors 'self'` gerekir (bugün yalnız `/theme-scene`'de var, PC §9).
- `useDisplayConnection` açılışta `sessionStorage`'daki host ve yönetici oturumunu siler. Aynı sekmedeki çerçeveler bu depoyu paylaşır: gömülü kullanımda silme kapatılmazsa demo kullanıcının oturumunu düşürür.
- Sahte gruplar tarayıcıdan `/play/join` ve `/play/answers` ile oynar; token'ları `session.ts`'e yazılmaz (gerçek yarışmacı oturumunu ezer). 10 saniyede bir `/play/ping` gerekir, yoksa 30 saniyede "bağlantı yok" görünür.
- Host panelindeki stüdyo bağlantısı ve "Ekranı aç" çerçevede anlamsızdır, gizlenir.
- Sayfadan çıkınca `DELETE /demo` gönderilir; gönderilemezse sunucu 3 saatte siler.
