import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, filenameFromDisposition } from '@/api/client'
import * as client from '@/api/client'
import { clearSession, setSession } from '@/api/session'

import { COMP_ID, ME, accessDefaults, makeCompetition, mockApi, renderStudio } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn(), apiUpload: vi.fn(), apiDownload: vi.fn(), saveBlob: vi.fn() }
})

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
  mockApi({
    'GET /me': () => ME,
    [`GET /competitions/${COMP_ID}`]: () => makeCompetition({ status: 'finished' }),
    [`GET /competitions/${COMP_ID}/readiness`]: () => ({ ready: true, problems: [], warnings: [] }),
    ...accessDefaults(),
    [`GET /competitions/${COMP_ID}/results`]: () => ({
      stages: [
        {
          stage_id: 's1',
          position: 1,
          title: { tr: 'Eleme' },
          status: 'completed',
          tie_resolution: null,
          ranking: [
            { team_id: 't1', name: { tr: 'Kartallar' }, total: 30, correct_count: 3, rank: 1, status: 'active' },
            { team_id: 't2', name: { tr: 'Kediler' }, total: 10, correct_count: 1, rank: null, status: 'withdrawn' },
          ],
        },
      ],
    }),
  })
})
afterEach(() => {
  clearSession('admin')
})

describe('sonuçlar ve indirmeler', () => {
  it('etap sıralama özetini gösterir', async () => {
    renderStudio(`/studio/competitions/${COMP_ID}`)
    const table = await screen.findByRole('table', { name: 'Eleme sıralaması' })
    expect(within(table).getByText('Kartallar')).toBeInTheDocument()
    expect(within(table).getByText('(çekildi)')).toBeInTheDocument()
  })

  it('results.csv ve export.json kimlikli indirme + sunucu dosya adıyla kaydeder', async () => {
    vi.mocked(client.apiDownload)
      .mockResolvedValueOnce({ blob: new Blob(['a']), filename: 'sorla-11111111-results.csv' })
      .mockResolvedValueOnce({ blob: new Blob(['{}']), filename: null })
    const user = userEvent.setup()
    renderStudio(`/studio/competitions/${COMP_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Sonuçlar (CSV)' }))
    await waitFor(() => {
      expect(client.saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'sorla-11111111-results.csv')
    })
    await user.click(screen.getByRole('button', { name: 'Yarışmayı dışa aktar (JSON)' }))
    await waitFor(() => {
      expect(client.saveBlob).toHaveBeenCalledTimes(2)
    })
    expect(vi.mocked(client.apiDownload).mock.calls.map((c) => c[0])).toEqual([
      `/competitions/${COMP_ID}/results.csv`,
      `/competitions/${COMP_ID}/export.json`,
    ])
    expect(client.saveBlob).toHaveBeenLastCalledWith(expect.any(Blob), 'sorla-export.json')
  })

  it('indirme hatasını çevirir', async () => {
    vi.mocked(client.apiDownload).mockRejectedValue(new ApiError('not_found', 404))
    const user = userEvent.setup()
    renderStudio(`/studio/competitions/${COMP_ID}`)
    await user.click(await screen.findByRole('button', { name: 'Sonuçlar (CSV)' }))
    expect(await screen.findByText('Aradığınız sayfa ya da kayıt bulunamadı.')).toBeInTheDocument()
  })
})

describe('indirme yardımcıları', () => {
  it('Content-Disposition yalnız güvenli adı kabul eder', () => {
    expect(filenameFromDisposition('attachment; filename="sorla-ab12cd34-results.csv"')).toBe('sorla-ab12cd34-results.csv')
    expect(filenameFromDisposition('attachment; filename="../etc/passwd"')).toBeNull()
    expect(filenameFromDisposition('attachment; filename="a b.csv"')).toBeNull()
    expect(filenameFromDisposition(null)).toBeNull()
  })

  it('saveBlob geçici adresi oluşturur ve bırakır', async () => {
    const create = vi.fn(() => 'blob:x')
    const revoke = vi.fn()
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const { saveBlob: realSaveBlob } = await vi.importActual<typeof import('@/api/client')>('@/api/client')
    realSaveBlob(new Blob(['x']), 'a.csv')
    expect(create).toHaveBeenCalledTimes(1)
    expect(click).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(revoke).toHaveBeenCalledWith('blob:x')
    })
    click.mockRestore()
  })
})
