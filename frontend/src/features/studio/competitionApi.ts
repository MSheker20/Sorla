import { apiRequest } from '@/api/client'
import type { AnswerMode, Locale, LocalizedText, ReadinessReport, Uuid } from '@/api/types'

import type { QuizFormValues } from './studioLogic'
import { toPayload } from './studioLogic'

// Yarışma uçları (PC §8.3a). Tipler burada tutulur; yalnız yarışma ekranları kullanır.

export interface Competition {
  id: Uuid
  title: LocalizedText
  description: LocalizedText | null
  content_locales: Locale[]
  default_locale: Locale
  answer_mode: AnswerMode
  players_enabled: boolean
  theme_id: Uuid | null
  cover_asset_id: Uuid | null
  tiebreak_quiz_id: Uuid | null
  stage_count: number
  open_game_id: Uuid | null
  last_played_at: string | null
  created_at: string
  updated_at: string
}

export interface CompetitionListItem {
  id: Uuid
  title: LocalizedText
  cover_url: string | null
  stage_count: number
  last_played_at: string | null
  open_game_id: Uuid | null
  updated_at: string
}

export interface CompetitionPage {
  items: CompetitionListItem[]
  next_cursor: string | null
}

export interface CompetitionStage {
  id: Uuid
  competition_id: Uuid
  position: number
  quiz_id: Uuid
  title: LocalizedText | null
  question_count: number | null
  advance_count: number | null
  carry_points: boolean
  answer_mode: AnswerMode | null
  scoring_rule: string
}

export interface CompetitionStageInput {
  quiz_id: Uuid
  title: LocalizedText
  question_count: number | null
  advance_count: number | null
  carry_points: boolean
  answer_mode: AnswerMode | null
  scoring_rule: string
}

export type CompetitionInput = Omit<ReturnType<typeof toPayload>, 'default_join_mode'> & { tiebreak_quiz_id?: Uuid | null }

export const competitionKeys = {
  all: () => ['studio', 'competitions'] as const,
  list: (q: string) => ['studio', 'competitions', 'list', q] as const,
  detail: (id: string) => ['studio', 'competitions', 'detail', id] as const,
  stages: (id: string) => ['studio', 'competitions', 'stages', id] as const,
  readiness: (id: string) => ['studio', 'competitions', 'readiness', id] as const,
}

const enc = encodeURIComponent

export const COMPETITION_PAGE_SIZE = 24

/** Quiz formunun değerlerinden yarışma gövdesi; yarışmanın katılım modu yoktur (hep hazır gruplar). */
export function toCompetitionPayload(values: QuizFormValues): CompetitionInput {
  const p = toPayload(values)
  return {
    title: p.title,
    description: p.description,
    content_locales: p.content_locales,
    default_locale: p.default_locale,
    answer_mode: p.answer_mode,
    players_enabled: p.players_enabled,
    theme_id: p.theme_id,
    cover_asset_id: p.cover_asset_id,
  }
}

/** Ortak quiz formuna yarışma değerleri; katılım modu alanı yarışmada kullanılmaz. */
export function valuesFromCompetition(c: Competition): QuizFormValues {
  return {
    title: { ...c.title },
    description: { ...(c.description ?? {}) },
    contentLocales: [...c.content_locales],
    defaultLocale: c.default_locale,
    answerMode: c.answer_mode,
    playersEnabled: c.players_enabled,
    joinMode: 'teams',
    themeId: c.theme_id ?? '',
    coverAssetId: c.cover_asset_id,
  }
}


export function listCompetitions(opts: { q?: string; cursor?: string | null }): Promise<CompetitionPage> {
  const query: Record<string, string | number | undefined> = { limit: COMPETITION_PAGE_SIZE }
  if (opts.q !== undefined && opts.q.trim() !== '') query.q = opts.q.trim()
  if (opts.cursor !== undefined && opts.cursor !== null) query.cursor = opts.cursor
  return apiRequest<CompetitionPage>('/competitions', { auth: 'admin', query })
}

export function getCompetition(id: string): Promise<Competition> {
  return apiRequest<Competition>(`/competitions/${enc(id)}`, { auth: 'admin' })
}

export function createCompetition(input: CompetitionInput): Promise<Competition> {
  return apiRequest<Competition>('/competitions', { method: 'POST', auth: 'admin', body: input })
}

export function patchCompetition(id: string, patch: Partial<CompetitionInput>): Promise<Competition> {
  return apiRequest<Competition>(`/competitions/${enc(id)}`, { method: 'PATCH', auth: 'admin', body: patch })
}

export function deleteCompetition(id: string, confirmTitle: string): Promise<Record<string, never>> {
  return apiRequest(`/competitions/${enc(id)}`, { method: 'DELETE', auth: 'admin', body: { confirm_title: confirmTitle } })
}

export function getCompetitionStages(id: string): Promise<CompetitionStage[]> {
  return apiRequest<CompetitionStage[]>(`/competitions/${enc(id)}/stages`, { auth: 'admin' })
}

export function putCompetitionStages(id: string, stages: CompetitionStageInput[]): Promise<CompetitionStage[]> {
  return apiRequest<CompetitionStage[]>(`/competitions/${enc(id)}/stages`, { method: 'PUT', auth: 'admin', body: { stages } })
}

export function getCompetitionReadiness(id: string): Promise<ReadinessReport> {
  return apiRequest<ReadinessReport>(`/competitions/${enc(id)}/readiness`, { auth: 'admin' })
}
