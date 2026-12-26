import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import errors from '@/locales/tr/errors.json'
import { clearSession, setSession } from '@/api/session'
import type { ExploreCard, ExploreQuestion, ExploreQuiz } from '@/api/types'

import { makeListItem, ME, mockApi, renderStudio, type Handler } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
})
afterEach(() => {
  clearSession('admin')
})

const card = (id: string, title: string, over: Partial<ExploreCard> = {}): ExploreCard => ({
  id, title: { tr: title }, account_name: 'Bilgi Kulübü', category: 'history', audience: 'adult', content_locales: ['tr'], default_locale: 'tr', question_count: 3, copy_count: 7,
  cover_url: null, first_question: null, theme_id: null, shared_at: '2026-12-20T10:00:00Z', mine: false, ...over,
})
const question = (id: string, text: string, over: Partial<ExploreQuestion> = {}): ExploreQuestion => ({
  id, position: 0, type: 'multiple_choice', text: { tr: text }, passage: {}, time_limit_sec: 20, points: 10, image_url: null, theme_id: null, audio_url: null, video: null,
  options: [{ id: `${id}-a`, position: 0, text: { tr: 'Bursa' }, audio_url: null }, { id: `${id}-b`, position: 1, text: { tr: 'Edirne' }, audio_url: null }], ...over,
})
const QUIZ: ExploreQuiz = {
  ...card('q1', 'Osmanlı'),
  description: { tr: 'Kısa bir tekrar.' },
  questions: [question('s1', 'İlk başkent?'), question('s2', 'Kaç yılında?', { type: 'numeric', options: [] }), question('s3', 'Son soru?')],
  media_bytes: 0,
  added_media: [],
  has_custom_theme: false,
  slides: [{ id: 'sl', after_question_id: 's1', position: 0, title: { tr: 'Mola' }, image_url: null, video: null }],
}
const ANSWERS = [
  { question_id: 's1', correct_option_ids: ['s1-a'], correct_value: null, explanation: { tr: 'Orhan Gazi aldı.' } },
  { question_id: 's2', correct_option_ids: [], correct_value: 1453, explanation: {} },
]

function preview(over: Partial<ExploreQuiz> = {}, more: Record<string, Handler> = {}): ReturnType<typeof mockApi> {
  const calls = mockApi({ 'GET /me': () => ME, 'GET /explore/quizzes/q1': () => ({ ...QUIZ, ...over }), 'GET /explore/quizzes/q1/answers': () => ANSWERS, ...more })
  renderStudio('/studio/explore/q1')
  return calls
}

