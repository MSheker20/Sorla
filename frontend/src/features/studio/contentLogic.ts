import type { AnswerMode, Locale, Question, QuestionInput, Stage, StageInput, StagePatchInput, Team, TeamInput, TeamPatchInput } from '@/api/types'
import { TEAM_SHAPES } from '@/components/team/shapes'

import { pick, runeCount } from './studioLogic'

// Sunucu sınırları (PC §3.1, §3.5, §3.8, §3.9). İstemci yalnız aynasıdır; karar sunucuda.
export const MAX_STAGE_TITLE = 80
export const MAX_TEAM_NAME = 80
export const MAX_QUESTION = 280
export const MAX_PASSAGE = 600
export const MAX_OPTION = 140
export const MAX_EXPLANATION = 1000
export const MIN_OPTIONS = 2
export const MAX_OPTIONS = 6
export const TIME_MIN = 5
export const TIME_MAX = 300
export const POINTS_MIN = 1
export const POINTS_MAX = 10000
export const MAX_ADVANCE = 20
export const MAX_TEAMS_PER_STAGE = 20
export const TEAM_COLORS: readonly string[] = Array.from({ length: 20 }, (_, i) => `team-${String(i + 1)}`)
export const TEAM_FILLS = ['solid', 'ring'] as const
export const DEFAULT_TIME = 20
export const DEFAULT_POINTS = 10
export const MAX_WITHDRAW_REASON = 200

export type FieldCode = 'required' | 'too_long' | 'not_integer' | 'out_of_range' | 'option_count' | 'one_correct'
/** Alan yolu → hata kodu (`studio:form.error.<kod>`). */
export type Errors = Record<string, FieldCode>

export function toInt(raw: string): number | null {
  const s = raw.trim()
  return /^-?\d+$/.test(s) ? Number(s) : null
}

/** Her içerik dili için uzunluk; varsayılan dil `required` ise boş olamaz. */
function textErrors(
  errors: Errors,
  prefix: string,
  map: Record<string, string>,
  locales: readonly Locale[],
  def: Locale,
  max: number,
  required: boolean,
): void {
  const text = pick(map, locales)
  if (required && text[def] === undefined) errors[`${prefix}.${def}`] = 'required'
  for (const [loc, v] of Object.entries(text)) if (runeCount(v) > max) errors[`${prefix}.${loc}`] = 'too_long'
}

/** `list` içinde `id` öğesini bir yer kaydırır; sınırdaysa null. Dönen liste sunucuya giden tam listedir. */
export function moveId(list: readonly string[], id: string, dir: -1 | 1): string[] | null {
  const i = list.indexOf(id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= list.length) return null
  const next = [...list]
  const a = next[i]
  const b = next[j]
  if (a === undefined || b === undefined) return null
  next[i] = b
  next[j] = a
  return next
}

// ---- Etap ----

export interface StageFormValues {
  title: Record<string, string>
  answerMode: AnswerMode | ''
  scoringRule: string
  advance: boolean
  advanceCount: string
  carry: boolean
}

export function stageValues(stage: Stage | undefined, defaultRule: string): StageFormValues {
  if (stage === undefined) return { title: {}, answerMode: '', scoringRule: defaultRule, advance: false, advanceCount: '1', carry: false }
  return {
    title: { ...stage.title },
    answerMode: stage.answer_mode ?? '',
    scoringRule: stage.scoring_rule,
    advance: stage.advance_count !== null,
    advanceCount: String(stage.advance_count ?? 1),
    carry: stage.carry_points,
  }
}

export function validateStage(v: StageFormValues, locales: readonly Locale[], def: Locale): Errors {
  const errors: Errors = {}
  textErrors(errors, 'title', v.title, locales, def, MAX_STAGE_TITLE, true)
  if (v.advance) {
    const n = toInt(v.advanceCount)
    if (n === null) errors.advance = 'not_integer'
    else if (n < 1 || n > MAX_ADVANCE) errors.advance = 'out_of_range'
  }
  return errors
}

