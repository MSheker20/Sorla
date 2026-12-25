import { apiRequest, apiUpload } from '@/api/client'
import type { QueryClient } from '@tanstack/react-query'

import type { AnswerMode, GameListItem, ImportReport, Locale, LocalizedText, OpenGameResult, QuizTeam, ReadinessReport, TeamInput, TeamPatchInput, Uuid } from '@/api/types'

import type { QuizFormValues } from './studioLogic'
import { downloadFile } from './studioApi'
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
  options_with_timer: boolean
  grand_final: boolean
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
  theme_id: Uuid | null
  /** Sırayla etap adları; adı boş etapta quiz başlığı. */
  stage_names: LocalizedText[]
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

export type CompetitionInput = ReturnType<typeof toPayload> & { tiebreak_quiz_id?: Uuid | null }

export const competitionKeys = {
  all: () => ['studio', 'competitions'] as const,
  list: (q: string) => ['studio', 'competitions', 'list', q] as const,
  listAll: () => ['studio', 'competitions', 'all'] as const,
  detail: (id: string) => ['studio', 'competitions', 'detail', id] as const,
  stages: (id: string) => ['studio', 'competitions', 'stages', id] as const,
  readiness: (id: string) => ['studio', 'competitions', 'readiness', id] as const,
  teams: (id: string) => ['studio', 'competitions', 'teams', id] as const,
  games: (id: string) => ['studio', 'competitions', 'games', id] as const,
}

/** Yarışma grubu (PC §3.6); quiz grubunun alanları, `quiz_id` yerine `competition_id`. */
export type CompetitionTeam = Omit<QuizTeam, 'quiz_id'> & { competition_id: Uuid }

/** Grup formu ve listesi için yeterli sahip bilgisi (dil ayarları). */
export interface TeamOwner {
  id: Uuid
  content_locales: Locale[]
  default_locale: Locale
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
    options_with_timer: p.options_with_timer,
    grand_final: p.grand_final,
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
    optionsWithTimer: c.options_with_timer,
    grandFinal: c.grand_final,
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

/** Hesabın bütün yarışmaları (seçim listesi için); sayfa sayfa toplanır. */
export async function listAllCompetitions(): Promise<CompetitionListItem[]> {
  const out: CompetitionListItem[] = []
  let cursor: string | null = null
  do {
    const page = await listCompetitions({ cursor })
    out.push(...page.items)
    cursor = page.next_cursor
  } while (cursor !== null)
  return out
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

// ---- Gruplar (PC §8.4) ----

export function listCompetitionTeams(id: string): Promise<CompetitionTeam[]> {
  return apiRequest<CompetitionTeam[]>(`/competitions/${enc(id)}/teams`, { auth: 'admin' })
}

export function createCompetitionTeam(id: string, input: TeamInput): Promise<CompetitionTeam> {
  return apiRequest<CompetitionTeam>(`/competitions/${enc(id)}/teams`, { method: 'POST', auth: 'admin', body: input })
}

export function patchCompetitionTeam(teamId: string, patch: TeamPatchInput): Promise<CompetitionTeam> {
  return apiRequest<CompetitionTeam>(`/competition-teams/${enc(teamId)}`, { method: 'PATCH', auth: 'admin', body: patch })
}

export function deleteCompetitionTeam(teamId: string): Promise<Record<string, never>> {
  return apiRequest(`/competition-teams/${enc(teamId)}`, { method: 'DELETE', auth: 'admin' })
}

export function reorderCompetitionTeams(id: string, teamIds: string[]): Promise<CompetitionTeam[]> {
  return apiRequest<CompetitionTeam[]>(`/competitions/${enc(id)}/teams/order`, { method: 'PUT', auth: 'admin', body: { team_ids: teamIds } })
}

export function rotateCompetitionTeamCode(teamId: string): Promise<{ join_code: string }> {
  return apiRequest<{ join_code: string }>(`/competition-teams/${enc(teamId)}/rotate-code`, { method: 'POST', auth: 'admin' })
}

export const downloadTeamTemplate = (id: string, lang: string): Promise<void> =>
  downloadFile(`/competitions/${enc(id)}/teams/import-template.xlsx?lang=${enc(lang)}`, 'sorla-team-template.xlsx')

/** Grup adlarını Excel/CSV'den ekler; renk, şekil ve kod sunucuda atanır. */
export function importCompetitionTeams(id: string, file: File, mode: 'preview' | 'commit'): Promise<ImportReport> {
  const form = new FormData()
  form.append('file', file, file.name)
  return apiUpload<ImportReport>(`/competitions/${enc(id)}/teams/import`, form, { auth: 'admin', query: { mode } })
}

/** Grup değişince liste, hazırlık ve kart sayıları yeniden çekilir. */
export async function invalidateCompetitionTeams(qc: QueryClient, id: string): Promise<void> {
  await Promise.all([
    qc.invalidateQueries({ queryKey: competitionKeys.teams(id) }),
    qc.invalidateQueries({ queryKey: competitionKeys.readiness(id) }),
    qc.invalidateQueries({ queryKey: competitionKeys.detail(id) }),
  ])
}

// ---- Oyun (PC §8.3a) ----

export function listCompetitionGames(id: string): Promise<GameListItem[]> {
  return apiRequest<GameListItem[]>(`/competitions/${enc(id)}/games`, { auth: 'admin' })
}

/** `host_token` yalnız ilk yanıtta döner; çağıran onu host oturumuna yazar, başka yere yazmaz. */
export function openCompetitionGame(id: string, input: { team_ids?: string[]; host_label?: string; request_id: string }): Promise<OpenGameResult> {
  return apiRequest<OpenGameResult>(`/competitions/${enc(id)}/games`, { method: 'POST', auth: 'admin', body: input })
}
