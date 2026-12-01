import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { StageTeam, Team } from '@/api/types'

import { COMP_ID, ME, makeCompetition, makeStage, makeStageTeam, makeTeam, mockApi, renderStudio, type Call } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

const URL = `/studio/competitions/${COMP_ID}/teams`
const TEAMS = `/competitions/${COMP_ID}/teams`

let teams: Team[]
let stageTeams: StageTeam[]

function setup(extra: Record<string, (c: Call) => unknown> = {}): Call[] {
  return mockApi({
    'GET /me': () => ME,
    [`GET /competitions/${COMP_ID}`]: () => makeCompetition(),
    [`GET ${TEAMS}`]: () => teams,
    [`GET /competitions/${COMP_ID}/stages`]: () => [makeStage('s1', 'Eleme')],
    'GET /stages/s1/teams': () => stageTeams,
    ...extra,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
  teams = [
    makeTeam('t1', 'Kartallar', { join_code: 'ABCD2345', device_count: 3 }),
    makeTeam('t2', 'Aslanlar', { color: 'team-2', shape: 'square', join_code: 'WXYZ6789' }),
  ]
  stageTeams = [makeStageTeam('s1', teams[0] as Team, 0)]
})
afterEach(() => {
  clearSession('admin')
})

function teamItem(name: string): HTMLElement {
  return screen.getByRole('heading', { name }).closest('li') as HTMLElement
}

describe('grup listesi', () => {
  it('ad, katılım kodu (ABCD-2345) ve cihaz sayısını gösterir', async () => {
    setup()
    renderStudio(URL)
    await screen.findByRole('heading', { name: 'Kartallar' })
    const li = teamItem('Kartallar')
    expect(within(li).getByText('ABCD-2345')).toBeInTheDocument()
    expect(within(li).getByText('3')).toBeInTheDocument()
    expect(within(li).getByRole('img', { name: 'Kartallar' })).toBeInTheDocument()
  })

  it('boş durum yönlendirir', async () => {
    teams = []
    setup({ [`GET ${TEAMS}`]: () => teams })
    renderStudio(URL)
    expect(await screen.findByText('Henüz grup yok.')).toBeInTheDocument()
  })
})

describe('grup kimliği seçimi', () => {
  it('otomatik kimlik: yalnız ad gider (renk/şekil/dolgu sunucuya bırakılır)', async () => {
    const calls = setup({ [`POST ${TEAMS}`]: (c) => makeTeam('t3', (c.body as { name: { tr: string } }).name.tr) })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Grup ekle' }))
    expect(screen.getByLabelText('Kimliği otomatik seç')).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Renk 5' })).toBeDisabled()
    await user.type(screen.getByLabelText(/Grup adı \(Türkçe\)/), 'Kurtlar')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST')).toBe(true)
    })
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: { tr: 'Kurtlar' } })
  })

  it('elle kimlik: seçilen renk, şekil ve dolgu gider; ön izleme güncellenir', async () => {
    const calls = setup({ [`POST ${TEAMS}`]: () => makeTeam('t3', 'Kurtlar') })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Grup ekle' }))
    await user.type(screen.getByLabelText(/Grup adı \(Türkçe\)/), 'Kurtlar')
    await user.click(screen.getByLabelText('Kimliği otomatik seç'))
    await user.click(screen.getByRole('radio', { name: 'Renk 7' }))
    await user.click(screen.getByRole('radio', { name: 'Yıldız' }))
    await user.click(screen.getByRole('radio', { name: 'Halka' }))
    expect(screen.getByRole('img', { name: 'Renk 7, Yıldız, Halka' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST')).toBe(true)
    })
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: { tr: 'Kurtlar' }, color: 'team-7', shape: 'star', fill: 'ring' })
  })

  it('team_color_taken ve team_shape_taken çevrilir', async () => {
    let code = 'team_color_taken'
    setup({
      [`POST ${TEAMS}`]: () => {
        throw new ApiError(code, 409)
      },
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Grup ekle' }))
    await user.type(screen.getByLabelText(/Grup adı \(Türkçe\)/), 'Kurtlar')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu renk başka bir grupta kullanılıyor.')
    code = 'team_shape_taken'
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Bu şekil başka bir grupta kullanılıyor.')
    })
  })

  it('düzenlemede yalnız değişen kimlik alanları PATCH edilir', async () => {
    const calls = setup({ 'PATCH /teams/t1': () => teams[0] })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Kartallar grubunu düzenle' }))
    expect(screen.getByRole('radio', { name: 'Renk 1' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Daire' })).toBeChecked()
    await user.click(screen.getByRole('radio', { name: 'Renk 3' }))
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PATCH')).toBe(true)
    })
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ name: { tr: 'Kartallar' }, color: 'team-3' })
  })

  it('ad boşsa istek gitmez', async () => {
    const calls = setup()
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Grup ekle' }))
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findAllByText('Bu alan zorunlu.')).not.toHaveLength(0)
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  })
})

