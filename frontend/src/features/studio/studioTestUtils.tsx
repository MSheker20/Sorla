import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { vi } from 'vitest'

import { ApiError, type RequestOptions } from '@/api/client'
import * as client from '@/api/client'
import type { Competition, CompetitionListItem, CompetitionStatus } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { studioRoute } from './studioRoutes'

export const COMP_ID = '11111111-1111-4111-8111-111111111111'

export interface Call {
  method: string
  path: string
  body: unknown
  query: RequestOptions['query']
}

export type Handler = (call: Call) => unknown

/** `apiRequest` sahtesini kurar: `"METHOD /yol"` (yol düzenli ifade olabilir) → işleyici. İşleyici ApiError fırlatabilir. */
export function mockApi(handlers: Record<string, Handler>): Call[] {
  const calls: Call[] = []
  const entries = Object.entries(handlers).map(([k, h]) => {
    const [method = 'GET', ...rest] = k.split(' ')
    return { method, pattern: new RegExp(`^${rest.join(' ')}$`), h }
  })
  vi.mocked(client.apiRequest).mockImplementation((path: string, opts: RequestOptions = {}) => {
    const call: Call = { method: opts.method ?? 'GET', path, body: opts.body, query: opts.query }
    calls.push(call)
    const hit = entries.find((e) => e.method === call.method && e.pattern.test(path))
    if (!hit) return Promise.reject(new ApiError('not_found', 404))
    try {
      return Promise.resolve(hit.h(call))
    } catch (err) {
      return Promise.reject(err instanceof Error ? err : new Error('handler'))
    }
  })
  return calls
}

export function makeCompetition(over: Partial<Competition> = {}): Competition {
  return {
    id: COMP_ID,
    title: { tr: 'Okullar Yarışması', en: 'Schools Quiz' },
    description: {},
    status: 'draft',
    content_locales: ['tr', 'en'],
    default_locale: 'tr',
    answer_mode: 'players',
    players_enabled: true,
    theme_id: null,
    host_pin_set: false,
    host_pin_set_at: null,
    created_by: null,
    created_at: '2026-11-30T10:00:00Z',
    updated_at: '2026-11-30T10:00:00Z',
    ...over,
  }
}

export function makeListItem(id: string, title: string, status: CompetitionStatus = 'draft'): CompetitionListItem {
  return { id, title: { tr: title }, status, updated_at: '2026-11-30T10:00:00Z', stage_count: 2, team_count: 4 }
}

export function renderStudio(path: string): { router: ReturnType<typeof createMemoryRouter>; qc: QueryClient } {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter([{ path: '/', children: [studioRoute] }], { initialEntries: [path] })
  render(
    <I18nextProvider i18n={createI18n()}>
      <QueryClientProvider client={qc}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return { router, qc }
}
