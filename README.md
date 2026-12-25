<p align="center">
  <img src="docs/screenshots/01-landing.png" alt="Sorla ana sayfası" width="720">
</p>

<h1 align="center">Sorla</h1>

<p align="center">
  <b>Sınıfta, salonda, sahnede: canlı bilgi yarışması.</b><br>
  Gruplar telefonlarından cevaplar, sorular salon ekranında görünür, sunucu akışı tek masadan yönetir.
</p>

<p align="center">
  <b>2026.12.13 “Cetvel” · Beta</b><br>
  <a href="https://sorla.msheker.dev">sorla.msheker.dev</a> ·
  <a href="docs/PROJECT_CONTEXT.md">Şartname</a> ·
  <a href="docs/DESIGN.md">Tasarım</a> ·
  <a href="docs/DEPLOY.md">Dağıtım</a> ·
  <a href="ROADMAP.md">Yol haritası</a>
</p>

---

Sorla, okulların, kulüplerin ve toplulukların canlı sunduğu çok gruplu bir bilgi yarışması platformudur (çoktan seçmeli, doğru/yanlış ve değer tahmini). Dört ekran birlikte çalışır:

| Ekran | Kim kullanır | Ne yapar |
|---|---|---|
| **Stüdyo** | Yarışmayı hazırlayan | Quiz, soru, hazır grup, tema ve medya yönetimi; oyun açma |
| **Display** | Salondaki projeksiyon | Soru, süre, cevap dağılımı ve puan durumu; sesler yalnız burada çalar |
| **Host** | Sunucu (PC ve/veya telefon) | Akışı tek düğmeyle (Boşluk) yönetir; sözlü cevapları klavyeden hızlıca girer, puan düzeltir |
| **Play** | Her grubun telefonu | Yalnız renkli harf düğmeleri (A/B/C/D…); soru metni telefona hiç gitmez |

## Ekran görüntüleri

### Stüdyo

<table>
  <tr>
    <td><img src="docs/screenshots/02-studio-quizzes.png" alt="Stüdyo: quiz listesi"></td>
    <td><img src="docs/screenshots/03-studio-editor.png" alt="Stüdyo: soru düzenleyici"></td>
  </tr>
  <tr>
    <td align="center">Quiz listesi</td>
    <td align="center">Soru düzenleyici: şıklar, doğru cevap, süre, puan, medya ve canlı önizleme</td>
  </tr>
  <tr>
    <td colspan="2"><img src="docs/screenshots/04-studio-teams.png" alt="Stüdyo: hazır gruplar"></td>
  </tr>
  <tr>
    <td colspan="2" align="center">Hazır gruplar: her grubun rengi, şekli ve katılım kodu</td>
  </tr>
</table>

### Display (salon ekranı)

<table>
  <tr>
    <td><img src="docs/screenshots/05-display-lobby.png" alt="Display: lobi"></td>
    <td><img src="docs/screenshots/08-display-question.png" alt="Display: soru"></td>
  </tr>
  <tr>
    <td align="center">Lobi: katılım adresi, QR ve bağlanan gruplar</td>
    <td align="center">Soru ve sunucu saatine bağlı geri sayım</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/10-display-reveal.png" alt="Display: cevap açıldı"></td>
    <td><img src="docs/screenshots/11-display-scoreboard.png" alt="Display: puan durumu"></td>
  </tr>
  <tr>
    <td align="center">Cevap açıldı: dağılım ve kazanılan puanlar</td>
    <td align="center">Puan durumu</td>
  </tr>
</table>

### Host ve Play

<table>
  <tr>
    <td colspan="3"><img src="docs/screenshots/09-host-panel.png" alt="Host paneli (masaüstü)"></td>
  </tr>
  <tr>
    <td colspan="3" align="center">Host paneli: soru ve canlı cevap sayıları, gruplar, altta sabit kumanda çubuğu</td>
  </tr>
  <tr>
    <td width="33%"><img src="docs/screenshots/12-host-phone.png" alt="Host (telefon)"></td>
    <td width="33%"><img src="docs/screenshots/06-play-options.png" alt="Play: şıklar"></td>
    <td width="33%"><img src="docs/screenshots/07-play-locked.png" alt="Play: cevap kilitlendi"></td>
  </tr>
  <tr>
    <td align="center">Telefondan kumanda</td>
    <td align="center">Grubun cevap ekranı</td>
    <td align="center">Cevap kilitlendi</td>
  </tr>
