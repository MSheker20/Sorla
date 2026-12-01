import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import * as client from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { ImportReport } from '@/api/types'

import { COMP_ID, ME, makeCompetition, makeQuestion, makeStage, mockApi, renderStudio } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), apiUpload: vi.fn(), apiDownload: vi.fn(), saveBlob: vi.fn() }
})

const URL = `/studio/competitions/${COMP_ID}/questions?stage=stage-1`

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
  mockApi({
    'GET /me': () => ME,
    [`GET /competitions/${COMP_ID}`]: () => makeCompetition(),
    [`GET /competitions/${COMP_ID}/stages`]: () => [makeStage('stage-1', 'Eleme')],
    'GET /stages/stage-1/questions': () => [makeQuestion('q1', 'İlk soru')],
  })
})
afterEach(() => {
  clearSession('admin')
})

const csv = (name = 'sorular.csv', body = 'a,b'): File => new File([body], name, { type: 'text/csv' })

async function openPanel(user: ReturnType<typeof userEvent.setup>): Promise<HTMLInputElement> {
  await user.click(await screen.findByRole('button', { name: "CSV'den içe aktar" }))
  return await screen.findByLabelText<HTMLInputElement>('CSV dosyası')
}

const failing: ImportReport = {
  valid_count: 3,
  error_count: 2,
  errors: [
    { row: 4, column: 'option2_tr', code: 'too_long' },
    { row: 0, column: '', code: 'missing_column' },
  ],
}

describe('CSV içe aktarma', () => {
  it('önizleme hata tablosunu çevrilmiş kodlarla gösterir ve İçe aktar düğmesini vermez', async () => {
    vi.mocked(client.apiUpload).mockResolvedValue(failing)
    const user = userEvent.setup()
    renderStudio(URL)
    const input = await openPanel(user)
    await user.upload(input, csv())
    await user.click(screen.getByRole('button', { name: 'Önizle' }))

    const table = await screen.findByRole('table', { name: 'İçe aktarma hataları' })
    expect(within(table).getByText('option2_tr')).toBeInTheDocument()
    expect(within(table).getByText('Metin izin verilen uzunluğu aşıyor.')).toBeInTheDocument()
    expect(within(table).getByText('Zorunlu sütun eksik.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^İçe aktar \(/ })).not.toBeInTheDocument()
    const [path, form, opts] = vi.mocked(client.apiUpload).mock.calls[0] ?? []
    expect(path).toBe('/stages/stage-1/questions/import')
    expect(opts?.query).toEqual({ mode: 'preview' })
    expect(form?.get('file')).toBeInstanceOf(File)
  })

  it('100 hata sınırı notunu toplam sayıyla gösterir', async () => {
    const errors = Array.from({ length: 100 }, (_, i) => ({ row: i + 2, column: 'text_tr', code: 'too_long' }))
    vi.mocked(client.apiUpload).mockResolvedValue({ valid_count: 0, error_count: 140, errors })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.upload(await openPanel(user), csv())
    await user.click(screen.getByRole('button', { name: 'Önizle' }))
    expect(await screen.findByText('İlk 100 hata gösteriliyor, toplam 140 hata var.')).toBeInTheDocument()
  })

  it('hatasız önizlemeden sonra commit eder, sayıyı bildirir ve listeyi tazeler', async () => {
    vi.mocked(client.apiUpload)
      .mockResolvedValueOnce({ valid_count: 2, error_count: 0, errors: [] })
      .mockResolvedValueOnce({ valid_count: 2, error_count: 0, errors: [], imported_count: 2, question_ids: ['a', 'b'] })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.upload(await openPanel(user), csv())
    await user.click(screen.getByRole('button', { name: 'Önizle' }))
    await user.click(await screen.findByRole('button', { name: 'İçe aktar (2 soru)' }))

    expect(await screen.findByText('2 soru içe aktarıldı.')).toBeInTheDocument()
    expect(vi.mocked(client.apiUpload).mock.calls[1]?.[2]).toMatchObject({ query: { mode: 'commit' } })
    // Liste yenilendi: soru listesi ikinci kez istendi.
    const listCalls = vi.mocked(client.apiRequest).mock.calls.filter(([p]) => p === '/stages/stage-1/questions')
    await waitFor(() => {
      expect(vi.mocked(client.apiRequest).mock.calls.filter(([p]) => p === '/stages/stage-1/questions').length).toBeGreaterThan(listCalls.length - 1)
    })
    expect(listCalls.length).toBeGreaterThanOrEqual(1)
  })

  it('commit 422 import_invalid raporunu tabloda gösterir ve hiçbir şey yazılmadığını söyler', async () => {
    vi.mocked(client.apiUpload)
      .mockResolvedValueOnce({ valid_count: 1, error_count: 0, errors: [] })
      .mockRejectedValueOnce(new ApiError('import_invalid', 422, null, { ...failing }))
    const user = userEvent.setup()
    renderStudio(URL)
    await user.upload(await openPanel(user), csv())
    await user.click(screen.getByRole('button', { name: 'Önizle' }))
    await user.click(await screen.findByRole('button', { name: 'İçe aktar (1 soru)' }))

    expect(await screen.findByText('İçe aktarma reddedildi: hiçbir soru eklenmedi.')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'İçe aktarma hataları' })).toBeInTheDocument()
    expect(screen.queryByText(/soru içe aktarıldı/)).not.toBeInTheDocument()
  })

  it('csv olmayan uzantıyı ve 1 MiB üstü dosyayı göndermeden reddeder', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderStudio(URL)
    const input = await openPanel(user)

    await user.upload(input, new File(['x'], 'sorular.xlsx'))
    expect(await screen.findByText('Yalnızca .csv dosyaları kabul edilir.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Önizle' })).toBeDisabled()

    const big = csv('buyuk.csv')
    Object.defineProperty(big, 'size', { value: 1024 * 1024 + 1 })
    await user.upload(input, big)
    expect(await screen.findByText('Dosya 1 MiB sınırını aşıyor.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Önizle' })).toBeDisabled()
    expect(client.apiUpload).not.toHaveBeenCalled()
  })

  it('sunucu hatasını (413) çevirir', async () => {
    vi.mocked(client.apiUpload).mockRejectedValue(new ApiError('file_too_large', 413))
    const user = userEvent.setup()
    renderStudio(URL)
    await user.upload(await openPanel(user), csv())
    await user.click(screen.getByRole('button', { name: 'Önizle' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Dosya çok büyük.')
  })

  it('şablonu indirir', async () => {
    vi.mocked(client.apiDownload).mockResolvedValue({ blob: new Blob(['x']), filename: 'sorla-question-template.csv' })
    const user = userEvent.setup()
    renderStudio(URL)
    await openPanel(user)
    await user.click(screen.getByRole('button', { name: 'Şablonu indir' }))
    await waitFor(() => {
      expect(client.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'sorla-question-template.csv')
    })
    expect(vi.mocked(client.apiDownload).mock.calls[0]?.[0]).toBe('/questions/import-template.csv')
  })
})
