import type { AnswerMode } from '@/api/types'

import type { CompetitionStage, CompetitionStageInput } from './competitionApi'

export const MAX_STAGES = 10

/** Düzenleyici satırı; sayılar formda metin olarak tutulur (boş = yok). */
export interface StageRow {
  key: string
  quizId: string
  title: Record<string, string>
  questionCount: string
  advanceCount: string
  carryPoints: boolean
  answerMode: AnswerMode | ''
  scoringRule: string
}

export type StageRowError = 'quiz_required' | 'count_invalid' | 'slice_overflow' | 'stage_empty' | 'advance_invalid'

export interface StagePlanCheck {
  /** Satır anahtarına göre ilk hata. */
  errors: Record<string, StageRowError>
  /** Satır anahtarına göre bu etabın alacağı soru sayısı (hesaplanabildiyse). */
  taken: Record<string, number>
}

let seq = 0
export function newRowKey(): string {
  seq += 1
  return `row-${String(seq)}`
}

export function emptyRow(): StageRow {
  return { key: newRowKey(), quizId: '', title: {}, questionCount: '', advanceCount: '', carryPoints: false, answerMode: '', scoringRule: 'fixed' }
}

export function rowFromStage(s: CompetitionStage): StageRow {
  return {
    key: newRowKey(),
    quizId: s.quiz_id,
    title: { ...(s.title ?? {}) },
    questionCount: s.question_count === null ? '' : String(s.question_count),
    advanceCount: s.advance_count === null ? '' : String(s.advance_count),
    carryPoints: s.carry_points,
    answerMode: s.answer_mode ?? '',
    scoringRule: s.scoring_rule,
  }
}

function positiveInt(v: string): number | null {
  if (!/^\d+$/.test(v.trim())) return null
  const n = Number(v.trim())
  return n >= 1 ? n : null
}

/**
 * Sunucudaki kuralın istemci eşi (PC §3.3a): sorular quiz başına imleçle, etap sırasıyla alınır.
 * Sayı boşsa quiz'in kalanı alınır. Son etabın "ilk X geçer" alanı yok sayılır.
 */
export function checkStagePlan(rows: StageRow[], questionCounts: Record<string, number>): StagePlanCheck {
  const errors: Record<string, StageRowError> = {}
  const taken: Record<string, number> = {}
  const remaining: Record<string, number> = { ...questionCounts }
  rows.forEach((row, i) => {
    if (row.quizId === '') {
      errors[row.key] = 'quiz_required'
      return
    }
    const left = remaining[row.quizId] ?? 0
    let n = left
    if (row.questionCount.trim() !== '') {
      const parsed = positiveInt(row.questionCount)
      if (parsed === null) {
        errors[row.key] = 'count_invalid'
        return
      }
      if (parsed > left) {
        errors[row.key] = 'slice_overflow'
        return
      }
      n = parsed
    }
    if (n < 1) {
      errors[row.key] = 'stage_empty'
      return
    }
    remaining[row.quizId] = left - n
    taken[row.key] = n
    const last = i === rows.length - 1
    if (!last && row.advanceCount.trim() !== '' && positiveInt(row.advanceCount) === null) {
      errors[row.key] = 'advance_invalid'
    }
  })
  return { errors, taken }
}

/** Sunucu gövdesi: son etapta ilerleme yoktur; ilerleme yoksa puan taşınmaz. */
export function toStageInputs(rows: StageRow[]): CompetitionStageInput[] {
  return rows.map((row, i) => {
    const last = i === rows.length - 1
    const advance = last ? null : positiveInt(row.advanceCount)
    return {
      quiz_id: row.quizId,
      title: Object.fromEntries(Object.entries(row.title).filter(([, v]) => v.trim() !== '')),
      question_count: row.questionCount.trim() === '' ? null : positiveInt(row.questionCount),
      advance_count: advance,
      carry_points: advance !== null && row.carryPoints,
      answer_mode: row.answerMode === '' ? null : row.answerMode,
      scoring_rule: row.scoringRule,
    }
  })
}

export function moveRow(rows: StageRow[], from: number, to: number): StageRow[] {
  if (to < 0 || to >= rows.length || from === to) return rows
  const next = [...rows]
  const [item] = next.splice(from, 1)
  if (item !== undefined) next.splice(to, 0, item)
  return next
}