describe('kod yenileme ve silme', () => {
  it('kodu yenilemek onay ister, cihaz iptali uyarısı verir ve yeni kodu gösterir', async () => {
    const calls = setup({
      'POST /teams/t1/rotate-code': () => {
        teams = teams.map((x) => (x.id === 't1' ? { ...x, join_code: 'NEWC0DE1', device_count: 0 } : x))
        return { join_code: 'NEWC0DE1' }
      },
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await screen.findByRole('heading', { name: 'Kartallar' })
    const li = teamItem('Kartallar')
    await user.click(within(li).getByRole('button', { name: 'Kodu yenile' }))
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    expect(within(li).getByText(/3 cihazı oturumdan çıkarılır/)).toBeInTheDocument()
    await user.click(within(li).getByRole('button', { name: 'Evet, yenile' }))
    await waitFor(() => {
      expect(within(teamItem('Kartallar')).getByText('NEWC-0DE1')).toBeInTheDocument()
    })
    expect(calls.filter((c) => c.path === '/teams/t1/rotate-code')).toHaveLength(1)
  })

  it('Esc onayı kapatır ve istek gitmez', async () => {
    const calls = setup()
    const user = userEvent.setup()
    renderStudio(URL)
    await screen.findByRole('heading', { name: 'Kartallar' })
    const li = teamItem('Kartallar')
    await user.click(within(li).getByRole('button', { name: 'Kodu yenile' }))
    await user.keyboard('{Escape}')
    expect(within(li).getByRole('button', { name: 'Kodu yenile' })).toHaveFocus()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('team_has_history silmeyi engeller ve çevrilir', async () => {
    setup({
      'DELETE /teams/t2': () => {
        throw new ApiError('team_has_history', 409)
      },
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await screen.findByRole('heading', { name: 'Aslanlar' })
    const li = teamItem('Aslanlar')
    await user.click(within(li).getByRole('button', { name: 'Sil' }))
    await user.click(within(li).getByRole('button', { name: 'Evet, sil' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Geçmişi olan grup silinemez.')
    expect(screen.getByRole('heading', { name: 'Aslanlar' })).toBeInTheDocument()
  })
})

describe('etaba atama ve çekilme', () => {
  it('atanmış grup numaralı listelenir; ekleyip kaydetmek tam sıralı listeyi PUT eder', async () => {
    const calls = setup({ 'PUT /stages/s1/teams': (c) => (c.body as { team_ids: string[] }).team_ids.map((id, i) => makeStageTeam('s1', teams.find((x) => x.id === id) as Team, i)) })
    const user = userEvent.setup()
    renderStudio(URL)
    const assigned = await screen.findByRole('list', { name: 'Etaptaki gruplar (sıra numara demektir)' })
    expect(within(assigned).getAllByRole('listitem')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Atamayı kaydet' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Aslanlar grubunu etaba ekle' }))
    await user.click(screen.getByRole('button', { name: 'Aslanlar grubunu yukarı taşı' }))
    await user.click(screen.getByRole('button', { name: 'Atamayı kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT')).toBe(true)
    })
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ team_ids: ['t2', 't1'] })
  })

  it('önceki etaptan ilerleyen grup çıkarılamaz', async () => {
    stageTeams = [makeStageTeam('s1', teams[0] as Team, 0, { entry: 'advanced', status: 'advanced' })]
    setup()
    renderStudio(URL)
    expect(await screen.findByRole('button', { name: 'Kartallar grubunu etaptan çıkar' })).toBeDisabled()
  })

  it('çekilme gerekçe ister ve onayla gider; çekilen gruplar PUT listesine girmez', async () => {
    stageTeams = [makeStageTeam('s1', teams[0] as Team, 0), makeStageTeam('s1', teams[1] as Team, 1, { status: 'withdrawn' })]
    const calls = setup({ 'POST /stages/s1/teams/t1/withdraw': () => makeStageTeam('s1', teams[0] as Team, 0, { status: 'withdrawn' }) })
    const user = userEvent.setup()
    renderStudio(URL)
    expect(await screen.findByText('Çekilen gruplar')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aslanlar grubunu etaba ekle' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Kartallar grubunu etaptan çekil' }))
    await user.click(screen.getByRole('button', { name: 'Evet, çekil' }))
    expect(await screen.findByText('Gerekçe 1–200 karakter olmalı.')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    await user.type(screen.getByLabelText('Gerekçe'), 'Sağlık sorunu')
    await user.click(screen.getByRole('button', { name: 'Evet, çekil' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'POST')).toBe(true)
    })
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ reason: 'Sağlık sorunu' })
  })

  it('stage_not_editable / team_color_taken atama hatası olarak çevrilir', async () => {
    setup({
      'PUT /stages/s1/teams': () => {
        throw new ApiError('stage_not_editable', 409)
      },
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Aslanlar grubunu etaba ekle' }))
    await user.click(screen.getByRole('button', { name: 'Atamayı kaydet' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu etap artık düzenlenemez.')
  })
})
