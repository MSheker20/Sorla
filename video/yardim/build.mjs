// Yardım videoları: ekran görüntüsü + başlık + altyazı + ses → frontend/public/yardim/<dil>/<konu>.{mp4,webp}
// Yalnız girdisi değişen konu yeniden üretilir. Kullanım: node video/yardim/build.mjs [konu …]
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const FRONTEND = join(HERE, '../../frontend')
const { chromium } = createRequire(join(FRONTEND, 'package.json'))('@playwright/test')
const FONT = join(FRONTEND, 'node_modules/@fontsource-variable/archivo/files')
const FADE = 0.35
const TAIL = 0.8
const PAUSE_WEIGHT = 3

const read = (path) => readFileSync(path)
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const sha = (...parts) => parts.reduce((h, p) => h.update(p), createHash('sha256')).digest('hex').slice(0, 16)
const ff = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-y', ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
const uri = (path, mime) => `data:${mime};base64,${read(path).toString('base64')}`
const esc = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
/** "[excited]" gibi ses yönergeleri altyazıda görünmez. */
const caption = (s) => s.replace(/\[[^\]]+\]\s*/g, '').replace(/"([^"]+)"/g, '“$1”')

/** Sahne sonları: metin uzunluğuna göre tahmin edilir, yakındaki sessizliğe oturtulur; uzun sessizlik (cümle arası) kısaya (virgül) yeğlenir. */
export function cuts(texts, duration, silences) {
  const total = texts.reduce((n, t) => n + t.length, 0)
  let sum = 0
  return texts.slice(0, -1).map((text) => {
    sum += text.length
    const guess = (sum / total) * duration
    const cost = (s) => Math.abs(s.at - guess) - PAUSE_WEIGHT * s.length
    return silences.reduce((best, s) => (cost(s) < cost(best) ? s : best), silences[0] ?? { at: guess, length: 0 }).at
  })
}

export function audioInfo(mp3) {
  const duration = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp3]))
  // silencedetect sonucu stderr'e yazar; kabuk yalnız onu yakalamak için.
  const log = execFileSync('sh', ['-c', 'ffmpeg -hide_banner -i "$0" -af silencedetect=noise=-35dB:d=0.12 -f null - 2>&1', mp3], { encoding: 'utf8' })
  const at = (key) => [...log.matchAll(new RegExp(`silence_${key}: ([\\d.]+)`, 'g'))].map((m) => Number(m[1]))
  const ends = at('end')
  return { duration, silences: at('start').map((s, i) => ({ at: (s + (ends[i] ?? duration)) / 2, length: (ends[i] ?? duration) - s })).filter((s) => s.at > 0.5 && s.at < duration - 0.5) }
}

const frameHtml = (title, text, image, phone) => `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: Archivo; font-weight: 100 900; src: url(${uri(join(FONT, 'archivo-latin-wght-normal.woff2'), 'font/woff2')}); }
@font-face { font-family: Archivo; font-weight: 100 900; unicode-range: U+0100-02AF, U+1E00-1EFF; src: url(${uri(join(FONT, 'archivo-latin-ext-wght-normal.woff2'), 'font/woff2')}); }
* { box-sizing: border-box; margin: 0 }
body { width: 1280px; height: 720px; display: grid; grid-template-rows: 64px 1fr 104px; justify-items: center; align-items: center; background: #f5efe0; color: #1c1813; font-family: Archivo; }
h1 { justify-self: stretch; padding: 14px 40px 0; font-size: 30px; font-weight: 800; }
h1::before { content: ''; display: inline-block; width: 14px; height: 24px; margin-inline-end: 14px; vertical-align: -2px; background: #c73700; }
img { height: ${phone ? 540 : 528}px; border: 2px solid #1c1813; border-radius: ${phone ? 22 : 10}px; box-shadow: 6px 6px 0 #1c1813; }
p { max-width: 1120px; text-align: center; text-wrap: balance; font-size: 26px; line-height: 1.3; font-weight: 600; }
</style><h1>${esc(title)}</h1><img src="${image}"><p>${esc(text)}</p>`

