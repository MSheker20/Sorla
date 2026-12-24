import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { MediaAsset, Question } from '@/api/types'

import { ME, QUIZ_ID, makeMedia, makeQuestion, makeQuiz, makeTheme, mockApi, renderStudio, type Call } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), apiUpload: vi.fn(), apiDownload: vi.fn(), saveBlob: vi.fn() }
})

const URL = `/studio/quizzes/${QUIZ_ID}`
let questions: Question[]
let media: MediaAsset[]

/** jsdom'da DragEvent yok; imleç konumu (clientY) elle verilir. */
function dragOverAt(createEvent: typeof import('@testing-library/react').createEvent, el: HTMLElement, dataTransfer: object): Event {
  const ev = createEvent.dragOver(el, { dataTransfer })
  Object.defineProperty(ev, 'clientX', { value: 0 })
  Object.defineProperty(ev, 'clientY', { value: 0 })
  return ev
}

function setup(extra: Record<string, (c: Call) => unknown> = {}): Call[] {
  return mockApi({
    'GET /me': () => ME,
    [`GET /quizzes/${QUIZ_ID}`]: () => makeQuiz({ question_count: questions.length }),
    [`GET /quizzes/${QUIZ_ID}/questions`]: () => questions,
    'GET /media': () => ({ items: media, next_cursor: null }),
    ...extra,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
  questions = [makeQuestion('q1', 'Başkent?', { position: 0 }), makeQuestion('q2', 'Nehir?', { position: 1 }), makeQuestion('q3', 'Dağ?', { position: 2 })]
  media = [makeMedia('img-1', 'image', 'Logo'), makeMedia('aud-1', 'audio', 'Gong')]
})
afterEach(() => {
  clearSession('admin')
})

const strip = (): HTMLElement => screen.getByRole('list', { name: 'Sorular' })

describe('quiz editörü', () => {
  it('soru şeridini gösterir; ilk soru seçili açılır; eksik varsayılan metin ⚠ alır', async () => {
    questions = [makeQuestion('q1', 'Başkent?'), makeQuestion('q2', '')]
    setup()
    renderStudio(URL)
    expect(await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')).toHaveValue('Başkent?')
    const items = within(strip()).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[1] as HTMLElement).getByRole('img', { name: 'Eksik soru' })).toBeInTheDocument()
    expect(within(items[0] as HTMLElement).queryByRole('img', { name: 'Eksik soru' })).not.toBeInTheDocument()
  })

  it('dil sekmesi tek dili gösterir; eksik çeviri sekmede işaretlenir', async () => {
    setup()
    const user = userEvent.setup()
    renderStudio(URL)
    await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')
    expect(screen.queryByLabelText('Soru metni (İngilizce)')).not.toBeInTheDocument()
    const en = screen.getByRole('button', { name: /^İngilizce/ })
    expect(en).toHaveAttribute('aria-pressed', 'false')
    await user.click(en)
    expect(en).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Soru metni (İngilizce)')).toBeInTheDocument()
    expect(screen.queryByLabelText('Soru metni (Türkçe) (zorunlu)')).not.toBeInTheDocument()
  })

  it('Ctrl+S PUT gönderir; medya kimlikleri ve şık kimlikleri geri gider', async () => {
    const calls = setup({ 'PUT /questions/q1': () => questions[0] })
    const user = userEvent.setup()
    renderStudio(URL)
    const text = await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')
    await user.type(text, ' Evet')
    await user.click(screen.getByRole('button', { name: /^Medya/ }))
    await user.click(screen.getByRole('button', { name: /^Soru sesi/ }))
    await user.click(screen.getByRole('button', { name: 'Seç: Soru sesi' }))
    await user.click(await screen.findByRole('button', { name: 'Dosyayı seç: Gong' }))
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT')).toBe(true)
    })
    const body = calls.find((c) => c.method === 'PUT')?.body as { text: { tr: string }; audio_asset_id: string; options: { id: string; is_correct: boolean }[] }
    expect(body.text.tr).toBe('Başkent? Evet')
    expect(body.audio_asset_id).toBe('aud-1')
    expect(body.options.map((o) => o.id)).toEqual(['o1', 'o2'])
    expect(body.options.map((o) => o.is_correct)).toEqual([false, true])
  })

  it('başka soruya geçince bekleyen değişiklik otomatik yazılır (PUT)', async () => {
    const calls = setup({ 'PUT /questions/q1': () => questions[0] })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.type(await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)'), '!')
    await user.click(screen.getByRole('button', { name: /^2\s*Nehir\?/ }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT' && c.path === '/questions/q1')).toBe(true)
    })
    expect(await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')).toHaveValue('Nehir?')
  })

  it('geçersiz (boş) metin kaydedilmez ve uyarı gösterilir', async () => {
    const calls = setup()
    const user = userEvent.setup()
    renderStudio(URL)
    const text = await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')
    await user.clear(text)
    expect(screen.getByText('Kayıt için eksik alanları tamamlayın')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  })

  it('geçersiz değişiklikle başka soruya geçmek onay ister; "Kal" editörde tutar, "Ayrıl" geçer', async () => {
    setup()
    const user = userEvent.setup()
    renderStudio(URL)
    await user.clear(await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)'))
    await user.click(screen.getByRole('button', { name: /^2\s*Nehir\?/ }))
    const prompt = screen.getByRole('alertdialog', { name: 'Kaydedilmemiş değişiklikler var' })
    await user.click(within(prompt).getByRole('button', { name: 'Burada kal' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Soru metni (Türkçe) (zorunlu)')).toHaveValue('')
    await user.click(screen.getByRole('button', { name: /^2\s*Nehir\?/ }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Ayrıl, değişiklikleri at' }))
    expect(await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')).toHaveValue('Nehir?')
  })

  it('kaydedilmemiş ara slaytla başka soruya geçmek onay ister', async () => {
    setup()
    const user = userEvent.setup()
    renderStudio(URL)
    await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')
    await user.click(screen.getByRole('button', { name: 'Slayt ekle' }))
    await user.type(await screen.findByLabelText(/^Başlık \(Türkçe\)/), 'Mola')
    await user.click(screen.getByRole('button', { name: /^2\s*Nehir\?/ }))
    expect(screen.getByRole('alertdialog', { name: 'Kaydedilmemiş değişiklikler var' })).toBeInTheDocument()
    expect(screen.getByLabelText(/^Başlık \(Türkçe\)/)).toHaveValue('Mola')
  })

  it('ara slayt yazarken önizlenir; seçilen tema slaytla kaydedilir, geri alınabilir', async () => {
    const calls = setup({
      'GET /themes': () => [makeTheme('s-uzay', 'Sorla Uzay', { system: true, style: 'space' })],
      [`POST /quizzes/${QUIZ_ID}/slides`]: () => ({ id: 's1', quiz_id: QUIZ_ID, after_question_id: 'q1', position: 0 }),
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')
    await user.click(screen.getByRole('button', { name: 'Slayt ekle' }))
    await user.type(await screen.findByLabelText(/^Başlık \(Türkçe\)/), 'Mola')
    expect(within(screen.getByRole('region', { name: 'Önizleme' })).getByText('Mola')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^Bu slaydın teması/ }))
    await user.click(await screen.findByRole('button', { name: /^Uzay$/, pressed: false }))
    await user.click(await screen.findByRole('button', { name: 'Quiz’in temasına dön' }))
    await user.click(await screen.findByRole('button', { name: /^Uzay$/, pressed: false }))
    await user.click(screen.getByRole('button', { name: 'Slaytı kaydet' }))
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ title: { tr: 'Mola' }, theme_id: 's-uzay' })
    })
  })

  it('kayıt hatası "Kaydedilemedi" ve yeniden dene gösterir', async () => {
    setup({
      'PUT /questions/q1': () => {
        throw new ApiError('option_count', 400)
      },
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.type(await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)'), '!')
    await user.keyboard('{Control>}s{/Control}')
    expect(await screen.findByText(/^Kaydedilemedi/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Yeniden dene' })).toBeInTheDocument()
  })

  it('yukarı/aşağı düğmeleri tam sıra listesiyle PUT /order gönderir', async () => {
    const calls = setup({ [`PUT /quizzes/${QUIZ_ID}/questions/order`]: () => [questions[1], questions[0], questions[2]] })
    const user = userEvent.setup()
    renderStudio(URL)
    await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')
    await user.click(screen.getByRole('button', { name: '1. soruyu aşağı taşı' }))
    await waitFor(() => {
      expect(calls.find((c) => c.path.endsWith('/order'))?.body).toEqual({ question_ids: ['q2', 'q1', 'q3'] })
    })
    expect(screen.getByRole('button', { name: '1. soruyu yukarı taşı' })).toBeDisabled()
  })

  it('sürükle-bırak sırayı değiştirir', async () => {
    const calls = setup({ [`PUT /quizzes/${QUIZ_ID}/questions/order`]: () => questions })
    renderStudio(URL)
    await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')
    const items = within(strip()).getAllByRole('listitem')
    const data: Record<string, string> = {}
    const dataTransfer = { effectAllowed: '', setData: (k: string, v: string) => (data[k] = v), getData: (k: string) => data[k] ?? '' }
    const { createEvent, fireEvent } = await import('@testing-library/react')
    fireEvent.dragStart(items[2] as HTMLElement, { dataTransfer })
    fireEvent(items[0] as HTMLElement, dragOverAt(createEvent, items[0] as HTMLElement, dataTransfer))
    // Bırakmadan önce yer açılır: sürüklenen kart önizlemede başa geçer.
    expect(within(strip()).getAllByRole('listitem')[0]).toHaveTextContent('Dağ?')
    fireEvent.drop(items[0] as HTMLElement, { dataTransfer })
    await waitFor(() => {
      expect(calls.find((c) => c.path.endsWith('/order'))?.body).toEqual({ question_ids: ['q3', 'q1', 'q2'] })
    })
  })

  it('liste dışına bırakılan sürükleme sırayı geri alır ve kaydetmez', async () => {
    const calls = setup()
    renderStudio(URL)
    await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')
    const items = within(strip()).getAllByRole('listitem')
    const dataTransfer = { effectAllowed: '', setData: () => undefined, getData: () => '' }
    const { createEvent, fireEvent } = await import('@testing-library/react')
    fireEvent.dragStart(items[2] as HTMLElement, { dataTransfer })
    fireEvent(items[0] as HTMLElement, dragOverAt(createEvent, items[0] as HTMLElement, dataTransfer))
    fireEvent.dragEnd(items[2] as HTMLElement, { dataTransfer })
    expect(within(strip()).getAllByRole('listitem')[2]).toHaveTextContent('Dağ?')
    expect(calls.some((c) => c.path.endsWith('/order'))).toBe(false)
  })

  it('yeni soru geçerli olunca after_question_id ile POST edilir', async () => {
    const created = makeQuestion('q9', 'Yeni soru?')
    const calls = setup({ [`POST /quizzes/${QUIZ_ID}/questions`]: () => created })
    const user = userEvent.setup()
    renderStudio(URL)
    await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')
    await user.click(screen.getByRole('button', { name: 'Soru ekle' }))
    await user.type(screen.getByLabelText('Soru metni (Türkçe) (zorunlu)'), 'Yeni soru?')
    await user.type(screen.getByLabelText('Şık A (Türkçe) (zorunlu)'), 'Bir')
    await user.type(screen.getByLabelText('Şık B (Türkçe) (zorunlu)'), 'İki')
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST')).toBe(true)
    })
    const body = calls.find((c) => c.method === 'POST')?.body as { after_question_id: string; text: { tr: string }; options: { is_correct: boolean }[] }
    expect(body.after_question_id).toBe('q1')
    expect(body.text.tr).toBe('Yeni soru?')
    expect(body.options.filter((o) => o.is_correct)).toHaveLength(1)
  })

  it('soru silme onay ister ve DELETE gönderir; "Geri al" soruyu geri getirip açar', async () => {
    const all = questions
    const calls = setup({
      'DELETE /questions/q1': () => {
        questions = all.slice(1)
        return {}
      },
      [`POST /quizzes/${QUIZ_ID}/questions/q1/restore`]: () => (questions = all),
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')
    await user.click(screen.getByRole('button', { name: 'Soruyu sil' }))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Evet, sil' }))
    await waitFor(() => {
      expect(within(strip()).getAllByRole('listitem')).toHaveLength(2)
    })
    await user.click(await screen.findByRole('button', { name: 'Geri al' }))
    await waitFor(() => {
      expect(within(strip()).getAllByRole('listitem')).toHaveLength(3)
    })
    expect(screen.getByLabelText('Soru metni (Türkçe) (zorunlu)')).toHaveValue('Başkent?')
    expect(screen.getByText('Geri alındı.')).toBeInTheDocument()
  })

  it('süre paneli: yazılan değer işlenir, aralığa uygulanır ve geri alınınca eski değerler yazılır', async () => {
    questions = questions.map((q, i) => ({ ...q, time_limit_sec: 20 + i * 10 }))
    const calls = setup({
      'PUT /questions/q1': (c) => ({ ...questions[0], ...(c.body as object) }),
      [`PATCH /quizzes/${QUIZ_ID}/questions`]: (c) => {
        const { items } = c.body as { items: { id: string; time_limit_sec: number }[] }
        questions = questions.map((q) => ({ ...q, ...items.find((x) => x.id === q.id) }))
        return questions
      },
    })
    const bodies = (): unknown[] => calls.filter((c) => c.method === 'PATCH').map((c) => (c.body as { items: unknown }).items)
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Süre: 20 sn' }))
    const field = screen.getByRole('textbox', { name: 'Süre' })
    await user.clear(field)
    await user.type(field, '2 saat')
    expect(field).toBeInvalid()
    await user.clear(field)
    await user.type(field, '1:30')
    expect(screen.getByRole('button', { name: 'Süre: 1 dk 30 sn' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Uygula' }))
    await waitFor(() => {
      expect(bodies()).toEqual([[{ id: 'q2', time_limit_sec: 90 }, { id: 'q3', time_limit_sec: 90 }]])
    })
    expect(await screen.findByText('Süre 3 soruya uygulandı.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Geri al' }))
    await waitFor(() => {
      expect(bodies()[1]).toEqual([{ id: 'q2', time_limit_sec: 30 }, { id: 'q3', time_limit_sec: 40 }])
    })
    // Panel Esc ile kapanır, odak düğmesine döner.
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('textbox', { name: 'Süre' })).not.toBeInTheDocument()
  })

  it('açık oyun varsa bilgi bandı gösterilir', async () => {
    setup({ [`GET /quizzes/${QUIZ_ID}`]: () => makeQuiz({ open_game_id: 'g1' }) })
    renderStudio(URL)
    expect(await screen.findByText(/açık bir oyunu var/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Devam' })).toBeInTheDocument()
  })

  it('kalın: Ctrl+B seçili kelimeyi işaretler; listede işaret görünmez; yazı tipi kaydedilir', async () => {
    const calls = setup({ 'PUT /questions/q1': (c) => ({ ...questions[0], ...(c.body as object) }) })
    const user = userEvent.setup()
    renderStudio(URL)
    const field = await screen.findByLabelText<HTMLTextAreaElement>('Soru metni (Türkçe) (zorunlu)')
    await user.click(field)
    field.setSelectionRange(0, 8)
    await user.keyboard('{Control>}b{/Control}')
    expect(field).toHaveValue('**Başkent?**')
    // Kutunun biçimli kopyası: yazılanla aynı metin, ekran okuyucudan gizli.
    const mirror = field.parentElement?.querySelector('[data-rich-mirror]')
    expect(mirror).toHaveAttribute('aria-hidden', 'true')
    expect(mirror?.textContent.replace('\u200b', '')).toBe('**Başkent?**')
    await user.click(screen.getByRole('button', { name: 'Daha fazla' }))
    await user.click(screen.getByRole('button', { name: /^Yazı tipi/ }))
    await user.click(screen.getByRole('button', { name: /^Lora/ }))
    expect(screen.getByRole('group', { name: 'Soruyu düzenle' }).style.getPropertyValue('--f-rich')).toContain('Lora')
    await user.keyboard('{Control>}s{/Control}')
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT' && (c.body as { font?: string }).font === 'lora')).toBe(true)
    })
  })

  it('sağ tık menüsü: silme onay ister; metin alanında ve Shift ile tarayıcı menüsü kalır', async () => {
    const { fireEvent } = await import('@testing-library/react')
    const calls = setup({ 'DELETE /questions/q2': () => ({}) })
    const user = userEvent.setup()
    renderStudio(URL)
    const field = await screen.findByLabelText('Soru metni (Türkçe) (zorunlu)')
    const card = within(strip()).getAllByRole('listitem')[1] as HTMLElement
    // fireEvent false döner = varsayılan (tarayıcı menüsü) engellendi.
    expect(fireEvent.contextMenu(field)).toBe(true)
    expect(fireEvent.contextMenu(card, { button: 2, shiftKey: true })).toBe(true)
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    expect(fireEvent.contextMenu(card, { button: 2, clientX: 5, clientY: 5 })).toBe(false)
    expect(screen.getByRole('menuitem', { name: 'Düzenle' })).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    fireEvent.contextMenu(card, { button: 2, clientX: 5, clientY: 5 })
    await user.click(screen.getByRole('menuitem', { name: 'Sil' }))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    expect(screen.getByRole('menuitem', { name: 'Vazgeç' })).toHaveFocus()
    await user.click(screen.getByRole('menuitem', { name: 'Evet, sil' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'DELETE')).toBe(true)
    })
    expect(field).toHaveValue('Başkent?')
  })

  it('soru teması: seçim hemen yazılır, aralığa uygulanır, şeritte görünür ve quiz temasına döner', async () => {
    const themes = [makeTheme('s-uzay', 'Sorla Uzay', { system: true, style: 'space' })]
    const calls = setup({
      'GET /themes': () => themes,
      [`PATCH /quizzes/${QUIZ_ID}/questions`]: (c) => {
        const { items } = c.body as { items: { id: string; theme_id: string | null }[] }
        questions = questions.map((q) => ({ ...q, ...items.find((x) => x.id === q.id) }))
        return questions
      },
    })
    const bodies = (): unknown[] => calls.filter((c) => c.method === 'PATCH').map((c) => (c.body as { items: unknown }).items)
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: /^2\s*Nehir\?/ }))
    await user.click(screen.getByRole('button', { name: 'Tema' }))
    const panel = screen.getByRole('region', { name: 'Bu sorunun teması' })
    expect(within(panel).queryByRole('button', { name: 'Quiz’in temasına dön' })).toBeNull()
    await user.click(await within(panel).findByRole('button', { name: /Uzay$/ }))
    await waitFor(() => {
      expect(bodies()).toEqual([[{ id: 'q2', theme_id: 's-uzay' }]])
    })
    expect(await screen.findByRole('button', { name: 'Tema: Uzay' })).toBeInTheDocument()
    expect(await within(strip()).findAllByText('Uzay')).toHaveLength(1)

    // Aralık bu sorudan sona kadar gelir; geçersiz aralık uygulanamaz.
    const from = screen.getByLabelText('İlk soru')
    expect(from).toHaveValue('2')
    expect(screen.getByLabelText('Son soru')).toHaveValue('3')
    await user.clear(from)
    await user.type(from, '4')
    expect(screen.getByRole('button', { name: 'Uygula' })).toBeDisabled()
    await user.clear(from)
    await user.type(from, '1')
    await user.click(screen.getByRole('button', { name: 'Uygula' }))
    await waitFor(() => {
      expect(bodies()[1]).toEqual(['q1', 'q3'].map((id) => ({ id, theme_id: 's-uzay' })))
    })
    expect(await within(strip()).findAllByText('Uzay')).toHaveLength(3)

    await user.click(screen.getByRole('button', { name: 'Quiz’in temasına dön' }))
    await waitFor(() => {
      expect(bodies()[2]).toEqual([{ id: 'q2', theme_id: null }])
    })
    await waitFor(() => {
      expect(within(strip()).getAllByText('Uzay')).toHaveLength(2)
    })
  })

  it('soru teması: Kâğıt da kayıtlı tema olarak yazılır (null quiz teması demektir)', async () => {
    const calls = setup({
      'GET /themes': () => [],
      'POST /themes': () => makeTheme('t-kagit', 'Sorla Kâğıt'),
      [`PATCH /quizzes/${QUIZ_ID}/questions`]: () => questions,
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Tema' }))
    await user.click(await within(screen.getByRole('region', { name: 'Bu sorunun teması' })).findByRole('button', { name: /Sorla$/ }))
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ items: [{ id: 'q1', theme_id: 't-kagit' }] })
    })
  })
})
