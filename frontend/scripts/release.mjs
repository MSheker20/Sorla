// Sıradaki sürümü hazırlar (.github/workflows/release-pr.yml): release-notes/*.json notlarını changelog.ts'in başına
// tek girdi olarak yazar, VERSION'ı yükseltir, not dosyalarını siler. Not yoksa hiçbir şey değişmez.
// Kullanım: node frontend/scripts/release.mjs [PR metninin yazılacağı dosya]
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = resolve(import.meta.dirname, '../..')
const START = 'export const RELEASES: readonly Release[] = [\n'

/** Kod adı aya aittir (CODING_RULES §9); yeni ay, listeden kullanılmamış ilk adı alır. */
const CODENAMES = ['Gönye', 'Pergel', 'Silgi', 'Ataç', 'Zımba', 'Defter', 'Kalemlik', 'Pastel', 'Pusula', 'Mürekkep', 'Tebeşir', 'Karton', 'Makas', 'Raptiye', 'Fırça', 'Palet', 'Dosya', 'Mühür', 'Kaşe', 'Sünger', 'Boya', 'Fihrist', 'Ajanda', 'Klasör']

export function parseNote(name, text) {
  const note = JSON.parse(text)
  const keys = Object.keys(note).sort().join()
  if (keys !== 'en,tr') throw new Error(`${name}: yalnız "tr" ve "en" olmalı`)
  for (const lang of ['tr', 'en']) {
    const items = note[lang]
    if (!Array.isArray(items) || items.length === 0 || items.some((s) => typeof s !== 'string' || s.trim() === '' || /[\r\n]/.test(s)))
      throw new Error(`${name}: "${lang}" boş olmayan, tek satırlık maddeler listesi olmalı`)
  }
  if (note.tr.length !== note.en.length) throw new Error(`${name}: TR ve EN madde sayısı farklı`)
  return note
}

export function readNotes(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f !== 'README.md')
    .sort()
    .map((f) => {
      if (!/^[a-z0-9-]+\.json$/.test(f)) throw new Error(`${f}: dosya adı kebab-case ve .json olmalı`)
      return { file: join(dir, f), ...parseNote(f, readFileSync(join(dir, f), 'utf8')) }
    })
}

/** changelog.ts'teki sürümler (en yeni başta) ve kod adları. */
export function readReleases(source) {
  return [...source.matchAll(/^ {4}version: '([\d.]+)',\n {4}codename: '([^']+)',/gm)].map(([, version, codename]) => ({ version, codename }))
}

/** Yeni sürümün numarası ve kod adı; `date` YYYY-AA-GG. */
export function nextRelease(releases, date) {
  const month = date.slice(0, 7).replace('-', '.')
  const [last] = releases
  if (last.version.startsWith(`${month}.`)) return { version: `${month}.${Number(last.version.slice(8)) + 1}`, codename: last.codename }
  if (last.version.slice(0, 7) > month) throw new Error(`Son sürüm (${last.version}) bugünden (${date}) yeni`)
  const used = new Set(releases.map((r) => r.codename))
  const codename = CODENAMES.find((c) => !used.has(c))
  if (codename === undefined) throw new Error('Kullanılmamış kod adı kalmadı: release.mjs içindeki CODENAMES listesine ekleyin')
  return { version: `${month}.1`, codename }
}

const quote = (s) => `'${s.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`

export function addRelease(source, { version, codename, date, tr, en }) {
  if (source.split(START).length !== 2) throw new Error('changelog.ts içinde RELEASES dizisinin başı bulunamadı')
  const list = (items) => items.map((s) => `        ${quote(s)},\n`).join('')
  const entry = `  {\n    version: '${version}',\n    codename: ${quote(codename)},\n    date: '${date}',\n    items: {\n      tr: [\n${list(tr)}      ],\n      en: [\n${list(en)}      ],\n    },\n  },\n`
  return source.replace(START, () => START + entry)
}

/** Son sürümden beri birleşenler; notu olmayan işler de görünsün. */
function mergedSince(root) {
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
  const last = git('log', '-1', '--first-parent', '--format=%H', '--', 'VERSION')
  if (last === '') return []
  return git('log', '--first-parent', '--format=%s%x1f%b%x1e', `${last}..HEAD`)
    .split('\x1e')
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => {
      const [subject, body = ''] = c.split('\x1f')
      const pr = /^Merge pull request #(\d+)/.exec(subject)
      return (pr ? `${body.trim().split('\n')[0]} (#${pr[1]})` : subject).replaceAll('@', '')
    })
}

export function prBody({ version, tr, en }, merged) {
  const list = (items) => items.map((s) => `- ${s}`).join('\n')
  return `Bu PR'ı birleştirmek **${version}** sürümünü yayınlar: testler geçince site güncellenir, \`v${version}\` etiketi atılır.

## Kullanıcının göreceği notlar

${list(tr)}

<details><summary>English</summary>

${list(en)}

</details>

## Bu sürümle yayına çıkan işler

${merged.length > 0 ? list(merged) : '- (yok)'}

---

Her birleştirmede yeniden yazılır; bu dalda yapılan düzeltme kaybolur. Metni değiştirmek için \`main\`'de \`frontend/release-notes/\` altındaki dosyayı düzeltin. Oynanan oyun varsa yayın durur (\`docs/DEPLOY.md\` §11).
`
}

function main() {
  const notes = readNotes(join(ROOT, 'frontend/release-notes'))
  const output = (version) => {
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\n`)
  }
  if (notes.length === 0) {
    console.log('Bekleyen sürüm notu yok')
    output('')
    return
  }
  const path = join(ROOT, 'frontend/src/lib/changelog.ts')
  const source = readFileSync(path, 'utf8')
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date())
  const release = { ...nextRelease(readReleases(source), date), date, tr: notes.flatMap((n) => n.tr), en: notes.flatMap((n) => n.en) }
  const merged = mergedSince(ROOT)
  writeFileSync(path, addRelease(source, release))
  writeFileSync(join(ROOT, 'VERSION'), `${release.version}\n`)
  for (const n of notes) rmSync(n.file)
  if (process.argv[2]) writeFileSync(process.argv[2], prBody(release, merged))
  console.log(`${release.version} hazır: ${release.tr.length} not`)
  output(release.version)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
