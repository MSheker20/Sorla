import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { MediaAsset, StudioTheme } from '@/api/types'

import { ME, QUIZ_ID, makeListItem, makeMedia, makeQuiz, makeTheme, mockApi, renderStudio, type Call } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), apiUpload: vi.fn() }
})

let themes: StudioTheme[]
const PACK_SLOTS = ['join', 'question', 'start', 'tick', 'tick_end', 'lock', 'answer', 'correct', 'wrong', 'board', 'stage', 'final', 'offline']
const PACK_ASSETS = Object.fromEntries(PACK_SLOTS.map((s) => [`sound_${s}`, { media_id: `sys-${s}`, url: `/uploads/aa/sys-${s}.mp3` }]))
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

const tab = async (user: ReturnType<typeof userEvent.setup>, name: string): Promise<void> => {
  await user.click(await screen.findByRole('tab', { name }))
}

async function setHex(user: ReturnType<typeof userEvent.setup>, name: string, value: string): Promise<void> {
  const field = hex(name)
  await user.clear(field)
  await user.type(field, value)
}

describe('tema ekranı', () => {
  it('galeri: Temalarım, Sorla ve kurulu güçlü temalar; ses paketi temaları görünmez', async () => {
    themes = [
      makeTheme('t1', 'Okul teması', { usage_count: 2 }),
      makeTheme('s1', 'Sorla Egzotik', { system: true, assets: PACK_ASSETS }),
      makeTheme('s2', 'Sorla Uzay', { system: true, style: 'space' }),
      makeTheme('s3', 'Sorla Minimal', { system: true, style: 'minimal' }),
    ]
    setup()
    renderStudio('/studio/themes')
    const mine = await screen.findByRole('list', { name: 'Temalarım' })
    expect(within(mine).getByText(/Sorla, Kâğıt · 2 yerde kullanılıyor/)).toBeInTheDocument()
    const ready = screen.getByRole('list', { name: 'Hazır temalar' })
    expect(within(ready).getAllByRole('button', { name: /: tanıtımı aç$/ }).map((x) => x.getAttribute('aria-label'))).toEqual([
      'Sorla: tanıtımı aç',
      'Minimal: tanıtımı aç',
      'Uzay: tanıtımı aç',
    ])
    expect(screen.queryByText('Sorla Egzotik')).toBeNull()
    expect(screen.getByRole('link', { name: 'Temalar' })).toBeInTheDocument()
  })

  it('kendi teması olmayana ne yapacağı söylenir', async () => {
    themes = []
    setup()
    renderStudio('/studio/themes')
    expect(await screen.findByText(/Henüz kendi temanız yok/)).toBeInTheDocument()
  })

  it('Sorla kartında seçilen renk tanıtıma, oradan düzenleyiciye geçer ve kaydedilir', async () => {
    const calls = setup({ 'POST /themes': () => makeTheme('t9', 'Koyu') })
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Defter' }))
    await user.click(screen.getByRole('button', { name: 'Sorla: tanıtımı aç' }))
    const dialog = screen.getByRole('dialog', { name: 'Sorla' })
    expect(within(dialog).getByText('Renk: Defter')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Mürekkep' }))
    await user.click(within(dialog).getByRole('button', { name: 'Özelleştir' }))
    await user.type(await screen.findByLabelText(/Tema adı/), 'Koyu')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
        name: 'Koyu',
        colors: { background: '#14110d', surface: '#221d17', text: '#f3ecdc', primary: '#e0894f', on_primary: '#14110d', accent: '#e0894f' },
        font_family: 'system', style: 'stamp',
        assets: {},
      })
    })
  })

  it('güçlü temaya logo eklenince yalnız ad, stil ve görseller gönderilir', async () => {
    themes = [makeTheme('s2', 'Sorla Uzay', { system: true, style: 'space', assets: PACK_ASSETS })]
    const calls = setup({ 'POST /themes': () => makeTheme('t9', 'Bilim', { style: 'space' }) })
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Uzay: tanıtımı aç' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Uzay' })).getByRole('button', { name: 'Logo ekle' }))
    await user.type(await screen.findByLabelText(/Tema adı/), 'Bilim')
    await user.click(screen.getByRole('button', { name: 'Seç: Logo' }))
    await user.click(await screen.findByRole('button', { name: 'Dosyayı seç: Logo' }))
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Bilim', style: 'space', assets: { logo: 'img-1' } })
    })
  })

  it('Çoğalt kopyayı hemen oluşturur; ad doluysa numara alır', async () => {
    themes = [makeTheme('t1', 'Okul'), makeTheme('t2', 'Okul (kopya)')]
    const calls = setup({ 'POST /themes': () => makeTheme('t9', 'Okul (kopya) 2') })
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Çoğalt: Okul' }))
    expect(await screen.findByText('“Okul (kopya) 2” oluşturuldu.')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ name: 'Okul (kopya) 2', style: 'stamp' })
  })

  it('hex doğrulaması: geçersiz değer kaydı engeller, POST atılmaz', async () => {
    const calls = setup()
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('link', { name: 'Yeni tema' }))
    await user.type(await screen.findByLabelText(/Tema adı/), 'Deneme')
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
    await user.click(await screen.findByRole('link', { name: 'Yeni tema' }))
    await user.type(await screen.findByLabelText(/Tema adı/), 'Deneme')
    await setHex(user, 'Vurgu', '#AABBCC')
    // Önizleme kendi çerçevesindedir; stüdyonun görünümü değişmez.
    expect(document.getElementById('theme-overrides')).toBeNull()
    await user.dblClick(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST')).toBe(true)
    })
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1)
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Deneme',
      colors: { background: '#fbf7ee', surface: '#f1ebdc', text: '#1f1a14', primary: '#b8431a', on_primary: '#fbf7ee', accent: '#aabbcc' },
      font_family: 'system', style: 'stamp',
      assets: {},
    })
  })

  it('bilinmeyen stil Sorla olarak açılır; değiştirmeden kaydetmek veriyi aynen gönderir', async () => {
    const strongPack = makeTheme('s9', 'Sorla Uzay', { system: true, style: 'space', assets: PACK_ASSETS })
    themes = [strongPack, makeTheme('t1', 'Okul teması', { style: 'gelecek', font_family: 'lora', assets: PACK_ASSETS })]
    const calls = setup({ 'PATCH /themes/t1': () => themes[1] })
    const user = userEvent.setup()
    renderStudio('/studio/themes/t1')
    await tab(user, 'Ses')
    // Güçlü temanın sesleri paket olarak sunulmaz ama eskiden seçilmişse korunur.
    expect(screen.getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual(['Damga', 'Özel'])
    expect(screen.getByRole('radio', { name: 'Özel' })).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
        name: 'Okul teması',
        colors: themes[1]?.colors,
        font_family: 'lora',
        style: 'stamp',
        assets: Object.fromEntries(PACK_SLOTS.map((x) => [`sound_${x}`, `sys-${x}`])),
      })
    })
    expect(await screen.findByRole('heading', { name: 'Temalar' })).toBeInTheDocument()
  })

  it('güçlü temada sekme yoktur; yalnız logo ve kapak görseli', async () => {
    themes = [makeTheme('t1', 'Bilim', { style: 'space' })]
    setup()
    renderStudio('/studio/themes/t1')
    expect(await screen.findByRole('group', { name: 'Kapak görseli' })).toBeInTheDocument()
    expect(screen.queryByRole('tab')).toBeNull()
    expect(screen.queryByLabelText('Ana renk')).toBeNull()
  })

  it('hatalı alan başka sekmedeyse o sekme işaretlenir, açılır ve alan odaklanır', async () => {
    const calls = setup()
    const user = userEvent.setup()
    renderStudio('/studio/themes/t1')
    await user.click(await screen.findByRole('button', { name: 'Mürekkep' }))
    expect(hex('Zemin').value).toBe('#14110d')
    await setHex(user, 'Zemin', '#12')
    await tab(user, 'Yazı')
    await user.click(screen.getByRole('radio', { name: 'Özel yazı tipi (WOFF2)' }))
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(screen.getByRole('tab', { name: /Renk.*düzeltilecek alan var/ })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: /Yazı.*düzeltilecek alan var/ })).toBeInTheDocument()
    await waitFor(() => {
      expect(hex('Zemin')).toHaveFocus()
    })
    expect(hex('Zemin').closest('details')).toHaveAttribute('open')
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false)
  })

  it('kaydedilmemiş değişiklikle geri dönmek sorar; olmayan ya da sistem teması açılmaz', async () => {
    themes = [makeTheme('s1', 'Sorla Sade', { system: true }), makeTheme('t1', 'Okul teması')]
    setup()
    const user = userEvent.setup()
    const { router } = renderStudio('/studio/themes/t1')
    await user.type(await screen.findByLabelText(/Tema adı/), '!')
    await user.click(screen.getByRole('link', { name: 'Temalara dön' }))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await user.click(within(screen.getByRole('alertdialog')).getAllByRole('button')[0] as HTMLElement)
    expect(await screen.findByRole('heading', { name: 'Temalar' })).toBeInTheDocument()
    await router.navigate('/studio/themes/s1')
    expect(await screen.findByText('Aradığınız sayfa ya da kayıt bulunamadı.')).toBeInTheDocument()
  })

  it('düşük kontrast uyarı gösterir; öneri düzelt önce/sonra değeriyle uygulanır ve kullanıcı onaylar', async () => {
    const calls = setup()
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('link', { name: 'Yeni tema' }))
    await screen.findByLabelText(/Tema adı/)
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
    await user.click(await screen.findByRole('link', { name: 'Yeni tema' }))
    await user.type(await screen.findByLabelText(/Tema adı/), 'X')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('Tema renkleri yeterli kontrastı sağlamıyor.')).toBeInTheDocument()
    const list = screen.getByRole('list', { name: 'Kabul edilmeyen kontrast eşikleri' })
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
    await user.click(await screen.findByRole('link', { name: 'Yeni tema' }))
    await user.type(await screen.findByLabelText(/Tema adı/), 'X')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('Bu tema adı zaten kullanılıyor.')).toBeInTheDocument()
  })

  it('düzenleme PATCH ile tam gövde gönderir; logo ve ses yuvası medya seçiciyle atanır', async () => {
    themes = [makeTheme('t1', 'Okul teması', { assets: { sound_join: { media_id: 'aud-2', url: media[2]?.url ?? '' } } })]
    const calls = setup({ 'PATCH /themes/t1': () => themes[0] })
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Düzenle: Okul teması' }))
    await tab(user, 'Görseller')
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

  it('ses paketi doğrudan seçilir: özel yuvalar "Özel" görünür; Sorla Sade 13 yuvayı doldurur, logo korunur', async () => {
    themes = [
      makeTheme('s1', 'Sorla Sade', { system: true, assets: PACK_ASSETS }),
      makeTheme('s2', 'Klasik', { system: true }),
      makeTheme('t1', 'Okul teması', {
        assets: { logo: { media_id: 'img-1', url: media[0]?.url ?? '' }, sound_join: { media_id: 'aud-2', url: media[2]?.url ?? '' } },
      }),
    ]
    const calls = setup({ 'PATCH /themes/t1': () => themes[2] })
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Düzenle: Okul teması' }))
    await tab(user, 'Ses')
    const group = screen.getByRole('group', { name: 'Ses paketi' })
    const sade = await within(group).findByRole('radio', { name: 'Sade' })
    expect(within(group).getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual([
      'Damga',
      'Sade',
      'Özel',
    ])
    expect(within(group).getByRole('radio', { name: 'Özel' })).toBeChecked()
    await user.click(sade)
    expect(sade).toBeChecked()
    expect(within(group).queryByRole('radio', { name: /Özel/ })).toBeNull()
    expect(screen.getAllByText('Sorla ses paketi', { selector: 'span' })).toHaveLength(13)
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PATCH')).toBe(true)
    })
    const body = calls.find((c) => c.method === 'PATCH')?.body as { assets: Record<string, string> }
    expect(body.assets).toEqual({ logo: 'img-1', ...Object.fromEntries(PACK_SLOTS.map((s) => [`sound_${s}`, `sys-${s}`])) })
  })

  it('paketli temada Damga seçilince ses yuvaları boşalır (yerleşik sentez)', async () => {
    themes = [
      makeTheme('s1', 'Sorla Egzotik', { system: true, assets: PACK_ASSETS }),
      makeTheme('t1', 'Okul teması', { assets: PACK_ASSETS }),
    ]
    const calls = setup({ 'PATCH /themes/t1': () => themes[1] })
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Düzenle: Okul teması' }))
    await tab(user, 'Ses')
    const group = screen.getByRole('group', { name: 'Ses paketi' })
    expect(await within(group).findByRole('radio', { name: 'Egzotik' })).toBeChecked()
    await user.click(within(group).getByRole('radio', { name: 'Damga' }))
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PATCH')).toBe(true)
    })
    expect((calls.find((c) => c.method === 'PATCH')?.body as { assets: Record<string, string> }).assets).toEqual({})
  })

  it('paket dinlenince üç örnek ses çalar, seçim değişmez; ikinci basış durdurur', async () => {
    themes = [makeTheme('s1', 'Sorla Egzotik', { system: true, assets: PACK_ASSETS }), makeTheme('t1', 'Okul teması')]
    setup()
    const played: string[] = []
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push(this.src)
      return Promise.resolve()
    })
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
    const user = userEvent.setup()
    renderStudio('/studio/themes/t1')
    await tab(user, 'Ses')
    await user.click(await screen.findByRole('button', { name: 'Egzotik dinle' }))
    await waitFor(() => {
      expect(played.at(-1)).toMatch(/sys-question\.mp3$/)
    })
    await user.click(screen.getByRole('button', { name: 'Egzotik önizlemesini durdur' }))
    expect(pause).toHaveBeenCalled()
    expect(screen.getByRole('radio', { name: 'Damga' })).toBeChecked()
    expect(screen.getAllByRole('button', { name: /^Ses: .* dinle$/ })).toHaveLength(13)
    play.mockRestore()
    pause.mockRestore()
  })

  it('seçili görsel için Kırp ve şekil diyaloğu açılır; yuvarlak şekil oranı 1:1 kilitler', async () => {
    setup()
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Düzenle: Okul teması' }))
    await tab(user, 'Görseller')
    await user.click(screen.getByRole('button', { name: 'Seç: Logo' }))
    await user.click(await screen.findByRole('button', { name: 'Dosyayı seç: Logo' }))
    await user.click(screen.getByRole('button', { name: 'Kırp ve şekil: Logo' }))
    const dialog = screen.getByRole('dialog', { name: 'Kırp ve şekil seç' })
    expect(within(dialog).getByRole('radio', { name: 'Yuvarlak' })).toBeChecked()
    expect(within(dialog).getByRole('radio', { name: '16:9' })).toBeDisabled()
    await user.click(within(dialog).getByRole('radio', { name: 'Yumuşak köşeli' }))
    expect(within(dialog).getByRole('radio', { name: '16:9' })).toBeEnabled()
    await user.click(within(dialog).getByRole('button', { name: 'Vazgeç' }))
    expect(screen.queryByRole('dialog', { name: 'Kırp ve şekil seç' })).toBeNull()
  })

  it('kullanımdaki tema silinmez: sebebi söylenir, sunucuya istek gitmez', async () => {
    const calls = setup()
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Sil: Okul teması' }))
    expect(await screen.findByText(/Bu tema 2 yerde kullanılıyor/)).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  })

  it('silerken sunucu "kullanımda" derse (409) sayı gösterilir', async () => {
    setup({
      'DELETE /themes/t2': () => {
        throw new ApiError('theme_in_use', 409, null, { usage_count: 1 })
      },
    })
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Sil: Boş tema' }))
    await user.click(screen.getByRole('button', { name: 'Evet, sil' }))
    expect(await screen.findByText(/Bu tema 1 yerde kullanılıyor/)).toBeInTheDocument()
  })
})

