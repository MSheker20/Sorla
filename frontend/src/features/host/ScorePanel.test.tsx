import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import type { ScoreEvent } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { makeState } from './hostFixtures'
import { ScorePanel } from './ScorePanel'
import type { HostRunner } from './useHostRunner'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, getHostScoreEvents: vi.fn(), hostScoreAdjust: vi.fn(), hostScoreReverse: vi.fn() }
})
const api = vi.mocked(client)

function ev(n: number, over: Partial<ScoreEvent> = {}): ScoreEvent {
  return {
    id: `ev-${String(n)}`,
    seq: n,
    team_id: 'team-id-1',
    sq_id: null,
    kind: 'answer',
    delta: 10,
    reverses_event_id: null,
    reason: null,
    actor_type: 'system',
    created_at: '2026-12-01T10:00:00Z',
    ...over,
  }
}

function runner(): HostRunner {
  return {
    pending: null,
    notice: null,
    dismiss: vi.fn(),
    run: vi.fn(async (_k: string, fn: (id: string) => Promise<void>) => {
      await fn('req-1')
      return true
    }),
    runAction: vi.fn(),
  }
}

const notify = vi.fn()

function setup(status = 'scoreboard') {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  const r = runner()
  render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ScorePanel state={makeState(status)} locales={['tr']} runner={r} connected initialTeam="" notify={notify} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return r
}

beforeEach(() => {
  vi.clearAllMocks()
  api.getHostScoreEvents.mockResolvedValue([])
})

describe('ScorePanel', () => {
  it('yalnız rev artınca (cevap) olaylar yeniden çekilmez; version artınca çekilir', async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
    const base = makeState('answering')
    const session = base.session
    if (session === null) throw new Error('fixture session yok')
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const panel = (rev: number, version: number) => (
      <I18nextProvider i18n={createI18n()}>
        <QueryClientProvider client={qc}>
          <ScorePanel state={{ ...base, session: { ...session, rev, version } }} locales={['tr']} runner={runner()} connected initialTeam="" notify={notify} />
        </QueryClientProvider>
      </I18nextProvider>
    )
    const { rerender } = render(panel(9, 7))
    await waitFor(() => { expect(api.getHostScoreEvents).toHaveBeenCalledTimes(1) })
    rerender(panel(10, 7))
    rerender(panel(11, 7))
    rerender(panel(12, 8))
    await waitFor(() => { expect(api.getHostScoreEvents).toHaveBeenCalledTimes(2) })
  })

  it('olay yokken boş ileti gösterir', async () => {
    setup()
    expect(await screen.findByText('Henüz puan verilmedi.')).toBeInTheDocument()
  })

  it('elle düzeltme: geçersiz girdide düğme kapalı, geçerliyse hostScoreAdjust çağrılır ve form temizlenir', async () => {
    const user = userEvent.setup()
    setup()
    const submit = screen.getByRole('button', { name: 'Puanı uygula' })
    expect(submit).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Grup'), 'team-id-2')
    await user.type(screen.getByLabelText('Fark'), '0')
    await user.type(screen.getByLabelText('Neden'), 'tekrar sayım')
    expect(submit).toBeDisabled() // 0 geçersiz
    await user.clear(screen.getByLabelText('Fark'))
    await user.type(screen.getByLabelText('Fark'), '-5')
    expect(submit).toBeEnabled()
    await user.click(submit)
    expect(api.hostScoreAdjust).toHaveBeenCalledWith('sess-1', { teamId: 'team-id-2', delta: -5, reason: 'tekrar sayım' }, 'req-1')
    await waitFor(() => {
      expect(screen.getByLabelText('Fark')).toHaveValue('')
    })
  })

  it('neden boşsa hazır neden gider; hazır fark düğmesi farkı doldurur', async () => {
    const user = userEvent.setup()
    setup()
    await user.selectOptions(screen.getByLabelText('Grup'), 'team-id-1')
    await user.click(screen.getByRole('button', { name: '+10' }))
    await user.click(screen.getByRole('button', { name: 'Puanı uygula' }))
    expect(api.hostScoreAdjust).toHaveBeenCalledWith('sess-1', { teamId: 'team-id-1', delta: 10, reason: 'Elle düzeltme' }, 'req-1')
    expect(notify).toHaveBeenCalledWith('Grup 1: +10 puan.')
  })

  it('geri al tek dokunuştur ve ters kayıt yazar; geri alınmış ve ters kayıtta düğme yoktur', async () => {
    api.getHostScoreEvents.mockResolvedValue([
      ev(1),
      ev(2, { kind: 'reversal', delta: -10, reverses_event_id: 'ev-1', reason: 'hata' }),
      ev(3, { delta: 20 }),
    ])
    const user = userEvent.setup()
    setup()
    // En yeni hareket üsttedir.
    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(within(items[2] as HTMLElement).getByText('geri alındı')).toBeInTheDocument()
    expect(within(items[2] as HTMLElement).queryByRole('button')).toBeNull()
    expect(within(items[1] as HTMLElement).queryByRole('button')).toBeNull()
    await user.click(within(items[0] as HTMLElement).getByRole('button', { name: 'Geri al: Grup 1 +20 puan' }))
    expect(api.hostScoreReverse).toHaveBeenCalledWith('sess-1', 'ev-3', 'Geri alındı', 'req-1')
  })

  it('son 6 hareket görünür, eskileri açılır', async () => {
    api.getHostScoreEvents.mockResolvedValue(Array.from({ length: 8 }, (_, i) => ev(i + 1)))
    const user = userEvent.setup()
    setup()
    expect(await screen.findAllByRole('listitem')).toHaveLength(6)
    await user.click(screen.getByRole('button', { name: '2 eski kaydı göster' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(8)
  })
})