/** `create`: boş cevap modu hiç gönderilmez; `patch`: miras için açıkça null gönderilir. */
export function stagePayload(v: StageFormValues, locales: readonly Locale[], mode: 'create' | 'patch'): StageInput & StagePatchInput {
  const out: StageInput = {
    title: pick(v.title, locales),
    scoring_rule: v.scoringRule,
    advance_count: v.advance ? toInt(v.advanceCount) : null,
    carry_points: v.advance && v.carry,
  }
  if (v.answerMode !== '') out.answer_mode = v.answerMode
  else if (mode === 'patch') out.answer_mode = null
  return out
}

// ---- Grup ----

export interface IdentityValues {
  auto: boolean
  color: string
  shape: string
  fill: 'solid' | 'ring'
}

/** PC §3.6 öneri formülü: grup i (0 tabanlı) → renk, şekil, dolgu. Sunucu boş kimliği kendisi seçer; burası elle seçime başlangıçtır. */
export function suggestIdentity(i: number): Omit<IdentityValues, 'auto'> {
  const n = ((i % 20) + 20) % 20
  return { color: TEAM_COLORS[n] ?? 'team-1', shape: TEAM_SHAPES[n % 10] ?? 'circle', fill: n < 10 ? 'solid' : 'ring' }
}

export interface TeamFormValues {
  name: Record<string, string>
  identity: IdentityValues
}

export function teamValues(team: Team | undefined, existingCount: number): TeamFormValues {
  if (team === undefined) return { name: {}, identity: { auto: true, ...suggestIdentity(existingCount) } }
  return {
    name: { ...team.name },
    identity: { auto: false, color: team.color, shape: team.shape, fill: team.fill === 'ring' ? 'ring' : 'solid' },
  }
}

export function validateTeam(v: TeamFormValues, locales: readonly Locale[], def: Locale): Errors {
  const errors: Errors = {}
  textErrors(errors, 'name', v.name, locales, def, MAX_TEAM_NAME, true)
  return errors
}

export function teamCreatePayload(v: TeamFormValues, locales: readonly Locale[]): TeamInput {
  const out: TeamInput = { name: pick(v.name, locales) }
  if (!v.identity.auto) {
    out.color = v.identity.color
    out.shape = v.identity.shape
    out.fill = v.identity.fill
  }
  return out
}

/** Yalnız değişen kimlik alanları gönderilir: sunucu değişmeyen alanda benzersizlik denetlemez (PC §8.4). */
export function teamPatchPayload(v: TeamFormValues, locales: readonly Locale[], team: Team): TeamPatchInput {
  const out: TeamPatchInput = { name: pick(v.name, locales) }
  if (v.identity.color !== team.color) out.color = v.identity.color
  if (v.identity.shape !== team.shape) out.shape = v.identity.shape
  if (v.identity.fill !== team.fill) out.fill = v.identity.fill
  return out
}

// ---- Soru ----

export interface OptionValues {
  /** Kararlı React anahtarı: kayıtlı şıkta sunucu kimliği. */
  key: string
  id?: string
  text: Record<string, string>
  audioAssetId: string | null
}

export interface QuestionFormValues {
  text: Record<string, string>
  passage: Record<string, string>
  explanation: Record<string, string>
  timeLimit: string
  points: string
  answerMode: AnswerMode | ''
  options: OptionValues[]
  correctKey: string
  audioAssetId: string | null
  imageAssetId: string | null
}

let optionSeq = 0

export function newOption(): OptionValues {
  optionSeq += 1
  return { key: `new-${String(optionSeq)}`, text: {}, audioAssetId: null }
}

export function questionValues(q: Question | undefined): QuestionFormValues {
  if (q === undefined) {
    const options = [newOption(), newOption()]
    return {
      text: {},
      passage: {},
      explanation: {},
      timeLimit: String(DEFAULT_TIME),
      points: String(DEFAULT_POINTS),
      answerMode: '',
      options,
      correctKey: options[0]?.key ?? '',
      audioAssetId: null,
      imageAssetId: null,
    }
  }
  const options = [...q.options].sort((a, b) => a.position - b.position)
  return {
    text: { ...q.text },
    passage: { ...q.passage },
    explanation: { ...q.explanation },
    timeLimit: String(q.time_limit_sec),
    points: String(q.points),
    answerMode: q.answer_mode ?? '',
    options: options.map((o) => ({ key: o.id, id: o.id, text: { ...o.text }, audioAssetId: o.audio_asset_id })),
    correctKey: options.find((o) => o.is_correct)?.id ?? '',
    audioAssetId: q.audio_asset_id,
    imageAssetId: q.image_asset_id,
  }
}

