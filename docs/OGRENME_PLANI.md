# Öğrenme yolu: canlı demo, ilk giriş rehberi, yardım sayfası, videolar

> Durum (2026-12-25): bütün adımlar yayında (2026.12.16). Demo sonradan kendi quiz ve yarışmalara açıldı (PC S53).

## Neden

Sitede özellik çoğaldı. Yeni bir kulübe ya da okula hesap verince siteyi tek tek öğretmek zor. En zor kısımlar oyunu yönetmek ve oynatmak. Amaç: yeni kullanıcı siteyi kendi başına öğrenebilsin.

## Kararlar (kullanıcı, 2026-12-25)

- **Demo motoru:** gerçek oyun, iz bırakmaz (PC S52, §3.3). Bkz. S24, S53.
- **Demo içeriği:** önce yalnız hazır demo quiz; aynı gün kullanıcının kendi quiz ve yarışmaları da eklendi (PC S53).
- **Rehber:** var olan hesaplar dahil herkese bir kez açılır; atlanabilir, hesap menüsünden yeniden açılır. Görüldü bilgisi tarayıcıda, hesap başına tutulur. "Neler yeni" ile aynı anda açılmaz.
- **Yardım sayfası:** herkese açık (`/help`).
- **Plan onayıyla gelen seçimler:** ses yalnız yarışma ekranından çıkar; telefonda yarışma ekranı üstte, host altta durur; sahte telefonlar yalnız izlenir.

## Adımlar

1. **Paralel**
   - [x] A. Demo altyapısı (`backend/`): `POST`/`DELETE /demo`, listelerden gizleme, otomatik silme
   - [x] B. İlk giriş rehberi (`frontend/src/features/studio/`): 3 adım
   - [x] C. Yardım sayfası (`/help`)
2. **A'ya bağlı**
   - [x] D. Canlı demo ekranı: host, yarışma ekranı ve sahte telefonlar; rehbere "Şimdi canlı demoyu dene" adımı, hesap menüsüne "Yardım" bağlantısı
3. **D'ye bağlı**
   - [x] E. Kısa videolar: 17 konu, 10-20 saniye, TR ve EN seslendirme; ekran görüntülerinden üretilir (`video/yardim`), siteyle birlikte yayımlanır