describe('quiz ayarlarında tema seçimi', () => {
  const URL = `/studio/quizzes/${QUIZ_ID}/settings`
  const quizApi = (): Record<string, (c: Call) => unknown> => ({
    [`GET /quizzes/${QUIZ_ID}`]: () => makeQuiz({ theme_id: 't1' }),
  })

  const field = (): Promise<HTMLElement> => screen.findByRole('group', { name: 'Tema' })
  const save = async (user: ReturnType<typeof userEvent.setup>, calls: Call[], path = `/quizzes/${QUIZ_ID}`): Promise<unknown> => {
    // Quiz ayarı kendiliğinden kaydedilir; yarışmada Kaydet düğmesi vardır.
    const button = screen.queryByRole('button', { name: 'Kaydet' })
    if (button !== null) await user.click(button)
    await waitFor(
      () => {
        expect(calls.some((c) => c.method === 'PATCH')).toBe(true)
      },
      { timeout: 3000 },
    )
    return calls.find((c) => c.method === 'PATCH' && c.path === path)?.body
  }
  const openPicker = async (user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> => {
    const button = within(await field()).getByRole('button', { name: 'Temayı değiştir' })
    await waitFor(() => {
      expect(button).toBeEnabled()
    })
    await user.click(button)
    return screen.getByRole('dialog', { name: 'Tema seç' })
  }

  it('seçili tema görünür; Sorla (Kâğıt) seçilince theme_id: null yollar', async () => {
    const calls = setup({ ...quizApi(), [`PATCH /quizzes/${QUIZ_ID}`]: () => makeQuiz() })
    const user = userEvent.setup()
    renderStudio(URL)
    expect(await within(await field()).findByText('Okul teması')).toBeInTheDocument()
    const dialog = await openPicker(user)
    expect(within(dialog).getByRole('button', { name: 'Okul teması: seç' })).toHaveAttribute('aria-current', 'true')
    await user.click(within(dialog).getByRole('button', { name: 'Sorla: seç' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(within(await field()).getByText('Sorla')).toBeInTheDocument()
    expect(await save(user, calls)).toHaveProperty('theme_id', null)
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('hesabın teması ve güçlü tema kimliğiyle seçilir; Vazgeç seçimi değiştirmez', async () => {
    themes.push(makeTheme('s2', 'Sorla Uzay', { system: true, style: 'space' }))
    const calls = setup({ ...quizApi(), [`PATCH /quizzes/${QUIZ_ID}`]: () => makeQuiz({ theme_id: 's2' }) })
    const user = userEvent.setup()
    renderStudio(URL)
    let dialog = await openPicker(user)
    await user.click(within(dialog).getByRole('button', { name: 'Vazgeç' }))
    expect(within(await field()).getByText('Okul teması')).toBeInTheDocument()
    dialog = await openPicker(user)
    await user.click(within(dialog).getByRole('button', { name: 'Uzay: seç' }))
    expect(await within(await field()).findByText('Uzay')).toBeInTheDocument()
    expect(await save(user, calls)).toHaveProperty('theme_id', 's2')
  })

  it('Sorla’nın başka rengi "Temalarım"a kaydolur; aynısı varsa yenisi açılmaz', async () => {
    const ink = { background: '#14110d', surface: '#221d17', text: '#f3ecdc', primary: '#e0894f', on_primary: '#14110d', accent: '#e0894f' }
    // Adı dolu ama görünümü başka: numaralı ad alır.
    themes.push(makeTheme('t3', 'Sorla Mürekkep'))
    const calls = setup({
      ...quizApi(),
      'POST /themes': (c) => {
        const saved = makeTheme('t9', (c.body as { name: string }).name, { colors: ink })
        themes.push(saved)
        return saved
      },
    })
    const user = userEvent.setup()
    renderStudio(URL)
    for (let i = 0; i < 2; i += 1) {
      const dialog = await openPicker(user)
      await user.click(within(dialog).getByRole('button', { name: 'Mürekkep' }))
      await user.click(within(dialog).getByRole('button', { name: 'Sorla: seç' }))
      expect(await within(await field()).findByText('Sorla Mürekkep 2')).toBeInTheDocument()
    }
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body)).toEqual([
      { name: 'Sorla Mürekkep 2', colors: ink, font_family: 'system', style: 'stamp', assets: {} },
    ])
  })

  it('eski hazır tema adıyla ve notuyla görünür, galeride yoktur', async () => {
    themes.push(makeTheme('s1', 'Sorla Sade', { system: true, assets: PACK_ASSETS }))
    setup({ [`GET /quizzes/${QUIZ_ID}`]: () => makeQuiz({ theme_id: 's1' }) })
    const user = userEvent.setup()
    renderStudio(URL)
    expect(await within(await field()).findByText('Sorla Sade')).toBeInTheDocument()
    expect(within(await field()).getByText(/Eski hazır tema/)).toBeInTheDocument()
    expect(within(await openPicker(user)).queryByText('Sorla Sade')).toBeNull()
  })

  it('tanıtımdan "Quiz’de kullan": bütün sayfalar listelenir, yarışmaya da uygulanır', async () => {
    const calls = setup({
      'GET /quizzes': (c) =>
        c.query?.cursor === 'x' ? { items: [makeListItem('q2', 'İkinci sayfa')], next_cursor: null } : { items: [makeListItem('q1', 'Fen')], next_cursor: 'x' },
      'GET /competitions': () => ({
        items: [{ id: 'c1', title: { tr: 'Bahar Kupası' }, cover_url: null, stage_count: 2, last_played_at: null, open_game_id: null, updated_at: '2026-11-30T10:00:00Z' }],
        next_cursor: null,
      }),
      'PATCH /competitions/c1': () => ({}),
    })
    const user = userEvent.setup()
    renderStudio('/studio/themes')
    await user.click(await screen.findByRole('button', { name: 'Okul teması: tanıtımı aç' }))
    await user.click(screen.getByRole('button', { name: 'Quiz’de kullan' }))
    expect(await screen.findByRole('radio', { name: /İkinci sayfa/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Temayı uygula' })).toBeDisabled()
    expect(screen.getByText(/Açılmış oyunlar değişmez/)).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /Bahar Kupası/ }))
    await user.click(screen.getByRole('button', { name: 'Temayı uygula' }))
    expect(await screen.findByText('“Bahar Kupası” artık Okul teması temasını kullanıyor.')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ path: '/competitions/c1', body: { theme_id: 't1' } })
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
