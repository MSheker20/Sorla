# Sıradaki sürümün notları

Kullanıcının fark edeceği her PR buraya kendi dosyasını ekler: `<kısa-konu>.json`. Sürüm numarası ve tarih yazılmaz.

```json
{
  "tr": ["Yardım sayfası yenilendi."],
  "en": ["The help page has a new look."]
}
```

TR ve EN madde sayısı eşittir. Notları sürüm PR'ı toplar ve dosyaları siler (`docs/DEPLOY.md` §11). Denetim: `npm --prefix frontend run test:release`.
