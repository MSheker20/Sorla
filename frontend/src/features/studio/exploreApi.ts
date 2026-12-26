import { useQuery, type UseQueryResult } from '@tanstack/react-query'

import { apiRequest } from '@/api/client'
import type { CopyInput, CopyResult, ExploreAnswer, ExplorePage, ExploreQuiz } from '@/api/types'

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

export const exploreKeys = {
  list: (f: ExploreFilters) => [...studioKeys.explore(), 'list', f] as const,
  quiz: (id: string) => [...studioKeys.explore(), 'quiz', id] as const,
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
