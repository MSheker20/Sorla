import { useQuery, type UseQueryResult } from '@tanstack/react-query'

import { apiRequest } from '@/api/client'
import type { CopyInput, CopyResult, CursorPage, ExploreAnswer, ExplorePage, ExploreQuiz, LockedQuiz, RemovedQuiz, ReportedQuiz } from '@/api/types'

import type { ReasonInput } from './explore'
import { studioKeys } from './studioApi'

// Keşfet uçları (docs/EXPLORE.md, API).

const enc = encodeURIComponent

export interface ExploreFilters {
  q: string
  category: string
  audience: string
  locale: string
  sort: 'recent' | 'most_added'
}

export type ReportStatus = 'open' | 'closed'

export const exploreKeys = {
  list: (f: ExploreFilters) => [...studioKeys.explore(), 'list', f] as const,
  quiz: (id: string) => [...studioKeys.explore(), 'quiz', id] as const,
  /** Yönetim listeleri de `explore` altındadır: her işlem hepsini birden tazeler. */
  reports: (status: ReportStatus) => [...studioKeys.explore(), 'reports', status] as const,
  removed: () => [...studioKeys.explore(), 'removed'] as const,
  locked: (id: string) => [...studioKeys.explore(), 'locked', id] as const,
  answers: (id: string) => [...studioKeys.explore(), 'answers', id] as const,
}

export function listExplore(f: ExploreFilters, cursor: string | null): Promise<ExplorePage> {
  const all = { ...f, cursor: cursor ?? '', limit: 24 }
  return apiRequest<ExplorePage>('/explore/quizzes', { auth: 'admin', query: Object.fromEntries(Object.entries(all).filter(([, v]) => v !== '')) })
}

/** Boş kimlikte istek gitmez. */
export function useExploreQuiz(id: string): UseQueryResult<ExploreQuiz> {
  return useQuery({ queryKey: exploreKeys.quiz(id), queryFn: () => apiRequest<ExploreQuiz>(`/explore/quizzes/${enc(id)}`, { auth: 'admin' }), retry: false, enabled: id !== '' })
}

/** Yalnız "Cevapları göster" ile istenir. */
export function getExploreAnswers(id: string): Promise<ExploreAnswer[]> {
  return apiRequest<ExploreAnswer[]>(`/explore/quizzes/${enc(id)}/answers`, { auth: 'admin' })
}

export function copyExploreQuiz(id: string, input: CopyInput): Promise<CopyResult> {
  return apiRequest<CopyResult>(`/explore/quizzes/${enc(id)}/copy`, { method: 'POST', auth: 'admin', body: input })
}

export async function reportQuiz(id: string, input: ReasonInput): Promise<void> {
  await apiRequest(`/explore/quizzes/${enc(id)}/reports`, { method: 'POST', auth: 'admin', body: input })
}

// ---- Yönetim: moderatör ve site sahibi ----

const cursorQuery = (cursor: string | null): Record<string, string> => (cursor === null ? {} : { cursor })

export function listReports(status: ReportStatus, cursor: string | null): Promise<CursorPage<ReportedQuiz>> {
  return apiRequest<CursorPage<ReportedQuiz>>('/moderation/reports', { auth: 'admin', query: { status, ...cursorQuery(cursor) } })
}

export function listRemoved(cursor: string | null): Promise<CursorPage<RemovedQuiz>> {
  return apiRequest<CursorPage<RemovedQuiz>>('/admin/explore/removed', { auth: 'admin', query: cursorQuery(cursor) })
}

export function getLockedQuiz(id: string): Promise<LockedQuiz> {
  return apiRequest<LockedQuiz>(`/admin/quizzes/${enc(id)}`, { auth: 'admin' })
}

const act = async (path: string, body?: unknown): Promise<void> => {
  await apiRequest(path, { method: 'POST', auth: 'admin', ...(body !== undefined && { body }) })
}

export const dismissReports = (id: string): Promise<void> => act(`/moderation/quizzes/${enc(id)}/dismiss-reports`)
export const removeQuiz = (id: string, input: ReasonInput): Promise<void> => act(`/moderation/quizzes/${enc(id)}/remove`, input)
export const suspendSharing = (id: string, days: number, reason: string): Promise<void> => act(`/moderation/quizzes/${enc(id)}/suspend-sharing`, { days, ...(reason !== '' && { reason }) })
export const unlockQuiz = (id: string): Promise<void> => act(`/admin/quizzes/${enc(id)}/unlock`)

export async function deleteQuizCompletely(id: string, confirmTitle: string, input: ReasonInput): Promise<void> {
  await apiRequest(`/admin/quizzes/${enc(id)}`, { method: 'DELETE', auth: 'admin', body: { confirm_title: confirmTitle, ...input } })
}
