// Koşu: npm --prefix frontend run test:release
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { addRelease, nextRelease, parseNote, prBody, readNotes, readReleases, ROOT } from './release.mjs'

const source = readFileSync(join(ROOT, 'frontend/src/lib/changelog.ts'), 'utf8')

test('VERSION ile changelog.ts aynı sürümü gösterir', () => {
  assert.equal(
    readFileSync(join(ROOT, 'VERSION'), 'utf8').trim(),
    readReleases(source)[0].version,
    'changelog.ts elle değiştirilmez: notu frontend/release-notes/<konu>.json dosyasına yazın (CODING_RULES §9)',
  )
})

test('bekleyen notlar geçerli', () => {
  readNotes(join(ROOT, 'frontend/release-notes'))
})

test('sürümlerin hepsi okunur', () => {
  assert.equal(readReleases(source).length, source.match(/^ {4}version: /gm).length)
})

test('hatalı not reddedilir', () => {
  assert.throws(() => parseNote('a.json', '{"tr":["x"],"en":[]}'))
  assert.throws(() => parseNote('a.json', '{"tr":["x","y"],"en":["x"]}'))
  assert.throws(() => parseNote('a.json', '{"tr":["x"]}'))
  assert.throws(() => parseNote('a.json', '{"tr":["x\\ny"],"en":["x"]}'))
})

test('aynı ay sırayı ve kod adını sürdürür, yeni ay baştan başlar ve kullanılmamış ad alır', () => {
  const releases = [{ version: '2026.12.17', codename: 'Cetvel' }, { version: '2026.11.1', codename: 'Gönye' }]
  assert.deepEqual(nextRelease(releases, '2026-12-28'), { version: '2026.12.18', codename: 'Cetvel' })
  assert.deepEqual(nextRelease(releases, '2027-01-02'), { version: '2027.01.1', codename: 'Pergel' })
  assert.throws(() => nextRelease(releases, '2026-11-30'))
})

test('yeni girdi başa yazılır; tırnak, ters bölü ve $ bozulmaz', () => {
  const text = "it's \\ $& “ok”"
  const out = addRelease(source, { version: '2099.01.1', codename: 'Deneme', date: '2099-01-01', tr: [text], en: [text] })
  assert.deepEqual(readReleases(out)[0], { version: '2099.01.1', codename: 'Deneme' })
  assert.equal(readReleases(out).length, readReleases(source).length + 1)
  assert.ok(out.includes("'it\\'s \\\\ $& “ok”'"))
})

test('PR metni notları ve notsuz işleri gösterir', () => {
  const body = prBody({ version: '2099.01.1', tr: ['Not'], en: ['Note'] }, ['feat: iş (#5)'])
  for (const s of ['2099.01.1', '- Not', '- Note', '- feat: iş (#5)']) assert.ok(body.includes(s))
})