</table>

## Öne çıkanlar

- **Quiz ≠ oyun.** Quiz içeriktir ve her zaman düzenlenir; her "Oyna" yeni bir oyun açar ve soruları anlık kopya olarak dondurur. Sonuçlar oyuna aittir.
- **İki katılım modu.** *Açık giriş* (oyun PIN'i/QR + grup adı) ya da *hazır gruplar* (grup kartı kodu/QR). Hazır gruplarda çok etaplı eleme kurulabilir: her etaptan ilk X grup ilerler, puan taşınabilir. Açık girişte 100, hazır gruplarda 40 gruba kadar.
- **Cevap sızıntısı yok.** Doğru cevap, sunucu "cevabı aç" diyene kadar play ve display istemcilerine hiçbir yanıtta, SSE olayında ya da logda gitmez. Play hiçbir durumda soru metni ve medyası almaz. Bu, arayüzde gizleyerek değil sunucuda yapılır ve entegrasyon testleriyle korunur.
- **Süre sunucunun.** Geri sayım ve cevap penceresi sunucu zaman damgalarıyla belirlenir; geç gelen cevap reddedilir (küçük bir tolerans dışında).
- **Çift kumanda.** Sunucu PC'den ve telefondan aynı anda yönetebilir; çakışmalar sürüm numarasıyla çözülür. Telefon, host ekranındaki tek kullanımlık QR ile eşleşir.
- **Hızlı cevap girişi.** Sözlü yarışmada sunucu cevapları A–F tuşlarıyla art arda yazar; ekran sıradaki gruba kendiliğinden geçer.
- **Excel ve yedek.** Sorular ve hazır gruplar Excel şablonuyla eklenir, sonuçlar tek Excel dosyasında iner; quiz medyasıyla birlikte .zip olarak yedeklenir.
- **Zengin içerik.** Sorulara görsel, video ve ses; şıklara ses eklenebilir. Soru aralarına ara slaytlar konur, stüdyoda canlı önizleme vardır.
- **Temalar.** Yedi hazır tema: Sorla, Minimal, Kara tahta, Cyberpunk, Retro arcade, TV stüdyosu ve Uzay; her birinin kendi görünümü, hareketleri ve sesleri var, logo eklenebilir. Tema quiz'e ya da tek tek sorulara seçilir.
- **Değişmez puan kaydı.** Puan düzeltme ve geri alma yeni olay ekler; satır silinmez.
- **Çok hesap.** Her okul, kulüp ya da kişi kendi hesabında çalışır; içerik hesaba özeldir. Hesapları yalnız platform sahibi açar ([docs/ACCOUNTS.md](docs/ACCOUNTS.md)).
- **Türkçe ve İngilizce.** Arayüz tarayıcı dilinde açılır; soru içeriği iki dilde girilebilir.
- **Özgün görsel kimlik.** Stüdyo, host, giriş ve katılım ekranları aynı sade görünümü paylaşır; oyun sahneleri seçilen temayla çizilir. Ayrıntı [docs/DESIGN.md](docs/DESIGN.md); sürüm notları uygulamadaki "Yenilikler" sayfasında.

## Mimari

```
            ┌──────────── nginx (web) ─────────────┐
 Stüdyo ──► │  React SPA   /api → api   /uploads   │
 Host   ──► └──────────────────┬───────────────────┘
 Display ◄─ SSE ───────────────┤
 Play   ──►                    ▼
                    Go API (Gin, durum makinesi,
                    bellek içi SSE hub, tek replica)
                               │
                       PostgreSQL 19
```

| Katman | Teknoloji |
|---|---|
| Backend | Go 1.27, Gin, GORM + pgx, golang-jwt, `log/slog` |
| Veritabanı | PostgreSQL 19; üretimde sürümlü SQL migration'ları |
| Frontend | Vite, React 19, TypeScript, Tailwind v4, TanStack Query, React Router, i18next, motion |
| Gerçek zamanlı | Server-Sent Events (hafif olaylar; istemci durumu yeniden çeker) |
| Test | `go test -race`, Vitest, Playwright (e2e, erişilebilirlik, sızıntı) |
| Dağıtım | Docker Compose (db + api + web/nginx), edge Caddy, GHCR + SSH |

## Hızlı başlangıç

Gereksinimler: Go 1.27, Node 26, Docker.

```bash
docker compose up -d
```

```bash
cp backend/.env.example backend/.env
```

`backend/.env` içinde `JWT_SECRET` ve `SEED_ADMIN_PASSWORD`'ü yerel değerlerle doldurun (dosya git'te değildir), sonra ilk hesabı ve demo quiz'i kurun:

```bash
cd backend && go run ./cmd/seed
```

```bash
cd backend && go run ./cmd/api
```

```bash
npm --prefix frontend install && npm --prefix frontend run dev
```

Uygulama <http://localhost:5173> adresinde açılır; stüdyo `/studio`.

### Hesaplar

Açık kayıt yoktur. Yeni hesabı platform sahibi sunucuda açar; şifre yalnız ortam değişkeniyle verilir ve hiçbir çıktıya yazılmaz:

```bash
cd backend && SEED_ACCOUNT_PASSWORD='...' go run ./cmd/seed account create --email ogretmen@okul.k12.tr --name "Atatürk Lisesi"
```

```bash
cd backend && go run ./cmd/seed account list
```

Diğer alt komutlar: `reset-password`, `disable`, `enable`, `set-owner`. Üretimdeki kullanımı [docs/DEPLOY.md](docs/DEPLOY.md) anlatır.

## Testler

```bash
cd backend && go test ./... -race
```

```bash
npm --prefix frontend test
```

```bash
npm --prefix frontend run test:e2e
```

E2E koşusu kendi veritabanını (`test-db`) ve portlarını (18080/15173) kullanır; geliştirme sunucularına dokunmaz. Bu README'deki ekran görüntüleri de bir e2e senaryosundan üretilir:

```bash
README_SHOTS=1 npm --prefix frontend run test:e2e -- readme-shots
```

## Proje yapısı

```
backend/
  cmd/api, cmd/seed          API sunucusu; hesap ve demo veri komutu
  internal/
    controllers/             HTTP uçları, rol ve sahiplik denetimi, SSE
    services/                durum makinesi, puanlama, stüdyo, medya
    repository/  models/     veri erişimi, şema ve migration'lar
    realtime/                SSE hub
frontend/
  src/features/              studio, host, display, play ekranları
  src/locales/{tr,en}/       çeviriler
  e2e/                       Playwright senaryoları
docs/                        şartname, tasarım, dağıtım, kararlar
ops/                         dağıtım, yedek ve geri yükleme betikleri
```

## Dokümanlar

| Belge | İçerik |
|---|---|
| [PROJECT_CONTEXT.md](docs/PROJECT_CONTEXT.md) | Teknik şartname: veri modeli, durum makinesi, sızıntı kuralları, SSE, API, güvenlik |
| [DESIGN.md](docs/DESIGN.md) | Görsel kimlik, tokenlar ve ekran ekran tasarım |
| [CODING_RULES.md](docs/CODING_RULES.md) | Go, React/TS, SQL, test ve git kuralları |
| [DEPLOY.md](docs/DEPLOY.md) | Üretim kurulumu, migration, yedek, hesap yönetimi |
| [ACCOUNTS.md](docs/ACCOUNTS.md) | Çok hesaplı yapı kararları |
| [ROADMAP.md](ROADMAP.md) · [DEVLOG.md](docs/DEVLOG.md) | Faz durumu ve geliştirme günlüğü |

## Lisans

Sorla [GNU Affero General Public License v3.0](LICENSE) ile lisanslanmıştır. Değiştirilmiş bir sürümü ağ üzerinden sunan herkes, değişikliklerinin kaynak kodunu da kullanıcılarına açmak zorundadır.
