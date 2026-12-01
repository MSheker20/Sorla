import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'
import { clearSession, setSession } from '@/api/session'
import type { Stage } from '@/api/types'

import { COMP_ID, ME, makeCompetition, makeStage, mockApi, renderStudio, type Call } from './studioTestUtils'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, apiRequest: vi.fn() }
})

const URL = `/studio/competitions/${COMP_ID}/stages`
const STAGES = `/competitions/${COMP_ID}/stages`

let stages: Stage[]

function setup(extra: Record<string, (c: Call) => unknown> = {}): Call[] {
  return mockApi({
    'GET /me': () => ME,
    [`GET /competitions/${COMP_ID}`]: () => makeCompetition(),
    [`GET ${STAGES}`]: () => stages,
    'GET /scoring-rules': () => ['fixed'],
    [`POST ${STAGES}`]: (c) => {
      const body = c.body as { title: Record<string, string> }
      const s = makeStage('s-new', body.title.tr ?? '', { position: stages.length })
      stages = [...stages, s]
      return s
    },
    ...extra,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  setSession('admin', 'tok')
  stages = [makeStage('s1', 'Eleme', { position: 0, question_count: 3 }), makeStage('s2', 'Final', { position: 1 })]
})
afterEach(() => {
  clearSession('admin')
})

describe('etap listesi', () => {
  it('etapları sırayla, soru/grup sayılarıyla listeler', async () => {
    setup()
    renderStudio(URL)
    const list = await screen.findByRole('list', { name: 'Etaplar' })
    const items = within(list).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0] as HTMLElement).getByRole('heading', { name: 'Eleme' })).toBeInTheDocument()
    expect(within(items[0] as HTMLElement).getByText(/3 soru, 0 grup/)).toBeInTheDocument()
  })

  it('boş yarışmada boş durum gösterilir', async () => {
    stages = []
    setup()
    renderStudio(URL)
    expect(await screen.findByText('Henüz etap yok.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Etap ekle' })).toBeInTheDocument()
  })

  it('liste yüklenemezse hata kodu çevrilir ve tekrar denenebilir', async () => {
    setup({
      [`GET ${STAGES}`]: () => {
        throw new ApiError('internal_error', 500)
      },
    })
    renderStudio(URL)
    expect(await screen.findByText('Sunucuda bir sorun oluştu. Lütfen tekrar deneyin.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tekrar dene' })).toBeInTheDocument()
  })
})

