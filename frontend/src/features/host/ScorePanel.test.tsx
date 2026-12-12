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

function setup(status = 'scoreboard') {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  const r = runner()
  render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ScorePanel state={makeState(status)} locales={['tr']} runner={r} connected />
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
          <ScorePanel state={{ ...base, session: { ...session, rev, version } }} locales={['tr']} runner={runner()} connected />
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
    expect(await screen.findByText('Henüz puan olayı yok.')).toBeInTheDocument()
  })

  it('elle düzeltme: geçersiz girdide düğme kapalı, geçerliyse hostScoreAdjust çağrılır ve form temizlenir', async () => {
    const user = userEvent.setup()
    setup()
    const submit = screen.getByRole('button', { name: 'Puanı uygula' })
    expect(submit).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Grup'), 'team-id-2')
    await user.type(screen.getByLabelText('Puan farkı'), '0')
    await user.type(screen.getByLabelText('Neden'), 'tekrar sayım')
    expect(submit).toBeDisabled() // 0 geçersiz
    await user.clear(screen.getByLabelText('Puan farkı'))
    await user.type(screen.getByLabelText('Puan farkı'), '-5')
    expect(submit).toBeEnabled()
    await user.click(submit)
    expect(api.hostScoreAdjust).toHaveBeenCalledWith('sess-1', { teamId: 'team-id-2', delta: -5, reason: 'tekrar sayım' }, 'req-1')
    await waitFor(() => {
      expect(screen.getByLabelText('Puan farkı')).toHaveValue('')
    })
  })

  it('ters kayıt: neden zorunlu; ters kayıtlı ve reversal olaylarında geri al düğmesi yoktur', async () => {
    api.getHostScoreEvents.mockResolvedValue([
      ev(1),
      ev(2, { kind: 'reversal', delta: -10, reverses_event_id: 'ev-1', reason: 'hata' }),
      ev(3, { delta: 20 }),
    ])
    const user = userEvent.setup()
    setup()
    const items = await screen.findAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(within(items[0] as HTMLElement).getByText('geri alındı')).toBeInTheDocument()
    expect(within(items[0] as HTMLElement).queryByRole('button', { name: 'Geri al' })).not.toBeInTheDocument()
    expect(within(items[1] as HTMLElement).queryByRole('button', { name: 'Geri al' })).not.toBeInTheDocument()
    await user.click(within(items[2] as HTMLElement).getByRole('button', { name: 'Geri al' }))
    const confirm = screen.getByRole('button', { name: 'Ters kayıt ekle' })
    expect(confirm).toBeDisabled()
    await user.type(within(items[2] as HTMLElement).getByLabelText('Neden'), 'yanlış grup')
    await user.click(confirm)
    expect(api.hostScoreReverse).toHaveBeenCalledWith('sess-1', 'ev-3', 'yanlış grup', 'req-1')
  })

  it('oturum bitince (finished) düzeltme formu ve geri al düğmeleri kalkar', async () => {
    api.getHostScoreEvents.mockResolvedValue([ev(1)])
    setup('finished')
    await screen.findByText('#1')
    expect(screen.queryByRole('button', { name: 'Geri al' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Puanı uygula' })).not.toBeInTheDocument()
  })
})
