import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { Question } from '@/api/types'

import { COMP_ID, ME, makeCompetition, makeQuestion, makeStage, mockApi, renderStudio, type Call } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

const URL = `/studio/competitions/${COMP_ID}/questions?stage=stage-1`

let questions: Question[]

function setup(extra: Record<string, (c: Call) => unknown> = {}, comp = makeCompetition()): Call[] {
  return mockApi({
    'GET /me': () => ME,
    [`GET /competitions/${COMP_ID}`]: () => comp,
    [`GET /competitions/${COMP_ID}/stages`]: () => [makeStage('stage-1', 'Eleme'), makeStage('stage-2', 'Final')],
    'GET /stages/stage-1/questions': () => questions,
    ...extra,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
  questions = [makeQuestion('q1', 'İlk matbaa nerede kuruldu?'), makeQuestion('q2', 'İkinci soru')]
})
afterEach(() => {
  clearSession('admin')
})

async function openNew(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(await screen.findByRole('button', { name: 'Soru ekle' }))
}

describe('soru listesi', () => {
  it('sırayla listeler; kısa meta ve doğru şık harfini yalnız stüdyoda gösterir', async () => {
    setup()
    renderStudio(URL)
    const list = await screen.findByRole('list', { name: 'Sorular' })
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0] as HTMLElement).getByText('İlk matbaa nerede kuruldu?')).toBeInTheDocument()
    expect(within(items[0] as HTMLElement).getByText(/20 sn · 10 puan · 2 şık · Doğru: B/)).toBeInTheDocument()
  })

  it('etap yoksa yönlendirir', async () => {
    setup({ [`GET /competitions/${COMP_ID}/stages`]: () => [] })
    renderStudio(URL)
    expect(await screen.findByText('Önce bir etap ekleyin.')).toBeInTheDocument()
  })

  it('oynanmış soru düzenlenemez/silinemez; çoğaltılabilir', async () => {
    questions = [makeQuestion('q1', 'Oynanan', { played: true })]
    const calls = setup({
      'POST /questions/q1/duplicate': () => makeQuestion('q9', 'Oynanan'),
    })
    const user = userEvent.setup()
    renderStudio(URL)
    expect(await screen.findByText(/Oynanmış soru değiştirilemez/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '1. soruyu düzenle' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Sil' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '1. soruyu çoğalt' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST')).toBe(true)
    })
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({})
  })

  it('aşağı taşı tam soru listesini PUT eder', async () => {
    const calls = setup({ 'PUT /stages/stage-1/questions/order': () => [questions[1], questions[0]] })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: '1. soruyu aşağı taşı' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT')).toBe(true)
    })
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ question_ids: ['q2', 'q1'] })
  })

  it('silme onay ister; question_already_played çevrilir', async () => {
    const calls = setup({
      'DELETE /questions/q2': () => {
        throw new ApiError('question_already_played', 409)
      },
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await screen.findByRole('list', { name: 'Sorular' })
    const li = screen.getByText('İkinci soru').closest('li') as HTMLElement
    await user.click(within(li).getByRole('button', { name: 'Sil' }))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(within(li).getByRole('button', { name: 'Evet, sil' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Soru oynandığı için değiştirilemez.')
  })
})

describe('soru editörü', () => {
  it('her içerik dili için metin/pasaj/şık alanı vardır; sayaç canlı güncellenir', async () => {
    setup()
    const user = userEvent.setup()
    renderStudio(URL)
    await openNew(user)
    expect(screen.getByLabelText(/Soru metni \(Türkçe\)/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Soru metni \(İngilizce\)/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Pasaj \(Türkçe/).tagName).toBe('TEXTAREA')
    expect(screen.getByLabelText(/Şık A \(İngilizce\)/)).toBeInTheDocument()
    const text = screen.getByLabelText(/Soru metni \(Türkçe\)/)
    expect(screen.getAllByText('0 / 280')).toHaveLength(2)
    await user.type(text, 'Merhaba')
    expect(screen.getByText('7 / 280')).toBeInTheDocument()
  })

  it('tek doğru şık: radyo grubu seçimi değiştirir; şık ekle/çıkar sınırları uygulanır', async () => {
    setup()
    const user = userEvent.setup()
    renderStudio(URL)
    await openNew(user)
    const a = screen.getByRole('radio', { name: 'Şık A doğru cevap' })
    const b = screen.getByRole('radio', { name: 'Şık B doğru cevap' })
    expect(a).toBeChecked()
    await user.click(b)
    expect(b).toBeChecked()
    expect(a).not.toBeChecked()
    // 2 şıkta çıkarma kapalı.
    expect(screen.getByRole('button', { name: 'Şık A sil' })).toBeDisabled()
    for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Şık ekle' }))
    expect(screen.getByRole('button', { name: 'Şık ekle' })).toBeDisabled()
    expect(screen.getAllByRole('radio', { name: /doğru cevap$/ })).toHaveLength(6)
    // Doğru şık silinirse seçim ilk şıkka düşer (hep tek doğru kalır).
    await user.click(screen.getByRole('button', { name: 'Şık B sil' }))
    expect(screen.getAllByRole('radio', { name: /doğru cevap$/ }).filter((r) => (r as HTMLInputElement).checked)).toHaveLength(1)
  })

  it('boş gönderimde varsayılan dil zorunluluğu ve hatalar gösterilir, istek gitmez', async () => {
    const calls = setup()
    const user = userEvent.setup()
    renderStudio(URL)
    await openNew(user)
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('Formdaki hataları düzeltin.')).toBeInTheDocument()
    expect(screen.getByLabelText(/Soru metni \(Türkçe\)/)).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText(/Şık A \(Türkçe\)/)).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText(/Soru metni \(İngilizce\)/)).toHaveAttribute('aria-invalid', 'false')
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  })

  it('uzunluk ve sayı sınırları istemcide doğrulanır', async () => {
    const calls = setup()
    const user = userEvent.setup()
    renderStudio(URL)
    await openNew(user)
    await user.click(screen.getByLabelText(/Soru metni \(Türkçe\)/))
    await user.paste('a'.repeat(281))
    await user.type(screen.getByLabelText(/Şık A \(Türkçe\)/), 'x')
    await user.type(screen.getByLabelText(/Şık B \(Türkçe\)/), 'y')
    const time = screen.getByLabelText('Süre (sn)')
    await user.clear(time)
    await user.type(time, '3')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect((await screen.findAllByText('En çok 280 karakter olabilir.')).length).toBeGreaterThan(0)
    expect(screen.getByText('5 ile 300 arasında olmalı.')).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  })

  it('eksik çeviri uyarısı gösterir ama kaydı engellemez; yeni soru yükü doğru şekildedir', async () => {
    const calls = setup({ 'POST /stages/stage-1/questions': () => makeQuestion('q3', 'Yeni') })
    const user = userEvent.setup()
    renderStudio(URL)
    await openNew(user)
    await user.type(screen.getByLabelText(/Soru metni \(Türkçe\)/), 'Başkent neresi?')
    await user.type(screen.getByLabelText(/Şık A \(Türkçe\)/), 'Ankara')
    await user.type(screen.getByLabelText(/Şık B \(Türkçe\)/), 'İzmir')
    expect(screen.getByText(/Çeviri eksik \(İngilizce\): soru metni, şıklar/)).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Şık B doğru cevap' }))
    await user.dblClick(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST')).toBe(true)
    })
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1)
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      type: 'multiple_choice',
      text: { tr: 'Başkent neresi?' },
      passage: {},
      explanation: {},
      time_limit_sec: 20,
      points: 10,
      answer_mode: null,
      audio_asset_id: null,
      image_asset_id: null,
      options: [
        { text: { tr: 'Ankara' }, is_correct: false, audio_asset_id: null },
        { text: { tr: 'İzmir' }, is_correct: true, audio_asset_id: null },
      ],
    })
  })

  it('düzenlemede şık kimlikleri ve medya kimlikleri korunur (PUT tam değiştirmedir); satır sonları pasajda kalır', async () => {
    questions = [makeQuestion('q1', 'Soru', { image_asset_id: 'img-1', passage: { tr: 'satır 1\nsatır 2' } })]
    const calls = setup({ 'PUT /questions/q1': () => questions[0] })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: '1. soruyu düzenle' }))
    expect(screen.getByRole('radio', { name: 'Şık B doğru cevap' })).toBeChecked()
    expect(screen.getByLabelText<HTMLTextAreaElement>(/Pasaj \(Türkçe/).value).toBe('satır 1\nsatır 2')
    await user.click(screen.getByRole('radio', { name: 'Şık A doğru cevap' }))
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT')).toBe(true)
    })
    const body = calls.find((c) => c.method === 'PUT')?.body as { options: unknown[]; image_asset_id: string; passage: unknown } | undefined
    if (body === undefined) throw new Error('PUT yok')
    expect(body.image_asset_id).toBe('img-1')
    expect(body.passage).toEqual({ tr: 'satır 1\nsatır 2' })
    expect(body.options).toEqual([
      { id: 'o1', text: { tr: 'İstanbul' }, is_correct: true, audio_asset_id: null },
      { id: 'o2', text: { tr: 'Edirne' }, is_correct: false, audio_asset_id: 'aud-1' },
    ])
  })

  it('sunucu kodları çevrilir: exactly_one_correct_required, option_count, missing_default_locale, question_limit', async () => {
    let code = 'exactly_one_correct_required'
    setup({
      'POST /stages/stage-1/questions': () => {
        throw new ApiError(code, 400)
      },
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await openNew(user)
    await user.type(screen.getByLabelText(/Soru metni \(Türkçe\)/), 'S')
    await user.type(screen.getByLabelText(/Şık A \(Türkçe\)/), 'a')
    await user.type(screen.getByLabelText(/Şık B \(Türkçe\)/), 'b')
    const expected: Record<string, string> = {
      exactly_one_correct_required: 'Tam olarak bir doğru şık işaretlenmeli.',
      option_count: 'Şık sayısı 2 ile 6 arasında olmalı.',
      missing_default_locale: 'Varsayılan dilde metin zorunlu.',
      question_limit: 'Soru sayısı sınırına ulaşıldı.',
    }
    for (const [c, text] of Object.entries(expected)) {
      code = c
      await user.click(screen.getByRole('button', { name: 'Kaydet' }))
      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(text)
      })
    }
  })

  it('tek dilli yarışmada yalnız o dilin alanları çıkar', async () => {
    setup({}, makeCompetition({ content_locales: ['en'], default_locale: 'en' }))
    const user = userEvent.setup()
    renderStudio(URL)
    await openNew(user)
    expect(screen.queryByLabelText(/Soru metni \(Türkçe\)/)).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Soru metni \(İngilizce\)/)).toBeInTheDocument()
  })
})