describe('etap ekleme ve düzenleme', () => {
  it('varsayılan dilde ad zorunludur; boş gönderimde istek gitmez', async () => {
    const calls = setup()
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Etap ekle' }))
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findAllByText('Bu alan zorunlu.')).not.toHaveLength(0)
    expect(screen.getByLabelText(/Etap adı \(Türkçe\)/)).toHaveAttribute('aria-invalid', 'true')
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  })

  it('oluşturur; ilerleme alanı kapalıyken advance_count null gider, çift tıklama tek istek üretir', async () => {
    const calls = setup()
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Etap ekle' }))
    await user.type(screen.getByLabelText(/Etap adı \(Türkçe\)/), 'Yarı final')
    await user.dblClick(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Yarı final' })).toBeInTheDocument()
    })
    const posts = calls.filter((c) => c.method === 'POST' && c.path === STAGES)
    expect(posts).toHaveLength(1)
    expect(posts[0]?.body).toEqual({ title: { tr: 'Yarı final' }, scoring_rule: 'fixed', advance_count: null, carry_points: false })
    expect(screen.queryByRole('form', { name: 'Yeni etap' })).not.toBeInTheDocument()
  })

  it('ilerleme kuralını düzenler: advance_count ve carry_points PATCH ile gider; sayı doğrulanır', async () => {
    const calls = setup({
      'PATCH /stages/s1': (c) => ({ ...(stages[0] as Stage), ...(c.body as object) }),
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Eleme etabını düzenle' }))
    await user.click(screen.getByLabelText('İlk sıradaki gruplar sonraki etaba geçer'))
    const count = screen.getByLabelText('Kaç grup ilerler')
    await user.clear(count)
    await user.type(count, '0')
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('1 ile 20 arasında olmalı.')).toBeInTheDocument()
    await user.clear(count)
    await user.type(count, '3')
    await user.click(screen.getByLabelText('Puanlar sonraki etaba taşınsın'))
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PATCH')).toBe(true)
    })
    const patch = calls.find((c) => c.method === 'PATCH')
    expect(patch?.body).toEqual({ title: { tr: 'Eleme' }, scoring_rule: 'fixed', advance_count: 3, carry_points: true, answer_mode: null })
  })

  it('başlamış etapta yalnız ad düzenlenebilir ve yalnız başlık gönderilir', async () => {
    stages = [makeStage('s1', 'Eleme', { status: 'live' })]
    const calls = setup({ 'PATCH /stages/s1': () => stages[0] })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Eleme etabını düzenle' }))
    expect(screen.getByLabelText('Puanlama kuralı')).toBeDisabled()
    expect(screen.getByLabelText('İlk sıradaki gruplar sonraki etaba geçer')).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PATCH')).toBe(true)
    })
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ title: { tr: 'Eleme' } })
  })

  it('sunucu hata kodu forma çevrilmiş olarak yansır (stage_not_pending)', async () => {
    setup({
      'PATCH /stages/s1': () => {
        throw new ApiError('stage_not_pending', 409)
      },
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await user.click(await screen.findByRole('button', { name: 'Eleme etabını düzenle' }))
    await user.click(screen.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Bu etap başlatılabilir durumda değil.')
  })
})

describe('sıralama', () => {
  it('aşağı taşı tam listeyi PUT eder; ilk etapta yukarı, sonda aşağı kapalıdır', async () => {
    const calls = setup({
      [`PUT ${STAGES}/order`]: (c) => {
        const ids = (c.body as { stage_ids: string[] }).stage_ids
        stages = ids.map((id, i) => ({ ...(stages.find((s) => s.id === id) as Stage), position: i }))
        return stages
      },
    })
    const user = userEvent.setup()
    renderStudio(URL)
    await screen.findByRole('list', { name: 'Etaplar' })
    expect(screen.getByRole('button', { name: 'Eleme etabını yukarı taşı' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Final etabını aşağı taşı' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Eleme etabını aşağı taşı' }))
    await waitFor(() => {
      const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
      expect(headings).toEqual(['Final', 'Eleme'])
    })
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({ stage_ids: ['s2', 's1'] })
    // Odak, taşınan etabın aynı yönlü düğmesi kapandığı için karşıt düğmeye gider.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Eleme etabını yukarı taşı' })).toHaveFocus()
    })
  })

  it('canlı yarışmada sıralama düğmeleri kapalıdır', async () => {
    mockApi({
      'GET /me': () => ME,
      [`GET /competitions/${COMP_ID}`]: () => makeCompetition({ status: 'live' }),
      [`GET ${STAGES}`]: () => stages,
      'GET /scoring-rules': () => ['fixed'],
    })
    renderStudio(URL)
    await screen.findByRole('list', { name: 'Etaplar' })
    expect(screen.getByRole('button', { name: 'Eleme etabını aşağı taşı' })).toBeDisabled()
  })
})

describe('silme', () => {
  it('onay ister; onaylayınca siler', async () => {
    const calls = setup({
      'DELETE /stages/s2': () => {
        stages = stages.filter((s) => s.id !== 's2')
        return {}
      },
    })
    const user = userEvent.setup()
    renderStudio(URL)
    const item = (await screen.findByRole('heading', { name: 'Final' })).closest('li') as HTMLElement
    await user.click(within(item).getByRole('button', { name: 'Sil' }))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    expect(within(item).getByText(/geri alınamaz/)).toBeInTheDocument()
    await user.click(within(item).getByRole('button', { name: 'Evet, sil' }))
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Final' })).not.toBeInTheDocument()
    })
  })

  it('stage_has_sessions 409 çevrilir ve etap listede kalır', async () => {
    setup({
      'DELETE /stages/s2': () => {
        throw new ApiError('stage_has_sessions', 409)
      },
    })
    const user = userEvent.setup()
    renderStudio(URL)
    const item = (await screen.findByRole('heading', { name: 'Final' })).closest('li') as HTMLElement
    await user.click(within(item).getByRole('button', { name: 'Sil' }))
    await user.click(within(item).getByRole('button', { name: 'Evet, sil' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Oturumu olan etap silinemez.')
    expect(screen.getByRole('heading', { name: 'Final' })).toBeInTheDocument()
  })
})
