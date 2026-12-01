import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { vi } from 'vitest'

import { ApiError, type RequestOptions } from '@/api/client'
import * as client from '@/api/client'
import type { Competition, CompetitionListItem, CompetitionStatus, MediaAsset, Question, Stage, StageTeam, StudioTheme, Team } from '@/api/types'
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

export const ME = { id: 'u1', email: 'a@example.com', name: 'Aylin', ui_locale: null }

export function makeStage(id: string, title: string, over: Partial<Stage> = {}): Stage {
  return {
    id,
    competition_id: COMP_ID,
    position: 0,
    title: { tr: title },
    answer_mode: null,
    scoring_rule: 'fixed',
    advance_count: null,
    carry_points: false,
    status: 'pending',
    completed_at: null,
    question_count: 0,
    team_count: 0,
    created_at: '2026-11-30T10:00:00Z',
    updated_at: '2026-11-30T10:00:00Z',
    ...over,
  }
}

export function makeTeam(id: string, name: string, over: Partial<Team> = {}): Team {
  return {
    id,
    competition_id: COMP_ID,
    name: { tr: name },
    color: 'team-1',
    shape: 'circle',
    fill: 'solid',
    logo_asset_id: null,
    join_code: 'ABCD2345',
    join_code_rotated_at: '2026-11-30T10:00:00Z',
    device_count: 0,
    created_at: '2026-11-30T10:00:00Z',
    updated_at: '2026-11-30T10:00:00Z',
    ...over,
  }
}

export function makeStageTeam(stageId: string, team: Team, position: number, over: Partial<StageTeam> = {}): StageTeam {
  return { id: `st-${team.id}`, stage_id: stageId, team_id: team.id, position, status: 'active', entry: 'manual', final_rank: null, team, ...over }
}

export function makeQuestion(id: string, text: string, over: Partial<Question> = {}): Question {
  return {
    id,
    stage_id: 'stage-1',
    position: 0,
    type: 'multiple_choice',
    text: { tr: text },
    passage: {},
    explanation: {},
    time_limit_sec: 20,
    points: 10,
    answer_mode: null,
    audio_asset_id: null,
    image_asset_id: null,
    played: false,
    options: [
      { id: 'o1', position: 0, text: { tr: 'İstanbul' }, is_correct: false, audio_asset_id: null },
      { id: 'o2', position: 1, text: { tr: 'Edirne' }, is_correct: true, audio_asset_id: 'aud-1' },
    ],
    created_at: '2026-11-30T10:00:00Z',
    updated_at: '2026-11-30T10:00:00Z',
    ...over,
  }
}

/** Yarışma detayındaki oturum/erişim bölümlerinin boş yanıtları (listeler boş). */
export function accessDefaults(): Record<string, Handler> {
  return {
    [`GET /competitions/${COMP_ID}/sessions`]: () => [],
    [`GET /competitions/${COMP_ID}/display-keys`]: () => [],
    [`GET /competitions/${COMP_ID}/host-sessions`]: () => [],
  }
}

export function makeMedia(id: string, kind: MediaAsset['kind'], label: string | null, over: Partial<MediaAsset> = {}): MediaAsset {
  const ext = kind === 'image' ? 'png' : kind === 'audio' ? 'mp3' : 'woff2'
  return {
    id,
    kind,
    mime: 'x/y',
    url: `/uploads/ab/${'a'.repeat(32)}.${ext}`,
    size_bytes: 2048,
    sha256: 'x',
    original_name: `orijinal.${ext}`,
    label,
    usage_count: 0,
    created_at: '2026-11-30T10:00:00Z',
    ...(kind === 'image' ? { width: 800, height: 600 } : {}),
    ...over,
  }
}

export function makeTheme(id: string, name: string, over: Partial<StudioTheme> = {}): StudioTheme {
  return {
    id,
    name,
    colors: { background: '#fbf7ee', surface: '#f1ebdc', text: '#1f1a14', primary: '#b8431a', on_primary: '#fbf7ee', accent: '#b8431a' },
    font_family: 'system',
    assets: {},
    usage_count: 0,
    created_at: '2026-11-30T10:00:00Z',
    updated_at: '2026-11-30T10:00:00Z',
    ...over,
  }
}
