import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { MediaAsset, Question, StudioTheme } from '@/api/types'

import { COMP_ID, ME, accessDefaults, makeCompetition, makeMedia, makeQuestion, makeStage, makeTheme, mockApi, renderStudio, type Call } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), apiUpload: vi.fn() }
})

let themes: StudioTheme[]
let media: MediaAsset[]

function setup(extra: Record<string, (c: Call) => unknown> = {}): Call[] {
  return mockApi({
    'GET /me': () => ME,
    'GET /themes': () => themes,
    'GET /media': () => ({ items: media, next_cursor: null }),
    ...extra,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
  themes = [makeTheme('t1', 'Okul teması', { usage_count: 2 }), makeTheme('t2', 'Boş tema')]
  media = [makeMedia('img-1', 'image', 'Logo'), makeMedia('aud-1', 'audio', 'Gong'), makeMedia('aud-2', 'audio', 'Zil')]
})
afterEach(() => {
  clearSession('admin')
})

const hex = (name: string): HTMLInputElement => screen.getByLabelText<HTMLInputElement>(name, { selector: 'input[type="text"]' })

async function setHex(user: ReturnType<typeof userEvent.setup>, name: string, value: string): Promise<void> {
  const field = hex(name)
  await user.clear(field)
  await user.type(field, value)
}

describe('tema ekranı', () => {
  it('temaları listeler; gezinmede Temalar bağlantısı vardır', async () => {
    setup()
    renderStudio('/studio/themes')
    const list = await screen.findByRole('list', { name: 'Tema listesi' })
    expect(within(list).getByText('Okul teması')).toBeInTheDocument()
    expect(within(list).getByText(/2 yarışmada kullanılıyor/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Temalar' })).toBeInTheDocument()
  })

  it('hex doğrulaması: geçersiz değer kaydı engeller, POST atılmaz', async () => {
    const calls = setup()
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Yeni tema' }))
    await user.type(screen.getByLabelText(/Tema adı/), 'Deneme')
    await setHex(user, 'Zemin', '#12')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('#RRGGBB biçiminde yazın (örn. #1f2a44).')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    expect(screen.getByText('Rapor için altı rengi de geçerli #RRGGBB olarak girin.')).toBeInTheDocument()
  })

  it('geçerli tema küçük harfli renklerle POST edilir; canlı önizleme izole kalır', async () => {
    const calls = setup({ 'POST /themes': () => makeTheme('t9', 'Deneme') })
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Yeni tema' }))
    await user.type(screen.getByLabelText(/Tema adı/), 'Deneme')
    await setHex(user, 'Vurgu', '#AABBCC')
    // Önizleme kutusuna kapsamlı stil; global tema stili yok.
    expect(document.getElementById('theme-overrides')).toBeNull()
    const style = Array.from(document.querySelectorAll('style')).find((s) => s.textContent.includes('--c-accent-2:#aabbcc'))
    expect(style?.textContent).toMatch(/^\.tp-[A-Za-z0-9]+\{/)
    expect(style?.textContent).not.toContain(':root')
    await user.dblClick(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST')).toBe(true)
    })
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1)
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Deneme',
      colors: { background: '#fbf7ee', surface: '#f1ebdc', text: '#1f1a14', primary: '#b8431a', on_primary: '#fbf7ee', accent: '#aabbcc' },
      font_family: 'system',
      assets: {},
    })
  })

  it('düşük kontrast uyarı gösterir; öneri düzelt önce/sonra değeriyle uygulanır ve kullanıcı onaylar', async () => {
    const calls = setup()
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Yeni tema' }))
    await setHex(user, 'Metin', '#b0a898')
    expect(await screen.findByText(/Zorunlu kontrast eşiği sağlanmıyor/)).toBeInTheDocument()
    const apply = screen.getByRole('button', { name: /^Metin rengini #[0-9a-f]{6} yap$/ })
    // Önce/sonra değerleri görünür.
    const row = apply.closest('li') as HTMLElement
    expect(within(row).getByText('#b0a898')).toBeInTheDocument()
    // Öneri uygulanmadan hiçbir şey değişmez ve sunucu çağrılmaz.
    expect(hex('Metin').value).toBe('#b0a898')
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    await user.click(apply)
    expect(hex('Metin').value).not.toBe('#b0a898')
    expect(screen.queryByText(/Zorunlu kontrast eşiği sağlanmıyor/)).not.toBeInTheDocument()
  })

  it('sunucu 400 theme_contrast_too_low details okunur biçimde gösterilir', async () => {
    setup({
      'POST /themes': () => {
        throw new ApiError('theme_contrast_too_low', 400, null, { details: [{ rule: 'S1', pair: ['text', 'background'], ratio: 3.21, min: 4.5 }] })
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Yeni tema' }))
    await user.type(screen.getByLabelText(/Tema adı/), 'X')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('Tema renkleri yeterli kontrastı sağlamıyor.')).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Sunucunun reddettiği kontrast eşikleri' })
    expect(list).toHaveTextContent('S1 · Metin / Zemin: 3.21 : 1 (en az 4.5)')
  })

  it('theme_name_taken çevrilir', async () => {
    setup({
      'POST /themes': () => {
        throw new ApiError('theme_name_taken', 409)
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Yeni tema' }))
    await user.type(screen.getByLabelText(/Tema adı/), 'X')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('Bu tema adı zaten kullanılıyor.')).toBeInTheDocument()
  })

  it('düzenleme PATCH ile tam gövde gönderir; logo ve ses yuvası medya seçiciyle atanır', async () => {
    themes = [makeTheme('t1', 'Okul teması', { assets: { sound_join: { media_id: 'aud-2', url: media[2]?.url ?? '' } } })]
    const calls = setup({ 'PATCH /themes/t1': () => themes[0] })
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Düzenle: Okul teması' }))
    await user.click(screen.getByRole('button', { name: 'Seç: Logo' }))
    await user.click(await screen.findByRole('button', { name: 'Dosyayı seç: Logo' }))
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PATCH')).toBe(true)
    })
    const body = calls.find((c) => c.method === 'PATCH')?.body as { assets: Record<string, string>; name: string }
    expect(body.name).toBe('Okul teması')
    expect(body.assets).toEqual({ sound_join: 'aud-2', logo: 'img-1' })
  })

  it('kullanımdaki tema silinemez: 409 theme_in_use ve kullanım sayısı gösterilir', async () => {
    setup({
      'DELETE /themes/t1': () => {
        throw new ApiError('theme_in_use', 409, null, { usage_count: 2 })
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    const item = (await screen.findByText('Okul teması')).closest('li') as HTMLElement
    await user.click(within(item).getByRole('button', { name: 'Sil' }))
    await user.click(within(item).getByRole('button', { name: 'Evet, sil' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu tema 2 yarışmada kullanılıyor')
  })
})

describe('yarışma ayarlarında tema seçimi', () => {
  const URL = `/studio/competitions/${COMP_ID}`
  const comp = (): Record<string, (c: Call) => unknown> => ({
    [`GET /competitions/${COMP_ID}`]: () => makeCompetition({ theme_id: 't1' }),
    [`GET /competitions/${COMP_ID}/readiness`]: () => ({ ready: true, problems: [], warnings: [] }),
    [`GET /competitions/${COMP_ID}/results`]: () => ({ stages: [] }),
    ...accessDefaults(),
  })

  it('seçili tema gösterilir; yalnız değişince theme_id gönderilir, varsayılana dönüş null yollar', async () => {
    const calls = setup({
      ...comp(),
      [`PATCH /competitions/${COMP_ID}`]: (c) => makeCompetition({ theme_id: (c.body as { theme_id?: string | null }).theme_id ?? 't1' }),
    })
    const user = userEvent.setup()
    renderStudio(URL)
    const select = await screen.findByLabelText<HTMLSelectElement>('Tema')
    await waitFor(() => {
      expect(within(select).getByRole('option', { name: 'Okul teması' })).toBeInTheDocument()
    })
    expect(select.value).toBe('t1')
    // Değişiklik yok: gövdede theme_id yok.
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await screen.findByText('Kaydedildi.')
    expect(calls.filter((c) => c.method === 'PATCH')[0]?.body).not.toHaveProperty('theme_id')
    await user.selectOptions(select, '')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(2)
    })
    expect(calls.filter((c) => c.method === 'PATCH')[1]?.body).toHaveProperty('theme_id', null)
  })

  it('başka temaya geçiş theme_id ile gönderilir (aynı tema birden çok yarışmada seçilebilir)', async () => {
    const calls = setup({ ...comp(), [`PATCH /competitions/${COMP_ID}`]: () => makeCompetition({ theme_id: 't2' }) })
    const user = userEvent.setup()
    renderStudio(URL)
    const select = await screen.findByLabelText('Tema')
    await waitFor(() => {
      expect(within(select).getByRole('option', { name: 'Boş tema' })).toBeInTheDocument()
    })
    await user.selectOptions(select, 't2')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PATCH')).toBe(true)
    })
    expect(calls.find((c) => c.method === 'PATCH')?.body).toHaveProperty('theme_id', 't2')
  })
})

describe('soru editöründe ses ve görsel', () => {
  const URL = `/studio/competitions/${COMP_ID}/questions?stage=stage-1`
  let questions: Question[]

  it('şık sesi kaldırılır, soru sesi ve görseli eklenir; PUT yük gövdesi kimlikleri taşır', async () => {
    questions = [makeQuestion('q1', 'Soru')]
    const calls = setup({
      [`GET /competitions/${COMP_ID}`]: () => makeCompetition(),
      [`GET /competitions/${COMP_ID}/stages`]: () => [makeStage('stage-1', 'Eleme')],
      'GET /stages/stage-1/questions': () => questions,
      'PUT /questions/q1': () => questions[0],
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: '1. soruyu düzenle' }))
    // Mevcut şık sesi önizlenir (denetimli oynatıcı); play/host'a ses yolu yok, yalnız stüdyo.
    const optB = screen.getByRole('group', { name: 'B şıkkının sesi' })
    await waitFor(() => {
      expect(optB.querySelector('audio[controls]')).not.toBeNull()
    })
    await user.click(within(optB).getByRole('button', { name: 'Kaldır: B şıkkının sesi' }))
    expect(within(optB).getByText('Seçilmedi.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Seç: Soru sesi' }))
    await user.click(await screen.findByRole('button', { name: 'Dosyayı seç: Zil' }))
    await user.click(screen.getByRole('button', { name: 'Seç: Soru görseli' }))
    await user.click(await screen.findByRole('button', { name: 'Dosyayı seç: Logo' }))
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT')).toBe(true)
    })
    const body = calls.find((c) => c.method === 'PUT')?.body as { audio_asset_id: string; image_asset_id: string; options: { audio_asset_id: string | null }[] }
    expect(body.audio_asset_id).toBe('aud-2')
    expect(body.image_asset_id).toBe('img-1')
    expect(body.options.map((o) => o.audio_asset_id)).toEqual([null, null])
  })

  it('soru sesi kaldırılınca null gönderilir', async () => {
    questions = [makeQuestion('q1', 'Soru', { audio_asset_id: 'aud-1' })]
    const calls = setup({
      [`GET /competitions/${COMP_ID}`]: () => makeCompetition(),
      [`GET /competitions/${COMP_ID}/stages`]: () => [makeStage('stage-1', 'Eleme')],
      'GET /stages/stage-1/questions': () => questions,
      'PUT /questions/q1': () => questions[0],
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: '1. soruyu düzenle' }))
    await user.click(screen.getByRole('button', { name: 'Kaldır: Soru sesi' }))
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT')).toBe(true)
    })
    const body = calls.find((c) => c.method === 'PUT')?.body as { audio_asset_id: string | null; options: { audio_asset_id: string | null }[] }
    expect(body.audio_asset_id).toBeNull()
    // Dokunulmayan şık sesi geri gönderilir (gönder-geri).
    expect(body.options[1]?.audio_asset_id).toBe('aud-1')
  })
})
