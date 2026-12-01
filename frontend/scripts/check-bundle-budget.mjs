// Paket bütçesi (ROADMAP Faz 4): giriş JS'inin (+ index.html'deki modulepreload JS'leri) gzip toplamı sınırı aşmamalı.
// Kullanım: `npm run build && npm run check:budget` (bütçe KB: --limit-kb=150 veya BUDGET_KB).
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const arg = process.argv.find((a) => a.startsWith('--limit-kb='))
const limitKb = Number(arg ? arg.split('=')[1] : (process.env.BUDGET_KB ?? '150'))
if (!Number.isFinite(limitKb) || limitKb <= 0) {
  console.error('Geçersiz bütçe değeri')
  process.exit(2)
}

let html
try {
  html = readFileSync(join(dist, 'index.html'), 'utf8')
} catch {
  console.error('dist/index.html yok; önce `npm run build` çalıştırın.')
  process.exit(2)
}

// Giriş betiği: <script type="module" ... src="...">; ayrıca modulepreload ile ilk yüklemede inen JS parçaları.
const urls = new Set()
for (const m of html.matchAll(/<script\b[^>]*\btype="module"[^>]*\bsrc="([^"]+)"/g)) urls.add(m[1])
for (const m of html.matchAll(/<link\b[^>]*\brel="modulepreload"[^>]*\bhref="([^"]+)"/g)) urls.add(m[1])
if (urls.size === 0) {
  console.error('index.html içinde giriş JS bulunamadı.')
  process.exit(2)
}

let total = 0
for (const url of urls) {
  const file = join(dist, url.replace(/^\//, ''))
  if (!file.startsWith(dist + '/')) {
    console.error(`Beklenmeyen yol: ${url}`)
    process.exit(2)
  }
  const gz = gzipSync(readFileSync(file), { level: 9 }).length
  total += gz
  console.log(`  ${url}  ${(gz / 1024).toFixed(1)} KB gzip`)
}

const totalKb = total / 1024
const verdict = totalKb > limitKb ? 'AŞILDI' : 'tamam'
console.log(`Giriş JS toplamı: ${totalKb.toFixed(1)} KB gzip (bütçe ${String(limitKb)} KB) -> ${verdict}`)
if (totalKb > limitKb) process.exit(1)