export function validateQuestion(v: QuestionFormValues, locales: readonly Locale[], def: Locale): Errors {
  const errors: Errors = {}
  textErrors(errors, 'text', v.text, locales, def, MAX_QUESTION, true)
  textErrors(errors, 'passage', v.passage, locales, def, MAX_PASSAGE, false)
  textErrors(errors, 'explanation', v.explanation, locales, def, MAX_EXPLANATION, false)
  if (v.options.length < MIN_OPTIONS || v.options.length > MAX_OPTIONS) errors.options = 'option_count'
  for (const o of v.options) textErrors(errors, `option.${o.key}`, o.text, locales, def, MAX_OPTION, true)
  if (!v.options.some((o) => o.key === v.correctKey)) errors.correct = 'one_correct'
  const time = toInt(v.timeLimit)
  if (time === null) errors.time = 'not_integer'
  else if (time < TIME_MIN || time > TIME_MAX) errors.time = 'out_of_range'
  const pts = toInt(v.points)
  if (pts === null) errors.points = 'not_integer'
  else if (pts < POINTS_MIN || pts > POINTS_MAX) errors.points = 'out_of_range'
  return errors
}

/**
 * PUT tam değiştirmedir: medya kimlikleri (editörde seçilen ya da değişmeden kalan) ve şık kimlikleri
 * her zaman geri gönderilir; aksi halde kayıt sessizce medyasını ve şık geçmişini kaybederdi.
 */
export function questionPayload(v: QuestionFormValues, locales: readonly Locale[]): QuestionInput {
  return {
    type: 'multiple_choice',
    text: pick(v.text, locales),
    passage: pick(v.passage, locales),
    explanation: pick(v.explanation, locales),
    time_limit_sec: toInt(v.timeLimit) ?? DEFAULT_TIME,
    points: toInt(v.points) ?? DEFAULT_POINTS,
    answer_mode: v.answerMode === '' ? null : v.answerMode,
    audio_asset_id: v.audioAssetId,
    image_asset_id: v.imageAssetId,
    options: v.options.map((o) => {
      const opt: QuestionInput['options'][number] = {
        text: pick(o.text, locales),
        is_correct: o.key === v.correctKey,
        audio_asset_id: o.audioAssetId,
      }
      if (o.id !== undefined) opt.id = o.id
      return opt
    }),
  }
}

export type MissingPart = 'text' | 'passage' | 'explanation' | 'options'

/** Varsayılan dilde dolu olup başka bir dilde eksik kalan parçalar (yalnız uyarı; kaydı engellemez). */
export function missingTranslations(
  v: QuestionFormValues,
  locales: readonly Locale[],
  def: Locale,
): { locale: Locale; parts: MissingPart[] }[] {
  const filled = (m: Record<string, string>, loc: string): boolean => (m[loc] ?? '').trim() !== ''
  const out: { locale: Locale; parts: MissingPart[] }[] = []
  for (const loc of locales) {
    if (loc === def) continue
    const parts: MissingPart[] = []
    if (filled(v.text, def) && !filled(v.text, loc)) parts.push('text')
    if (filled(v.passage, def) && !filled(v.passage, loc)) parts.push('passage')
    if (v.options.some((o) => filled(o.text, def) && !filled(o.text, loc))) parts.push('options')
    if (filled(v.explanation, def) && !filled(v.explanation, loc)) parts.push('explanation')
    if (parts.length > 0) out.push({ locale: loc, parts })
  }
  return out
}

export function optionLetter(index: number): string {
  return String.fromCharCode(65 + index)
}

/** Liste satırı için metin kısaltma. */
export function truncate(s: string, max: number): string {
  const chars = Array.from(s)
  return chars.length <= max ? s : `${chars.slice(0, max - 1).join('')}…`
}

/** Katılım kodunu `ABCD-EFGH` biçiminde gösterir (PC §9.4). Yalnız ekranda gösterilir; loglanmaz. */
export function formatJoinCode(raw: string): string {
  const c = raw.toUpperCase().replace(/[^0-9A-Z]/g, '')
  return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c
}