async function main() {
  const only = process.argv.slice(2)
  const self = read(fileURLToPath(import.meta.url))
  const manifestPath = join(HERE, 'manifest.json')
  const manifest = existsSync(manifestPath) ? json(manifestPath) : {}
  const tmp = mkdtempSync(join(tmpdir(), 'sorla-yardim-'))
  const jobs = []
  let stale = 0
  for (const file of readdirSync(join(HERE, 'konular')).sort()) {
    const id = file.replace('.json', '')
    if (only.length > 0 && !only.includes(id)) continue
    const topic = json(join(HERE, 'konular', file))
    for (const lang of ['tr', 'en']) {
      const key = `${lang}/${id}`
      const mp3 = join(HERE, 'ses', lang, `${id}.mp3`)
      const image = (name) => join(HERE, 'kareler', lang, `${name}.webp`)
      const script = topic.scenes.map((s) => s[lang]).join(' ')
      const title = json(join(FRONTEND, `src/locales/${lang}/help.json`)).sections[id].title
      const old = manifest[key]
      const text = sha(script)
      const audio = existsSync(mp3) ? sha(read(mp3)) : ''
      if (audio === '' || (old !== undefined && old.text !== text && old.audio === audio)) {
        stale += 1
        console.log(`SES GEREKLİ ${key} → ses/${key}.mp3\n  ${script}`)
        continue
      }
      const input = sha(self, title, JSON.stringify(topic), audio, read(image(topic.poster)), ...topic.scenes.map((s) => read(image(s.shot))))
      const out = join(FRONTEND, 'public/yardim', lang, id)
      if (old?.input === input && existsSync(`${out}.mp4`) && existsSync(`${out}.webp`)) continue
      jobs.push({ key, id, lang, topic, mp3, image, title, out, entry: { text, audio, input } })
    }
  }

  const browser = jobs.length > 0 ? await chromium.launch() : null
  const page = await browser?.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 })
  for (const { key, id, lang, topic, mp3, image, title, out, entry } of jobs) {
    mkdirSync(join(FRONTEND, 'public/yardim', lang), { recursive: true })
    const { duration, silences } = audioInfo(mp3)
    const ends = [...cuts(topic.scenes.map((s) => s[lang]), duration, silences), duration + TAIL]
    const inputs = []
    let filter = ''
    let last = '[0:v]'
    for (const [i, scene] of topic.scenes.entries()) {
      const src = uri(image(scene.shot), 'image/webp')
      const phone = await page.evaluate((s) => new Promise((done) => { const img = new Image(); img.onload = () => { done(img.height > img.width) }; img.src = s }), src)
      await page.setContent(frameHtml(title, caption(scene[lang]), src, phone))
      await page.evaluate(() => document.fonts.ready)
      const png = join(tmp, `${lang}-${id}-${String(i)}.png`)
      await page.screenshot({ path: png })
      const start = i === 0 ? 0 : ends[i - 1]
      inputs.push('-loop', '1', '-framerate', '25', '-t', String(ends[i] - start + FADE), '-i', png)
      if (i > 0) {
        filter += `${last}[${String(i)}:v]xfade=duration=${String(FADE)}:offset=${start.toFixed(3)}[v${String(i)}];`
        last = `[v${String(i)}]`
      }
    }
    filter += `${last}format=yuv420p[v];[${String(topic.scenes.length)}:a]apad[a]`
    ff(...inputs, '-i', mp3, '-filter_complex', filter, '-map', '[v]', '-map', '[a]', '-t', String(duration + TAIL),
      '-c:v', 'libx264', '-preset', 'medium', '-tune', 'stillimage', '-crf', '24', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', `${out}.mp4`)
    execFileSync('cwebp', ['-quiet', '-q', '80', '-resize', '1280', '0', image(topic.poster), '-o', `${out}.webp`])
    manifest[key] = entry
    writeFileSync(manifestPath, `${JSON.stringify(manifest, Object.keys(manifest).sort().concat('text', 'audio', 'input'), 2)}\n`)
    console.log(`${key}  ${duration.toFixed(1)} sn  geçişler ${ends.slice(0, -1).map((c) => c.toFixed(1)).join(' ')}`)
  }
  await browser?.close()
  rmSync(tmp, { recursive: true })
  console.log(`${String(jobs.length)} video üretildi, ${String(stale)} video ses bekliyor`)
  if (stale > 0) process.exitCode = 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