describe('Keşfet listesi', () => {
  it('süzgeci sunucuya yollar, yinelenen quizi ayıklar, boş sonuçta süzgeçleri temizler', async () => {
    const calls = mockApi({
      'GET /me': () => ME,
      'GET /explore/quizzes': ({ query }) =>
        query?.category === 'music' ? { items: [], next_cursor: null } : query?.cursor === undefined ? { items: [card('a', 'Bir'), card('b', 'İki', { mine: true })], next_cursor: 'c1' } : { items: [card('b', 'İki', { mine: true }), card('c', 'Üç')], next_cursor: null },
    })
    const user = userEvent.setup()
    renderStudio('/studio/explore?sort=most_added&audience=uydurma')
    const list = await screen.findByRole('list', { name: 'Keşfet' })
    expect(within(list).getByRole('link', { name: 'Bir' })).toHaveAttribute('href', '/studio/explore/a')
    expect(within(list).getAllByRole('listitem')[1]).toHaveTextContent('Sizin')
    expect(calls.find((c) => c.path === '/explore/quizzes')?.query).toEqual({ sort: 'most_added', limit: 24 })
    await user.click(screen.getByRole('button', { name: 'Daha fazla yükle' }))
    expect(await within(list).findByText('Üç')).toBeInTheDocument()
    expect(within(list).getAllByRole('listitem')).toHaveLength(3)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Kategori' }), 'Müzik')
    expect(await screen.findByText('Bu aramaya uyan quiz yok.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Süzgeçleri temizle' }))
    expect(await screen.findByRole('list', { name: 'Keşfet' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Sıralama' })).toHaveValue('most_added')
  })

  it('yetkisi kapalı hesapta menüde yoktur; adres elle açılırsa sayfa bunu söyler', async () => {
    const calls = mockApi({ 'GET /me': () => ({ ...ME, capabilities: { explore: false, share: false, media_quota_mb: 100, open_games: 1, teams_per_game: 20 } }) })
    renderStudio('/studio/explore')
    expect(await screen.findByText('Keşfet hesabınızda kapalı.')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Keşfet' })).toBeNull()
    expect(calls.some((c) => c.path === '/explore/quizzes/q1')).toBe(false)
  })
})

describe('Keşfet önizlemesi', () => {
  it('cevapları ancak istenince getirir ve gösterir', async () => {
    const calls = preview()
    const user = userEvent.setup()
    const toggle = await screen.findByRole('button', { name: 'Cevapları göster' })
    expect(screen.getByText('Mola')).toBeInTheDocument()
    expect(calls.some((c) => c.path.endsWith('/answers'))).toBe(false)
    expect(screen.queryByText('Doğru')).toBeNull()
    await user.click(toggle)
    expect(await screen.findAllByText('Doğru')).toHaveLength(1)
    expect(screen.getByText('Cevap: 1.453')).toBeInTheDocument()
    expect(screen.getByText('Açıklama: Orhan Gazi aldı.')).toBeInTheDocument()
    await user.click(toggle)
    expect(screen.queryByText('Doğru')).toBeNull()
  })

  it('seçilen soruları quiz sırasıyla var olan quize ekler; hata seçimi silmez, yineleme aynı kimliği taşır', async () => {
    let fail = true
    const calls = preview({}, {
      'GET /quizzes': () => ({ items: [makeListItem('hedef', 'Benim quizim')], next_cursor: null, resume: null }),
      'POST /explore/quizzes/q1/copy': () => {
        if (fail) throw new ApiError('storage_quota', 409)
        return { quiz_id: 'hedef', question_count: 2, missing_media: 1, theme_reset: true }
      },
    })
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: '3. soruyu seç' }))
    await user.click(screen.getByRole('checkbox', { name: '1. soruyu seç' }))
    expect(screen.getByText('2 soru seçildi')).toBeInTheDocument()
    const adds = screen.getAllByRole('button', { name: 'Quizlerime ekle' })
    await user.click(adds[adds.length - 1] as HTMLElement)
    const dialog = screen.getByRole('dialog', { name: '2 soruyu ekle' })
    await user.click(await within(dialog).findByRole('radio', { name: /Benim quizim/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Soruları ekle' }))
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument()
    expect(within(dialog).getByRole('radio', { name: /Benim quizim/ })).toBeChecked()
    fail = false
    await user.click(within(dialog).getByRole('button', { name: 'Soruları ekle' }))
    const done = await screen.findByRole('dialog', { name: 'Quizlerinize eklendi' })
    expect(done).toHaveTextContent('varsayılan Sorla temasıyla açılır')
    expect(done).toHaveTextContent('1 görsel ya da ses kopyalanamadı')
    expect(within(done).getByRole('link', { name: 'Quizi aç' })).toHaveAttribute('href', '/studio/quizzes/hedef')
    const bodies = calls.filter((c) => c.path.endsWith('/copy')).map((c) => c.body as Record<string, unknown>)
    expect(bodies[1]).toMatchObject({ question_ids: ['s1', 's3'], target_quiz_id: 'hedef' })
    expect(bodies[1]?.request_id).toBe(bodies[0]?.request_id)
  })

  it('yeni quize ad verilir; alan seçilen soruların dosyalarından hesaplanır, yetmezse eklenemez', async () => {
    const mb = 1024 ** 2
    const calls = preview(
      { has_custom_theme: true, media_bytes: 9 * mb, added_media: [{ bytes: 2 * mb, cover: false, question_ids: ['s1', 's3'] }, { bytes: mb, cover: true, question_ids: [] }, { bytes: 6 * mb, cover: false, question_ids: ['s2'] }] },
      {
        'GET /me': () => ({ ...ME, media_bytes: 95 * mb, capabilities: { explore: true, share: true, media_quota_mb: 100, open_games: null, teams_per_game: 100 } }),
        'GET /quizzes': () => ({ items: [makeListItem('hedef', 'Benim quizim')], next_cursor: null, resume: null }),
        'POST /explore/quizzes/q1/copy': () => ({ quiz_id: 'yeni', question_count: 2, missing_media: 0, theme_reset: true }),
      },
    )
    const user = userEvent.setup()
    const add = async (): Promise<HTMLElement> => {
      const all = screen.getAllByRole('button', { name: 'Quizlerime ekle' })
      await user.click(all[all.length - 1] as HTMLElement)
      return screen.getByRole('dialog')
    }
    await user.click(await screen.findByRole('checkbox', { name: 'Tüm soruları seç' }))
    let dialog = await add()
    expect(dialog).toHaveTextContent('Depolama alanınız yetmiyor.')
    expect(within(dialog).getByRole('button', { name: 'Soruları ekle' })).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: 'Vazgeç' }))
    await user.click(screen.getByRole('checkbox', { name: '2. soruyu seç' }))
    dialog = await add()
    expect(dialog).toHaveTextContent('alanınızdan 3 MB kullanır. Boş alanınız: 5 MB.')
    expect(dialog).toHaveTextContent('özel teması sorularla birlikte gelmez')
    await user.click(await within(dialog).findByRole('radio', { name: /Benim quizim/ }))
    expect(dialog).toHaveTextContent('alanınızdan 2 MB kullanır')
    expect(within(dialog).queryByLabelText('Yeni quizin adı')).toBeNull()
    await user.click(within(dialog).getByRole('radio', { name: /Yeni quiz/ }))
    const name = within(dialog).getByLabelText('Yeni quizin adı')
    expect(name).toHaveValue('Osmanlı')
    await user.clear(name)
    expect(within(dialog).getByRole('button', { name: 'Soruları ekle' })).toBeDisabled()
    await user.type(name, ' Seçtiklerim ')
    await user.click(within(dialog).getByRole('button', { name: 'Soruları ekle' }))
    await screen.findByRole('dialog', { name: 'Quizlerinize eklendi' })
    expect(calls.find((c) => c.path.endsWith('/copy'))?.body).toMatchObject({ question_ids: ['s1', 's3'], title: 'Seçtiklerim' })
  })

  it('tamamı kopyalanırken soru listesi, hedef ve ad gitmez', async () => {
    let diskFull = true
    const calls = preview({}, {
      'POST /explore/quizzes/q1/copy': () => {
        if (diskFull) throw new ApiError('storage_full', 507)
        return { quiz_id: 'yeni', question_count: 3, missing_media: 0, theme_reset: false }
      },
    })
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Quizlerime ekle' }))
    const submit = within(screen.getByRole('dialog')).getByRole('button', { name: 'Quizlerime ekle' })
    await user.click(submit)
    // Sunucunun diski doluyken kişinin kendi alanı dolmuş gibi yazılmaz.
    const alert = await within(screen.getByRole('dialog')).findByText(errors.storage_full)
    expect(alert).not.toHaveTextContent(errors.storage_quota)
    diskFull = false
    await user.click(submit)
    await screen.findByRole('dialog', { name: 'Quizlerinize eklendi' })
    expect(Object.keys(calls.find((c) => c.path.endsWith('/copy'))?.body as object)).toEqual(['request_id'])
  })

  it('sebep seçilmeden bildirilmez; boş not gönderilmez', async () => {
    const calls = preview({}, { 'POST /explore/quizzes/q1/reports': () => ({}) })
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Bildir' }))
    const dialog = screen.getByRole('dialog', { name: 'Quizi bildir' })
    expect(within(dialog).getByRole('button', { name: 'Bildir' })).toBeDisabled()
    await user.click(within(dialog).getByRole('radio', { name: 'Telif hakkı' }))
    await user.type(within(dialog).getByLabelText('Not (isteğe bağlı)'), '  ')
    await user.click(within(dialog).getByRole('button', { name: 'Bildir' }))
    expect(await screen.findByText('Bildiriminiz alındı.')).toBeInTheDocument()
    expect(calls.find((c) => c.path.endsWith('/reports'))?.body).toEqual({ reason: 'copyright' })
  })

  it('kişinin kendi quizi kopyalanamaz ve bildirilemez', async () => {
    preview({ mine: true })
    expect(await screen.findByRole('link', { name: 'Paylaşım ayarı' })).toHaveAttribute('href', '/studio/quizzes/q1/settings')
    expect(screen.queryByRole('button', { name: 'Quizlerime ekle' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Bildir' })).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('kaldırılmış quizde sayfa bunu söyler', async () => {
    mockApi({ 'GET /me': () => ME })
    renderStudio('/studio/explore/yok')
    expect(await screen.findByRole('heading', { name: 'Bu quiz artık Keşfet’te değil.' })).toBeInTheDocument()
  })

  it('demo sayfası Keşfet quiziyle seçili açılır', async () => {
    const calls = preview({}, {
      'GET /quizzes': () => ({ items: [], next_cursor: null, resume: null }),
      'GET /competitions': () => ({ items: [], next_cursor: null }),
      'POST /demo': () => {
        throw new ApiError('quiz_not_ready', 422)
      },
    })
    const user = userEvent.setup()
    await user.click(await screen.findByRole('link', { name: 'Demo olarak dene' }))
    await waitFor(() => {
      expect(screen.getByRole('combobox', { name: 'Neyi deneyeceksiniz?' })).toHaveValue('explore=q1')
    })
    await user.click(screen.getByRole('button', { name: 'Demoyu başlat' }))
    await screen.findByRole('alert')
    expect(calls.find((c) => c.path === '/demo')?.body).toEqual({ quiz_id: 'q1' })
    expect(screen.queryByRole('link', { name: 'Quizi düzenle' })).toBeNull()
  })
})
