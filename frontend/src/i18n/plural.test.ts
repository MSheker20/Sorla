import { describe, expect, it } from 'vitest'

import { createI18n, loadStudioNamespace, resources } from '@/i18n'
import { displayResources } from '@/i18n/display'
import { feedbackResources } from '@/i18n/feedback'
import { hostResources } from '@/i18n/host'
import { studioResources } from '@/i18n/studio'

const all = {
  tr: { ...resources.tr, studio: studioResources.tr, host: hostResources.tr, display: displayResources.tr, feedback: feedbackResources.tr },
  en: { ...resources.en, studio: studioResources.en, host: hostResources.en, display: displayResources.en, feedback: feedbackResources.en },
} as const

function flatten(value: unknown, prefix = ''): Array<[string, string]> {
  if (typeof value === 'string') return [[prefix, value]]
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, child]) => flatten(child, prefix === '' ? key : `${prefix}.${key}`))
}

const languages = ['tr', 'en'] as const
const namespaces = ['common', 'errors', 'display', 'host', 'play', 'studio', 'feedback'] as const

describe.each(languages)('çoğul kuralları (%s)', (lng) => {
  const entries = namespaces.flatMap((ns) => flatten(all[lng][ns], ns))

  it('metinlerde "team(s)" gibi çoğul eki geçmez ( "Time (s)" birim kısaltması serbest)', () => {
    const offenders = entries.filter(([, text]) => /\w\(s\)/.test(text)).map(([key]) => key)
    expect(offenders).toEqual([])
  })

  it('her _one anahtarının _other eşi vardır ve tersi', () => {
    const keys = new Set(entries.map(([key]) => key))
    const missing: string[] = []
    for (const key of keys) {
      if (key.endsWith('_one') && !keys.has(`${key.slice(0, -4)}_other`)) missing.push(key)
      if (key.endsWith('_other') && !keys.has(`${key.slice(0, -6)}_one`)) missing.push(key)
    }
    expect(missing).toEqual([])
  })
})

describe('çoğul biçimleri', () => {
  async function setup(lng: 'tr' | 'en') {
    const i18n = createI18n()
    await loadStudioNamespace(i18n)
    await i18n.changeLanguage(lng)
    return i18n
  }

  it('EN: count 1 tekil, count 2 çoğul verir', async () => {
    const i18n = await setup('en')
    const tr = i18n.t.bind(i18n) as (key: string, options: { count: number }) => string
    const cases: Array<[string, string, string]> = [
      ['host:announce.remaining', '1 second left', '2 seconds left'],
      ['play:announce.remaining', '1 second left', '2 seconds left'],
      ['display:timer.remaining', '1 second left', '2 seconds left'],
      ['display:announce.started', 'Time started, 1 second', 'Time started, 2 seconds'],
      ['display:board.advance_rule', 'Top 1 team advances', 'Top 2 teams advance'],
      ['display:stage.total', '1 stage in total', '2 stages in total'],
      ['host:teams.devices', '1 device', '2 devices'],
      ['host:stages.questions', '1 question', '2 questions'],
      ['host:question.points', '1 point', '2 points'],
      ['host:reasons.tie_incomplete', 'Pick exactly 1 team from the tie.', 'Pick exactly 2 teams from the tie.'],
      ['studio:import.commit', 'Import (1 question)', 'Import (2 questions)'],
      ['studio:theme.usage', 'Used in 1 place', 'Used in 2 places'],
      ['studio:readiness.problems_title', '1 problem blocks the game from opening', '2 problems block the game from opening'],
    ]
    for (const [key, one, other] of cases) {
      expect(tr(key, { count: 1 }), key).toBe(one)
      expect(tr(key, { count: 2 }), key).toBe(other)
    }
  })

  it('TR: play puan duyurularında "+"/"−" işareti değil "artı"/"eksi" sözcüğü vardır', async () => {
    const i18n = await setup('tr')
    const tr = i18n.t.bind(i18n) as (key: string, options: { count: number }) => string
    for (const count of [1, 5]) {
      expect(tr('play:announce.result_correct', { count })).toBe(`Doğru, artı ${String(count)} puan`)
      expect(tr('play:announce.result_wrong_penalty', { count })).toBe(`Cevabın yanlış, eksi ${String(count)} puan`)
    }
    const flat = flatten(all.tr.play, 'play')
      .filter(([key]) => key.startsWith('play.announce.'))
      .filter(([, text]) => /[+\u2212]/.test(text))
    expect(flat).toEqual([])
  })

  it('TR: count 1 ve 5 için rakamdan sonra isim çoğul almaz', async () => {
    const i18n = await setup('tr')
    const tr = i18n.t.bind(i18n) as (key: string, options: { count: number }) => string
    expect(tr('host:announce.remaining', { count: 1 })).toBe('1 saniye kaldı')
    expect(tr('host:announce.remaining', { count: 5 })).toBe('5 saniye kaldı')
    expect(tr('display:timer.remaining', { count: 1 })).toBe('Kalan süre 1 saniye')
    expect(tr('display:timer.remaining', { count: 5 })).toBe('Kalan süre 5 saniye')
    expect(tr('host:teams.devices', { count: 1 })).toBe('1 cihaz')
    expect(tr('host:teams.devices', { count: 5 })).toBe('5 cihaz')
  })
})
