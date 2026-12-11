import { parseDecimal } from '@/lib/decimal'
import type { AnswerMode, ImageLayout, Locale, Question, QuestionInput, QuizSlide, QuizTeam, SlideInput, StagePlanInput, TeamInput, TeamPatchInput } from '@/api/types'
import { TEAM_SHAPES } from '@/components/team/shapes'

import { pick, runeCount } from './studioLogic'

// Sunucu sınırları (PC §3.1, §3.5, §3.8, §3.9). İstemci yalnız aynasıdır; karar sunucuda.
export const MAX_STAGE_TITLE = 80
export const MAX_STAGES = 10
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
export const MAX_TEAMS_PER_GAME = 20
export const TEAM_COLORS: readonly string[] = Array.from({ length: 20 }, (_, i) => `team-${String(i + 1)}`)
export const TEAM_FILLS = ['solid', 'ring'] as const
export const DEFAULT_TIME = 20
export const DEFAULT_POINTS = 10

export type FieldCode =
  | 'required'
  | 'too_long'
  | 'not_integer'
  | 'out_of_range'
  | 'option_count'
  | 'correct_required'
  | 'value_required'
  | 'invalid_video_url'
  | 'video_range'
  | 'slide_empty'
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

/** `id` öğesini `toIndex` konumuna taşır (sürükle-bırak); yer değişmiyorsa null. */
export function moveTo(list: readonly string[], id: string, toIndex: number): string[] | null {
  const from = list.indexOf(id)
  if (from < 0 || toIndex < 0 || toIndex >= list.length || from === toIndex) return null
  const next = list.filter((x) => x !== id)
  next.splice(toIndex, 0, id)
  return next
}

// ---- Etap planı (Oyna diyaloğu; PC §3.5) ----

export interface PlanRow {
  /** Kararlı React anahtarı. */
  key: string
  title: Record<string, string>
  questionCount: string
  /** Boş = bu etaptan ilerleme yok. */
  advanceCount: string
  carry: boolean
}

let planSeq = 0

export function newPlanRow(questionCount: number): PlanRow {
  planSeq += 1
  return { key: `plan-${String(planSeq)}`, title: {}, questionCount: String(questionCount), advanceCount: '', carry: false }
}

export type PlanCode = 'title_required' | 'count_invalid' | 'sum_exceeds' | 'advance_invalid' | 'advance_last'
/** Satır anahtarı → hata kodu (`studio:play.plan_error.<kod>`). Sunucu kuralı aynasıdır; karar sunucuda. */
export type PlanErrors = Record<string, PlanCode>

/**
 * Tek etap (varsayılan) gönderilmez: sunucu `stages` yokken tek etap kurar. Birden çok satırda:
 * her satır başlık + ≥1 soru, toplam ≤ soru sayısı, ilerleme yalnız son olmayan etapta.
 */
export function validatePlan(rows: readonly PlanRow[], locales: readonly Locale[], def: Locale, totalQuestions: number): PlanErrors {
  const errors: PlanErrors = {}
  let sum = 0
  rows.forEach((r, i) => {
    const title = pick(r.title, locales)
    if (title[def] === undefined) errors[r.key] = 'title_required'
    const n = toInt(r.questionCount)
    if (n === null || n < 1) errors[r.key] ??= 'count_invalid'
    else sum += n
    if (r.advanceCount.trim() !== '') {
      const adv = toInt(r.advanceCount)
      if (adv === null || adv < 1) errors[r.key] ??= 'advance_invalid'
      else if (i === rows.length - 1) errors[r.key] ??= 'advance_last'
    }
  })
  if (sum > totalQuestions) {
    const last = rows[rows.length - 1]
    if (last !== undefined) errors[last.key] ??= 'sum_exceeds'
  }
  return errors
}

