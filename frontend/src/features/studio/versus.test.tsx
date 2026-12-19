import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clearSession, setSession } from '@/api/session'
import type { QuestionInput } from '@/api/types'

import { bracketInfo, newEntry, questionPayload, questionValues, validateQuestion, withType } from './contentLogic'
import { ME, QUIZ_ID, makeQuestion, makeQuiz, mockApi, renderStudio } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), apiUpload: vi.fn(), apiDownload: vi.fn(), saveBlob: vi.fn() }
})

describe('"O mu bu mu" form mantığı', () => {
  it.each([
    [2, 1, 1, 20],
    [5, 4, 3, 80],
    [8, 7, 3, 140],
    [16, 15, 4, 300],
  ])('%i giriş: %i eşleşme, %i tur', (n, matches, rounds, seconds) => {
    expect(bracketInfo(n)).toEqual({ matches, rounds, seconds })
  })

  it('tip değişince 8 boş satır ve 10 sn gelir; geri dönünce süre de döner', () => {
    const v = withType(questionValues(undefined), 'versus')
    expect(v.entries).toHaveLength(8)
    expect(v.timeLimit).toBe('10')
    expect(withType(v, 'multiple_choice').timeLimit).toBe('20')
    expect(withType({ ...questionValues(undefined), timeLimit: '45' }, 'versus').timeLimit).toBe('45')
  })

  it('boş satırlar sayılmaz ve gönderilmez; bu tipte yeri olmayan alanlar yükte yoktur', () => {
    const base = withType({ ...questionValues(undefined), text: { tr: 'Hangisi?' }, passage: { tr: 'eski' }, imageAssetId: 'img' }, 'versus')
    expect(validateQuestion(base, ['tr'], 'tr').entries).toBe('entry_count')
    const v = { ...base, entries: [{ ...newEntry(), text: { tr: 'Çay' } }, newEntry(), { ...newEntry(), text: { tr: 'Kahve' } }] }
    expect(validateQuestion(v, ['tr'], 'tr')).toEqual({})
    const p = questionPayload(v, ['tr'])
    expect(p.entries).toEqual([
      { text: { tr: 'Çay' }, image_asset_id: null },
      { text: { tr: 'Kahve' }, image_asset_id: null },
    ])
    for (const key of ['passage', 'image_asset_id', 'points', 'correct_value']) expect(p).not.toHaveProperty(key)
    expect(validateQuestion({ ...v, timeLimit: '61' }, ['tr'], 'tr').time).toBe('out_of_range')
    const imageOnly = { ...newEntry(), imageAssetId: 'img' }
    expect(validateQuestion({ ...v, entries: [...v.entries, imageOnly] }, ['tr'], 'tr')[`entry.${imageOnly.key}.tr`]).toBe('required')
  })
})

describe('"O mu bu mu" editörü', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setSession('admin', 'tok')
  })
  afterEach(() => {
    clearSession('admin')
  })

  const entries = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `e${String(i)}`, text: { tr: `Oyun ${String(i + 1)}` }, image_asset_id: null }))
  function setup(n: number) {
    const q = makeQuestion('q1', 'En iyi oyun?', { type: 'versus', options: [], time_limit_sec: 10, entries: entries(n) })
    const calls = mockApi({
      'GET /me': () => ME,
      [`GET /quizzes/${QUIZ_ID}`]: () => makeQuiz({ question_count: 1 }),
      [`GET /quizzes/${QUIZ_ID}/questions`]: () => [q],
      'GET /media': () => ({ items: [], next_cursor: null }),
      'PUT /questions/q1': () => q,
    })
    renderStudio(`/studio/quizzes/${QUIZ_ID}`)
    return calls
  }

  it('bilgi satırını gösterir, puan ve medya gizlidir; sıralama ve ayar kaydedilir', async () => {
    const calls = setup(8)
    const user = userEvent.setup()
    expect(await screen.findByText('8 giriş · 7 eşleşme · 3 tur · yaklaşık 2,5 dk')).toBeInTheDocument()
    const bar = screen.getByRole('group', { name: 'Soru ayarları' })
    expect(within(bar).queryByRole('button', { name: /puan/ })).not.toBeInTheDocument()
    expect(within(bar).queryByRole('button', { name: /Medya/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '2. girişi yukarı taşı' }))
    await user.click(screen.getByRole('checkbox', { name: 'Canlı sayımı göster' }))
    await user.click(screen.getByRole('button', { name: 'Şimdi kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT')).toBe(true)
    })
    const body = calls.find((c) => c.method === 'PUT')?.body as QuestionInput
    expect(body.entries?.slice(0, 2).map((e) => e.text.tr)).toEqual(['Oyun 2', 'Oyun 1'])
    expect(body.live_tally).toBe(true)
  })

  it('16 girişte ekleme kapanır', async () => {
    setup(15)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Giriş ekle/ }))
    expect(screen.queryByRole('button', { name: /Giriş ekle/ })).not.toBeInTheDocument()
    expect(screen.getByText('En çok 16 giriş eklenebilir.')).toBeInTheDocument()
  })
})
