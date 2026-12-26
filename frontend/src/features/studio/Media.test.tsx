import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import * as client from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { MediaAsset } from '@/api/types'

import { ME, makeMedia, mockApi, renderStudio } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), apiUpload: vi.fn(), apiDownload: vi.fn(), saveBlob: vi.fn() }
})

let items: MediaAsset[] = []

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
  items = [makeMedia('m1', 'image', 'Okul logosu'), makeMedia('m2', 'audio', null, { usage_count: 2 })]
})
afterEach(() => {
  clearSession('admin')
})

const user = (): ReturnType<typeof userEvent.setup> => userEvent.setup({ applyAccept: false })
const file = (name: string, type: string, size = 100): File => new File([new Uint8Array(size)], name, { type })

describe('Medya kütüphanesi', () => {
  it('listeyi önizlemeyle gösterir ve tür süzgeci kind sorgusunu gönderir', async () => {
    const calls = mockApi({ 'GET /me': () => ME, 'GET /media': () => ({ items, next_cursor: null }) })
    const u = user()
    renderStudio('/studio/media')
    const list = await screen.findByRole('list', { name: 'Kütüphane' })
    expect(within(list).getByText('Okul logosu')).toBeInTheDocument()
    expect(list.querySelector('img')).toHaveAttribute('src', items[0]?.url)
    expect(list.querySelector('audio')).not.toHaveAttribute('controls')
    expect(within(list).getAllByRole('button', { name: /^Çal: / })).not.toHaveLength(0)
    await u.selectOptions(screen.getByLabelText('Tür'), 'audio')
    await waitFor(() => {
      expect(calls.some((c) => c.path === '/media' && c.query?.kind === 'audio')).toBe(true)
    })
    expect(screen.getByRole('link', { name: 'Medya' })).toBeInTheDocument()
  })

  it('SVG ve bilinmeyen türü yüklemeden önce reddeder', async () => {
    mockApi({ 'GET /me': () => ME, 'GET /media': () => ({ items, next_cursor: null }) })
    const u = user()
    renderStudio('/studio/media')
    const input = await screen.findByLabelText<HTMLInputElement>('Dosya seç')
    await u.upload(input, file('logo.svg', 'image/svg+xml'))
    expect(await screen.findByText('Bu dosya türü desteklenmiyor.')).toBeInTheDocument()
    await u.upload(input, file('kapak.png', 'image/svg+xml'))
    expect(await screen.findByText('Bu dosya türü desteklenmiyor.')).toBeInTheDocument()
    expect(client.apiUpload).not.toHaveBeenCalled()
  })

  it('boyut sınırını aşan dosyayı reddeder (görsel > 5 MiB)', async () => {
    mockApi({ 'GET /me': () => ME, 'GET /media': () => ({ items, next_cursor: null }) })
    const u = user()
    renderStudio('/studio/media')
    const input = await screen.findByLabelText<HTMLInputElement>('Dosya seç')
    await u.upload(input, file('buyuk.png', 'image/png', 5 * 1024 * 1024 + 1))
    expect(await screen.findByText('Dosya çok büyük.')).toBeInTheDocument()
    expect(client.apiUpload).not.toHaveBeenCalled()
  })

  it('geçerli dosyayı etiketle yükler, listeyi tazeler ve çift gönderimi engeller', async () => {
    mockApi({ 'GET /me': () => ME, 'GET /media': () => ({ items, next_cursor: null }) })
    let resolve: (a: MediaAsset) => void = () => undefined
    vi.mocked(client.apiUpload).mockImplementation(() => new Promise<MediaAsset>((r) => { resolve = r }))
    const u = user()
    renderStudio('/studio/media')
    const input = await screen.findByLabelText<HTMLInputElement>('Dosya seç')
    await u.upload(input, file('ses.mp3', 'audio/mpeg'))
    await u.type(screen.getByLabelText('Etiket (isteğe bağlı)'), 'Giriş sesi')
    const btn = screen.getByRole('button', { name: 'Yükle' })
    await u.click(btn)
    await u.click(screen.getByRole('button', { name: 'Yükleniyor…' }))
    expect(client.apiUpload).toHaveBeenCalledTimes(1)
    const [path, form] = vi.mocked(client.apiUpload).mock.calls[0] ?? []
    expect(path).toBe('/media')
    expect(form?.get('label')).toBe('Giriş sesi')
    expect((form?.get('file') as File).name).toBe('ses.mp3')
    items = [makeMedia('m3', 'audio', 'Giriş sesi'), ...items]
    resolve(items[0] as MediaAsset)
    expect(await screen.findByText('Dosya yüklendi.')).toBeInTheDocument()
    expect(await screen.findByText('Giriş sesi')).toBeInTheDocument()
  })

  it.each([
    [415, 'unsupported_media_type', 'Bu dosya türü desteklenmiyor.'],
    [413, 'file_too_large', 'Dosya çok büyük.'],
    [400, 'image_too_large_dimensions', 'Görsel boyutları izin verilen sınırı aşıyor ya da çok küçük.'],
    [400, 'corrupt_file', 'Dosya bozuk ya da okunamıyor.'],
    [507, 'storage_full', 'Sunucuda yer azaldığı için şu anda yeni dosya eklenemiyor. Lütfen daha sonra yeniden deneyin.'],
    [409, 'storage_quota', 'Hesabınızın depolama alanı doldu. Medya kütüphanesinden kullanmadığınız dosyaları silip yeniden deneyin.'],
  ])('sunucu %i %s hatasını çevirir', async (status, code, text) => {
    mockApi({ 'GET /me': () => ME, 'GET /media': () => ({ items, next_cursor: null }) })
    vi.mocked(client.apiUpload).mockRejectedValue(new ApiError(code, status))
    const u = user()
    renderStudio('/studio/media')
    const input = await screen.findByLabelText<HTMLInputElement>('Dosya seç')
    await u.upload(input, file('a.png', 'image/png'))
    await u.click(screen.getByRole('button', { name: 'Yükle' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(text)
  })

  it('etiketi PATCH ile kaydeder', async () => {
    const calls = mockApi({
      'GET /me': () => ME,
      'GET /media': () => ({ items, next_cursor: null }),
      'PATCH /media/m1': () => makeMedia('m1', 'image', 'Yeni'),
    })
    const u = user()
    renderStudio('/studio/media')
    await u.click(await screen.findByRole('button', { name: 'Okul logosu için diğer eylemler' }))
    await u.click(screen.getByRole('menuitem', { name: 'Etiketi düzenle' }))
    const field = screen.getByLabelText('Etiket (isteğe bağlı)')
    await u.clear(field)
    await u.type(field, 'Yeni')
    await u.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ label: 'Yeni' })
    })
  })

  it('kullanımdaki dosyanın silinmesi 409 media_in_use ve kullanım sayısını gösterir', async () => {
    mockApi({
      'GET /me': () => ME,
      'GET /media': () => ({ items, next_cursor: null }),
      'DELETE /media/m2': () => {
        throw new ApiError('media_in_use', 409, null, { usage_count: 2 })
      },
    })
    const u = user()
    renderStudio('/studio/media')
    const row = (await screen.findByText('orijinal.mp3')).closest('li') as HTMLElement
    await u.click(within(row).getByRole('button', { name: 'orijinal.mp3 için diğer eylemler' }))
    await u.click(screen.getByRole('menuitem', { name: 'Sil' }))
    await u.click(screen.getByRole('menuitem', { name: 'Evet, sil' }))
    expect(await within(row).findByRole('alert')).toHaveTextContent('Bu dosya kullanımda (2 yerde)')
  })
})