export function planPayload(rows: readonly PlanRow[], locales: readonly Locale[]): StagePlanInput[] {
  return rows.map((r) => {
    const adv = r.advanceCount.trim() === '' ? null : toInt(r.advanceCount)
    return {
      title: pick(r.title, locales),
      question_count: toInt(r.questionCount) ?? 0,
      advance_count: adv,
      carry_points: adv !== null && r.carry,
    }
  })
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

export function teamValues(team: QuizTeam | undefined, existingCount: number): TeamFormValues {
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
export function teamPatchPayload(v: TeamFormValues, locales: readonly Locale[], team: QuizTeam): TeamPatchInput {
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

export type QuestionType = 'multiple_choice' | 'true_false' | 'numeric'
export const QUESTION_TYPES: readonly QuestionType[] = ['multiple_choice', 'true_false', 'numeric']

/** Doğru/yanlış şıklarının sabit metinleri (sunucu da aynısını yazar; questiontypes.TrueFalseLabels). */
export const TRUE_FALSE_LABELS: readonly Record<string, string>[] = [
  { tr: 'Doğru', en: 'True' },
  { tr: 'Yanlış', en: 'False' },
]

export interface QuestionFormValues {
  type: QuestionType
  text: Record<string, string>
  passage: Record<string, string>
  explanation: Record<string, string>
  timeLimit: string
  points: string
  answerMode: AnswerMode | ''
  options: OptionValues[]
  /** Doğru işaretli şıkların anahtarları (en az bir; grup yine tek şık seçer). */
  correctKeys: string[]
  /** Değer tahmininin doğru sayısı (ham metin; virgül ya da nokta). */
  correctValue: string
  audioAssetId: string | null
  imageAssetId: string | null
  imageLayout: ImageLayout
  /** YouTube adresi ya da kimliği (boş = video yok); görselle birlikte olmaz. */
  videoUrl: string
  /** Saniye ya da dk:sn ("90", "1:30"); boş = baştan / sonuna kadar. */
  videoStart: string
  videoEnd: string
  videoAutoplay: boolean
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/

/** Sunucudaki ParseYouTubeID'nin aynası (anında geri bildirim için; karar sunucudadır). */
export function parseYouTubeId(raw: string): string | null {
  const s = raw.trim()
  if (YOUTUBE_ID.test(s)) return s
  let u: URL
  try {
    u = new URL(s.includes('://') ? s : `https://${s}`)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '')
  let id: string
  if (host === 'youtu.be') id = u.pathname.replace(/^\/+|\/+$/g, '')
  else if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    id =
      u.pathname === '/watch'
        ? (u.searchParams.get('v') ?? '')
        : (/^\/(?:shorts|embed|live|v)\/([^/]+)\/?$/.exec(u.pathname)?.[1] ?? '')
  } else return null
  return YOUTUBE_ID.test(id) ? id : null
}

/** "90" ya da "1:30" → saniye; boş → null; geçersiz → NaN. */
export function parseSeconds(raw: string): number | null {
  const s = raw.trim()
  if (s === '') return null
  const m = /^(?:(\d{1,4}):)?(\d{1,5})$/.exec(s)
  if (m === null) return Number.NaN
  const min = m[1] === undefined ? 0 : Number(m[1])
  const sec = Number(m[2])
  if (m[1] !== undefined && sec > 59) return Number.NaN
  return min * 60 + sec
}

/** Saniyeyi forma "dk:sn" olarak yazar (60 altı düz saniye). */
export function formatSeconds(n: number | null): string {
  if (n === null) return ''
  if (n < 60) return String(n)
  return `${String(Math.floor(n / 60))}:${String(n % 60).padStart(2, '0')}`
}

const VIDEO_MAX_SEC = 86400

let optionSeq = 0

export function newOption(): OptionValues {
  optionSeq += 1
  return { key: `new-${String(optionSeq)}`, text: {}, audioAssetId: null }
}

export function questionValues(q: Question | undefined): QuestionFormValues {
  if (q === undefined) {
    const options = [newOption(), newOption()]
    return {
      type: 'multiple_choice',
      text: {},
      passage: {},
      explanation: {},
      timeLimit: String(DEFAULT_TIME),
      points: String(DEFAULT_POINTS),
      answerMode: '',
      options,
      correctKeys: options[0] !== undefined ? [options[0].key] : [],
      correctValue: '',
      audioAssetId: null,
      imageAssetId: null,
      imageLayout: 'side',
      videoUrl: '',
      videoStart: '',
      videoEnd: '',
      videoAutoplay: false,
    }
  }
  const options = [...q.options].sort((a, b) => a.position - b.position)
  return {
    type: q.type === 'true_false' || q.type === 'numeric' ? q.type : 'multiple_choice',
    text: { ...q.text },
    passage: { ...q.passage },
    explanation: { ...q.explanation },
    timeLimit: String(q.time_limit_sec),
    points: String(q.points),
    answerMode: q.answer_mode ?? '',
    options: options.map((o) => ({ key: o.id, id: o.id, text: { ...o.text }, audioAssetId: o.audio_asset_id })),
    correctKeys: options.filter((o) => o.is_correct).map((o) => o.id),
    correctValue: q.correct_value !== undefined ? String(q.correct_value) : '',
    audioAssetId: q.audio_asset_id,
    imageAssetId: q.image_asset_id,
    imageLayout: q.image_layout,
    ...videoValues(q),
  }
}

export function validateQuestion(v: QuestionFormValues, locales: readonly Locale[], def: Locale): Errors {
  const errors: Errors = {}
  textErrors(errors, 'text', v.text, locales, def, MAX_QUESTION, true)
  textErrors(errors, 'passage', v.passage, locales, def, MAX_PASSAGE, false)
  textErrors(errors, 'explanation', v.explanation, locales, def, MAX_EXPLANATION, false)
  if (v.type === 'numeric') {
    // Değer tahmininde şık yoktur; yalnız doğru sayı gerekir.
    if (parseDecimal(v.correctValue) === null) errors.correct = 'value_required'
  } else {
    if (v.options.length < MIN_OPTIONS || v.options.length > MAX_OPTIONS) errors.options = 'option_count'
    // Doğru/yanlış şık metinleri sabittir (sunucu yazar); yalnız tek doğru şık gerekir.
    if (v.type === 'true_false') {
      if (v.correctKeys.length !== 1) errors.correct = 'correct_required'
    } else for (const o of v.options) textErrors(errors, `option.${o.key}`, o.text, locales, def, MAX_OPTION, true)
    if (!v.options.some((o) => v.correctKeys.includes(o.key))) errors.correct = 'correct_required'
  }
  const time = toInt(v.timeLimit)
  if (time === null) errors.time = 'not_integer'
  else if (time < TIME_MIN || time > TIME_MAX) errors.time = 'out_of_range'
  const pts = toInt(v.points)
  if (pts === null) errors.points = 'not_integer'
  else if (pts < POINTS_MIN || pts > POINTS_MAX) errors.points = 'out_of_range'
  videoErrors(errors, v)
  return errors
}

/** Video alanları (soru ve ara slaytta ortak). */
export type VideoValues = Pick<QuestionFormValues, 'videoUrl' | 'videoStart' | 'videoEnd' | 'videoAutoplay'>

function videoErrors(errors: Errors, v: VideoValues): void {
  if (v.videoUrl.trim() === '') return
  if (parseYouTubeId(v.videoUrl) === null) errors.video = 'invalid_video_url'
  const start = parseSeconds(v.videoStart)
  const end = parseSeconds(v.videoEnd)
  const bad = (n: number | null, min: number): boolean => n !== null && (Number.isNaN(n) || n < min || n > VIDEO_MAX_SEC)
  if (bad(start, 0) || bad(end, 1) || (start !== null && end !== null && end <= start)) errors.video_range = 'video_range'
}

function videoValues(x: { video_id: string | null; video_start_sec: number | null; video_end_sec: number | null; video_autoplay: boolean }): VideoValues {
  return {
    videoUrl: x.video_id === null ? '' : `https://youtu.be/${x.video_id}`,
    videoStart: formatSeconds(x.video_start_sec),
    videoEnd: formatSeconds(x.video_end_sec),
    videoAutoplay: x.video_autoplay,
  }
}

export const MAX_SLIDE_TITLE = 120

export interface SlideFormValues extends VideoValues {
  title: Record<string, string>
  imageAssetId: string | null
}

export function slideValues(s: QuizSlide | undefined): SlideFormValues {
  if (s === undefined) return { title: {}, imageAssetId: null, videoUrl: '', videoStart: '', videoEnd: '', videoAutoplay: false }
  return { title: { ...s.title }, imageAssetId: s.image_asset_id, ...videoValues(s) }
}

/** Başlık isteğe bağlı; başlık, görsel ya da videodan biri gerekir (sunucu: slide_empty). */
export function validateSlide(v: SlideFormValues, locales: readonly Locale[], def: Locale): Errors {
  const errors: Errors = {}
  textErrors(errors, 'title', v.title, locales, def, MAX_SLIDE_TITLE, false)
  videoErrors(errors, v)
  if (Object.keys(pick(v.title, locales)).length === 0 && v.imageAssetId === null && v.videoUrl.trim() === '') errors.slide = 'slide_empty'
  return errors
}

export function slidePayload(v: SlideFormValues, locales: readonly Locale[], afterQuestionId: string | null): SlideInput {
  return { after_question_id: afterQuestionId, title: pick(v.title, locales), image_asset_id: v.imageAssetId, ...videoPayload(v) }
}

/**
 * PUT tam değiştirmedir: medya kimlikleri (editörde seçilen ya da değişmeden kalan) ve şık kimlikleri
 * her zaman geri gönderilir; aksi halde kayıt sessizce medyasını ve şık geçmişini kaybederdi.
 */
export function questionPayload(v: QuestionFormValues, locales: readonly Locale[]): QuestionInput {
  return {
    type: v.type,
    ...(v.type === 'numeric' ? { correct_value: parseDecimal(v.correctValue) ?? 0 } : {}),
    text: pick(v.text, locales),
    passage: pick(v.passage, locales),
    explanation: pick(v.explanation, locales),
    time_limit_sec: toInt(v.timeLimit) ?? DEFAULT_TIME,
    points: toInt(v.points) ?? DEFAULT_POINTS,
    answer_mode: v.answerMode === '' ? null : v.answerMode,
    audio_asset_id: v.audioAssetId,
    image_asset_id: v.imageAssetId,
    image_layout: v.imageLayout,
    ...videoPayload(v),
    options: (v.type === 'numeric' ? [] : v.options).map((o) => {
      const opt: QuestionInput['options'][number] = {
        text: pick(o.text, locales),
        is_correct: v.correctKeys.includes(o.key),
        audio_asset_id: o.audioAssetId,
      }
      if (o.id !== undefined) opt.id = o.id
      return opt
    }),
  }
}

function videoPayload(v: VideoValues): Pick<SlideInput, 'video_url' | 'video_start_sec' | 'video_end_sec' | 'video_autoplay'> {
  const raw = v.videoUrl.trim()
  if (raw === '') return { video_url: '', video_start_sec: null, video_end_sec: null, video_autoplay: false }
  const num = (s: string): number | null => {
    const n = parseSeconds(s)
    return n === null || Number.isNaN(n) ? null : n
  }
  // Kimlik çıkarılabiliyorsa yalnız kimlik gönderilir: kayıt sonrası imza aynı kalır.
  return {
    video_url: parseYouTubeId(raw) ?? raw,
    video_start_sec: num(v.videoStart),
    video_end_sec: num(v.videoEnd),
    video_autoplay: v.videoAutoplay,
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
    if (v.type === 'multiple_choice' && v.options.some((o) => filled(o.text, def) && !filled(o.text, loc))) parts.push('options')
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

/**
 * Ara slaytı listede bir adım taşır (soru ve slaytların birleşik sırasında). Aynı gruptaki komşu slaytla
 * yer değiştirir; grup sınırında komşu soruyu aşar: yukarıda önceki sorunun (yoksa başın) grubunun sonuna,
 * aşağıda sonraki sorunun grubunun başına geçer. Sınırdaysa null.
 */
export function slideMove(
  questionIds: readonly string[],
  slides: readonly Pick<QuizSlide, 'id' | 'after_question_id' | 'position'>[],
  id: string,
  dir: -1 | 1,
): { after: string | null; position: number } | null {
  const s = slides.find((x) => x.id === id)
  if (s === undefined) return null
  const group = slides.filter((x) => x.after_question_id === s.after_question_id).sort((a, b) => a.position - b.position)
  const i = group.findIndex((x) => x.id === id)
  if (group[i + dir] !== undefined) return { after: s.after_question_id, position: i + dir }
  const qi = s.after_question_id === null ? -1 : questionIds.indexOf(s.after_question_id)
  if (dir === -1) {
    if (s.after_question_id === null) return null
    const after = questionIds[qi - 1] ?? null
    return { after, position: slides.filter((x) => x.after_question_id === after).length }
  }
  const next = questionIds[qi + 1]
  return next === undefined ? null : { after: next, position: 0 }
}

/**
 * Soru tipini değiştirir. Doğru/yanlışa geçerken ilk iki şık (kimlikleriyle; sunucu yeniden yaratmasın)
 * sabit metinlerle kalır ve ilki doğru işaretlenir; çoktan seçmeliye dönüşte şıklar düzenlenebilir kalır.
 */
export function withType(v: QuestionFormValues, type: QuestionType): QuestionFormValues {
  if (type === v.type) return v
  if (type !== 'true_false') return { ...v, type }
  const options = [0, 1].map((i) => ({ ...(v.options[i] ?? newOption()), text: { ...TRUE_FALSE_LABELS[i] }, audioAssetId: v.options[i]?.audioAssetId ?? null }))
  const first = options.find((o) => v.correctKeys.includes(o.key)) ?? options[0]
  return { ...v, type, options, correctKeys: first !== undefined ? [first.key] : [] }
}
