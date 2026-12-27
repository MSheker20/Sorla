// Bağlantı paylaşılınca çıkan kartın görselini (public/og.png) üretir; metni index.html'deki og: etiketleriyle aynıdır.
// Marka ya da şık renkleri değişince: `node scripts/og-image.mjs`.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from '@playwright/test'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const font = (path) => `url(data:font/woff2;base64,${readFileSync(join(ROOT, 'node_modules', path)).toString('base64')})`
const face = (family, weight, path, range) => `@font-face{font-family:${family};font-weight:${weight};src:${font(path)};${range}}`
const EXT = 'unicode-range:U+0100-02BA'

const COLORS = ['oklch(.5 .15 240)', 'oklch(.5 .15 48)', 'oklch(.5 .15 167)', 'oklch(.5 .15 335)']
const ANSWERS = ['Venüs', 'Mars', 'Jüpiter', 'Merkür']
const options = ANSWERS.map((text, i) => `<li><b style="background:${COLORS[i]}">${'ABCD'[i]}</b>${text}</li>`).join('')
const buttons = COLORS.map((color, i) => `<b style="background:${color}">${'ABCD'[i]}</b>`).join('')

const html = `<!doctype html><meta charset="utf-8"><style>
${face('Fredoka', 700, '@fontsource/fredoka/files/fredoka-latin-700-normal.woff2', '')}
${face('Archivo', '100 900', '@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2', '')}
${face('Archivo', '100 900', '@fontsource-variable/archivo/files/archivo-latin-ext-wght-normal.woff2', EXT)}
*{box-sizing:border-box;margin:0;padding:0}
body{width:1200px;height:630px;background:#fff;color:#0f1113;font-family:Archivo;display:flex;align-items:center;gap:56px;padding:0 64px}
.copy{width:430px}
.logo{display:inline-flex;align-items:baseline;border-radius:99px;background:#c73700;color:#f6f1e8;font:700 96px/1 Fredoka;padding:.14em .43em .24em;box-shadow:0 .1em 0 #7c2300}
.logo svg{width:.53em;height:.53em;margin:0 .03em}
h1{font-size:46px;line-height:1.1;font-weight:800;margin-top:48px}
.copy p{font-size:27px;line-height:1.35;font-weight:500;color:#5b6067;margin-top:18px}
.stage{position:relative;width:586px;height:440px}
.screen{position:absolute;left:0;top:0;width:470px;height:350px;border-radius:18px;background:#f6f1e8;border:2px solid #0f1113;padding:30px;display:flex;flex-direction:column;justify-content:space-between}
.screen h2{font-size:34px;line-height:1.15;font-weight:800}
ul{list-style:none;display:grid;grid-template-columns:1fr 1fr;gap:14px}
li{display:flex;align-items:center;gap:14px;border:2px solid #0f1113;border-radius:10px;padding:12px;font-size:25px;font-weight:700}
li b{width:46px;height:46px;border-radius:8px;display:grid;place-items:center;color:#fff;font-weight:800}
.phone{position:absolute;right:0;bottom:0;width:172px;height:268px;border-radius:26px;background:#0f1113;padding:12px;display:grid;grid-template-columns:1fr 1fr;gap:8px;box-shadow:0 0 0 8px #fff}
.phone b{border-radius:12px;display:grid;place-items:center;color:#fff;font-size:42px;font-weight:800}
</style>
<div class="copy">
<div class="logo">s<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="currentColor"/><path d="M19 33 L28 42 L46 22" fill="none" stroke="#c73700" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>rla</div>
<h1>Canlı bilgi yarışması</h1><p>Sorular büyük ekranda görünür, gruplar telefonlarından cevaplar.</p></div>
<div class="stage"><div class="screen"><h2>Güneş’e en yakın gezegen hangisidir?</h2><ul>${options}</ul></div><div class="phone">${buttons}</div></div>`

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
await page.setContent(html)
await page.evaluate(() => document.fonts.ready)
await page.screenshot({ path: join(ROOT, 'public', 'og.png') })
await browser.close()
