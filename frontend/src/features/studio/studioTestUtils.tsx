import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { vi } from 'vitest'

import { ApiError, type RequestOptions } from '@/api/client'
import * as client from '@/api/client'
import type { MediaAsset, Question, Quiz, QuizListItem, QuizTeam, StudioTheme } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { guideSeenKey } from './guideSteps'
import { studioRoute } from './studioRoutes'

export const QUIZ_ID = '11111111-1111-4111-8111-111111111111'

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
    if (!hit && call.method === 'GET' && path === '/me/sessions') return Promise.resolve([])
    if (!hit) return Promise.reject(new ApiError('not_found', 404))
    try {
      return Promise.resolve(hit.h(call))
    } catch (err) {
      return Promise.reject(err instanceof Error ? err : new Error('handler'))
    }
  })
  return calls
}

export function makeQuiz(over: Partial<Quiz> = {}): Quiz {
  return {
    id: QUIZ_ID,
    title: { tr: 'Okullar Quizi', en: 'Schools Quiz' },
    description: {},
    content_locales: ['tr', 'en'],
    default_locale: 'tr',
    answer_mode: 'players',
    players_enabled: true,
    options_with_timer: false,
    grand_final: true,
    theme_id: null,
    cover_asset_id: null,
    question_count: 0,
    open_game_id: null,
    last_played_at: null,
    missing_default_count: 0,
    created_at: '2026-11-30T10:00:00Z',
    updated_at: '2026-11-30T10:00:00Z',
    ...over,
  }
}

export function makeListItem(id: string, title: string, over: Partial<QuizListItem> = {}): QuizListItem {
  return { id, title: { tr: title }, cover_url: null, theme_id: null, theme_count: 1, question_count: 3, incomplete_count: 0, first_question: null, last_played_at: null, open_game_id: null, updated_at: '2026-11-30T10:00:00Z', ...over }
}

export function renderStudio(path: string): { router: ReturnType<typeof createMemoryRouter>; qc: QueryClient } {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
  // İlk giriş rehberi testlerin üstüne açılmasın; kendi testi başka bir hesapla girer.
  localStorage.setItem(guideSeenKey(ME.id), '1')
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

export function makeTeam(id: string, name: string, over: Partial<QuizTeam> = {}): QuizTeam {
  return {
    id,
    quiz_id: QUIZ_ID,
    position: 0,
    name: { tr: name },
    color: 'team-1',
    shape: 'circle',
    fill: 'solid',
    logo_asset_id: null,
    join_code: 'ABCD2345',
    join_code_rotated_at: '2026-11-30T10:00:00Z',
    created_at: '2026-11-30T10:00:00Z',
    updated_at: '2026-11-30T10:00:00Z',
    ...over,
  }
}

export function makeQuestion(id: string, text: string, over: Partial<Question> = {}): Question {
  return {
    id,
    quiz_id: QUIZ_ID,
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
    image_layout: 'side',
    text_size: 'normal',
    font: 'theme',
    theme_id: null,
    video_id: null,
    video_start_sec: null,
    video_end_sec: null,
    video_autoplay: false,
    audio_start_sec: null,
    audio_end_sec: null,
    audio_manual: false,
    options: [
      { id: 'o1', position: 0, text: { tr: 'İstanbul' }, is_correct: false, audio_asset_id: null, audio_start_sec: null, audio_end_sec: null },
      { id: 'o2', position: 1, text: { tr: 'Edirne' }, is_correct: true, audio_asset_id: 'aud-1', audio_start_sec: null, audio_end_sec: null },
    ],
    created_at: '2026-11-30T10:00:00Z',
    updated_at: '2026-11-30T10:00:00Z',
    ...over,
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
    font_family: 'system', style: 'stamp',
    assets: {},
    usage_count: 0,
    system: false,
    created_at: '2026-11-30T10:00:00Z',
    updated_at: '2026-11-30T10:00:00Z',
    ...over,
  }
}
