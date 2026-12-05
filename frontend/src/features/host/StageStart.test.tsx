import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import * as client from '@/api/client'
import { liveKeys } from '@/api/queryKeys'
import * as hostApiModule from './hostApi'
import type { HostGameOverview } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { makeGameOverview, makeState } from './hostFixtures'
import { StageStart } from './StageStart'
import type { HostRunner } from './useHostRunner'

vi.mock('@/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/client')>()
  return { ...actual, hostStartSession: vi.fn() }
})
vi.mock('./hostApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./hostApi')>()
  return { ...actual, getHostGame: vi.fn() }
})
const api = vi.mocked(client)
const hostApi = vi.mocked(hostApiModule)

function stage(id: string, over: Partial<HostGameOverview['stages'][number]> = {}) {
  return { id, title: `Etap ${id}`, status: 'pending', advance_count: null, carry_points: false, question_count: 5, ...over }
}

function runner(over: Partial<HostRunner> = {}): HostRunner {
  return {
    pending: null,
    notice: null,
    dismiss: vi.fn(),
    run: vi.fn(async (_key: string, fn: (id: string) => Promise<void>) => {
      await fn('req-1')
      return true
    }),
    runAction: vi.fn(),
    ...over,
  }
}

function setup(props: { connected?: boolean; lastStatus?: string | null; runner?: HostRunner } = {}) {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const r = props.runner ?? runner()
  render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={qc}>
        <StageStart runner={r} connected={props.connected ?? true} locales={['tr']} lastStatus={props.lastStatus ?? null} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return { qc, runner: r }
}

beforeEach(() => {
  vi.clearAllMocks()
  hostApi.getHostGame.mockResolvedValue(makeGameOverview({ stages: [stage('a'), stage('b', { status: 'live' }), stage('c', { question_count: 0 })] }))
})

describe('StageStart', () => {
  it('etapları listeler; yalnız bekleyen ve soru içeren etap oturum açılabilir', async () => {
    setup()
    expect(await screen.findByText('Etap a')).toBeInTheDocument()
    expect(screen.getByText('Bu etapta soru yok')).toBeInTheDocument()
    const buttons = screen.getAllByRole('button', { name: 'Oturum aç' })
    // a (bekliyor, sorulu) ve c (bekliyor, boş): c devre dışı; b canlı: düğme yok.
    expect(buttons).toHaveLength(2)
    expect(buttons[0]).toBeEnabled()
    expect(buttons[1]).toBeDisabled()
  })

  it('oturum aç: hostStartSession çağrılır ve sonuç host durumuna yazılır', async () => {
    const next = makeState('lobby')
    api.hostStartSession.mockResolvedValue(next)
    const user = userEvent.setup()
    const { qc } = setup()
    await screen.findByText('Etap a')
    await user.click(screen.getAllByRole('button', { name: 'Oturum aç' })[0] as HTMLElement)
    expect(api.hostStartSession).toHaveBeenCalledWith('a', 'req-1')
    await waitFor(() => {
      expect(qc.getQueryData(liveKeys.host())).toBe(next)
    })
  })

  it('bağlantı yokken ya da işlem sürerken düğme devre dışıdır', async () => {
    setup({ connected: false })
    await screen.findByText('Etap a')
    for (const b of screen.getAllByRole('button', { name: 'Oturum aç' })) expect(b).toBeDisabled()
  })

  it('yükleme hatası uyarı olarak gösterilir; önceki oturum bilgisi çipi çıkar', async () => {
    hostApi.getHostGame.mockRejectedValue(new Error('x'))
    setup({ lastStatus: 'aborted' })
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('Önceki oturum iptal edildi.')).toBeInTheDocument()
  })
})
