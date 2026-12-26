import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useImperativeHandle, useRef, useState, type CSSProperties, type JSX, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { AnswerMode, ImageLayout, Locale, Question, QuestionValues, Quiz, TextSize } from '@/api/types'
import { Icon } from '@/components/Icon'
import { QUESTION_FONTS, questionFontFamily } from '@/lib/fonts'
import { optionTypes } from '@/lib/keyboard'
import { plainText } from '@/lib/richText'
import { fontCss } from '@/lib/theme'
import { OptionShape } from '@/components/OptionTile'
import { optionPos } from '@/components/optionPos'

import { amountRule, amountText } from './amount'
import { AmountPanel } from './AmountPanel'
import { ConfirmInline } from './ConfirmInline'
import {
  MAX_EXPLANATION,
  MAX_OPTION,
  MAX_OPTIONS,
  MAX_PASSAGE,
  LONG_QUESTION,
  MAX_QUESTION,
  MIN_OPTIONS,
  missingTranslations,
  newOption,
  hasAudio,
  optionLetter,
  questionPayload,
  QUESTION_TYPES,
  questionValues,
  toInt,
  validateQuestion,
  withType,
  type Errors,
  type OptionValues,
  type QuestionFormValues,
} from './contentLogic'
import { emphasisKeys } from './emphasis'
import { EmphasisBar } from './EmphasisBar'
import { RichField } from './RichField'
import { errorText, studioText } from './errorText'
import { LocalizedFields } from './LocalizedFields'
import { assetName, useMediaPages } from './mediaHooks'
import { MediaPicker } from './MediaParts'
import { QuestionLivePreview } from './QuestionLivePreview'
import { QuestionThemePanel } from './QuestionThemePanel'
import { Choices, QuestionToolbar, RangeApply, SettingRow, type Panel, type ToolButton } from './QuestionToolbar'
import { createQuestion, invalidateContent, listThemes, studioKeys, updateQuestion } from './studioApi'
import { ANSWER_MODES, quizMinutes, runeCount } from './studioLogic'
import { themeLook } from './themeCatalog'
import { previewTheme, themeValues } from './themeLogic'
import { btnIcon, btnSecondary, errorCls, helpCls, inputCls, labelCls, panelCls } from './ui'
import { VersusFields } from './VersusFields'
import { VideoFields } from './VideoFields'

const AUTOSAVE_MS = 800

/** Doğru işaretini açar/kapatır; birden çok doğru şık olabilir. */
function toggleKey(keys: readonly string[], key: string): string[] {
  return keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]
}
/** Sayfanın editöre ilettiği toplu değişiklik: açık sorunun formu da yeni değeri alır, kayıt eskisini geri yazmaz. */
export interface EditorHandle {
  adopt: (items: readonly QuestionValues[]) => void
}

const OPT_BTN = `${btnIcon} size-10.5 min-h-10.5 min-w-10.5 border-transparent`

interface QuestionEditorProps {
  quiz: Quiz
  /** Yoksa yeni soru: ilk geçerli durumda `POST` (afterId varsa onun arkasına), sonra `PUT`. */
  question?: Question
  afterId?: string
  /** Şeritteki sıra; yeni taslakta yok. */
  number?: number
  /** Quiz'in kayıtlı soruları (önizlemedeki sıra, süre ve puan payı). */
  questions: readonly Question[]
  /** Sunucu soruyu yazınca (ilk kayıtta `created`) çağrılır; üst bileşen seçimi/önbelleği günceller. */
  onSaved: (saved: Question, created: boolean) => void
  /** Açık panel ve önizleme soru değişse de sürer; bu yüzden sayfada durur. */
  panel: Panel | null
  onPanel: (panel: Panel | null) => void
  preview: boolean
  onPreview: (on: boolean) => void
  /** Kayıt durumunun çizildiği yer (sayfa başlığı). */
  status: HTMLElement | null
  /** Süren bir taşıma/silme/toplu yazma var. */
  busy: boolean
  onDuplicate: () => void
  onRemove: () => void
  onTheme: (themeId: string | null) => Promise<unknown>
  /** Panelin değerini `first`–`last` sorularına yazar. */
  onRange: (value: Omit<QuestionValues, 'id'>, first: number, last: number) => void
  ref?: Ref<EditorHandle>
  /** Editör bırakılırsa kaybolacak değişiklik var mı (geçersiz ya da kaydı başarısız); sayfa onay ister. */
  onUnsafeChange?: (unsafe: boolean) => void
}

/** Kayıt imzası: şık kimlikleri hariç yük; kimlik dolunca "değişti" sayılmaz. */
function signature(v: QuestionFormValues, locales: readonly string[]): string {
  const p = questionPayload(v, locales)
  return JSON.stringify({ ...p, options: p.options.map((o) => [o.text, o.is_correct, o.audio_asset_id, o.audio_start_sec, o.audio_end_sec]) })
}

/**
 * Soru editörü (DESIGN §5.4, onaylı prototip): kartta soru metni ve tek satırlık şıklar, yanında önizleme, altta
 * araç çubuğu. Otomatik kayıt: değişiklik 800 ms durunca ya da bileşen sökülünce (soru şeridi değişince) `PUT`;
 * geçersiz durum (zorunlu alan boş vb.) kaydedilmez ve uyarı gösterilir.
 */
export function QuestionEditor({ quiz, question, afterId, number, questions, onSaved, panel, onPanel, preview, onPreview, status: statusSlot, busy, onDuplicate, onRemove, onTheme, onRange, onUnsafeChange, ref }: QuestionEditorProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const uid = useId()
  const qc = useQueryClient()
  const locales = quiz.content_locales
  const def = quiz.default_locale
  const [values, setValues] = useState<QuestionFormValues>(() => questionValues(question))
  const [savedSig, setSavedSig] = useState(() => signature(questionValues(question), locales))
  const [savedId, setSavedId] = useState<string | null>(question?.id ?? null)
  const [saving, setSaving] = useState(false)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [attempted, setAttempted] = useState(false)
  const [lang, setLang] = useState<Locale>(def)
  const [audioOpen, setAudioOpen] = useState<string | null>(null)
  // Medya / Daha fazla panelinde açık satır.
  const [row, setRow] = useState<string | null>(null)
  // Kalın/italik düğmeleri odaktaki alana uygulanır: soru metni ya da bir şık (`option` anahtarı).
  const [rich, setRich] = useState<{ fieldId: string; option: string | null } | null>(null)
  const latest = useRef(values)
  const lastSig = useRef(savedSig)
  const idRef = useRef(savedId)
  const running = useRef(false)
  const rerun = useRef(false)
  const runRef = useRef<() => Promise<void>>(() => Promise.resolve())
  const themeId = question?.theme_id ?? quiz.theme_id
  const themes = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false, enabled: themeId !== null })
  const theme = themes.data?.find((th) => th.id === themeId)
  const themeFont = theme === undefined ? null : fontCss(previewTheme(themeValues(theme)))
  // Metin alanları sorunun yazı tipiyle yazılır (RichField `--f-rich` okur).
  const fieldFont = questionFontFamily(values.font) ?? themeFont?.sans
  const dyn = (key: string, opts?: Record<string, unknown>): string => studioText(i18n, key, opts)
  const patch = (p: Partial<QuestionFormValues>): void => {
    setValues((v) => ({ ...v, ...p }))
  }
  const setOptionText = (key: string, text: string): void => {
    patch({ options: values.options.map((x) => (x.key === key ? { ...x, text: { ...x.text, [lang]: text } } : x)) })
  }

  // Çalışırken gelen yeni istek bayrağı; döngü koşulunda daralmasın diye işlevle okunur.
  const wantsRerun = (): boolean => rerun.current
  const run = async (): Promise<void> => {
    if (running.current) {
      rerun.current = true
      return
    }
    running.current = true
    try {
      do {
        rerun.current = false
        const v = latest.current
        const sig = signature(v, locales)
        if (sig === lastSig.current) break
        if (Object.keys(validateQuestion(v, locales, def)).length > 0) {
          setAttempted(true)
          break
        }
        setSaving(true)
        setErrorCode(null)
        const payload = questionPayload(v, locales)
        const id = idRef.current
        const created = id === null
        const saved = created
          ? await createQuestion(quiz.id, afterId !== undefined ? { ...payload, after_question_id: afterId } : payload)
          : await updateQuestion(id, payload)
        idRef.current = saved.id
        lastSig.current = sig
        setSavedId(saved.id)
        setSavedSig(sig)
        // Yeni şıklara sunucu kimliği verilir: sonraki PUT şıkları yeniden yaratmaz.
        const sorted = [...saved.options].sort((a, b) => a.position - b.position)
        setValues((cur) =>
          cur.options.length === sorted.length ? { ...cur, options: cur.options.map((o, i) => (o.id === undefined ? { ...o, id: sorted[i]?.id } : o)) } : cur,
        )
        await invalidateContent(qc, quiz.id, [studioKeys.questions(quiz.id)])
        onSaved(saved, created)
      }
      while (wantsRerun())
    } catch (err) {
      setErrorCode(isApiError(err) ? err.code : 'unknown')
    } finally {
      running.current = false
      setSaving(false)
    }
  }

  useEffect(() => {
    latest.current = values
    runRef.current = run
  })
  useEffect(() => {
    if (signature(values, locales) === lastSig.current) return undefined
    const timer = setTimeout(() => {
      void runRef.current()
    }, AUTOSAVE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [values, locales])
  // Soru şeridi değişince (bileşen sökülünce) bekleyen değişiklik hemen yazılır.
  useEffect(
    () => () => {
      void runRef.current()
    },
    [],
  )

  const errors: Errors = validateQuestion(values, locales, def)
  const invalid = Object.keys(errors).length > 0
  const dirty = signature(values, locales) !== savedSig
  const shown: Errors = attempted ? errors : {}
  // Geçerli değişiklik söküm sırasında yazılır (yukarıda); geçersiz ya da hata almış olan yazılamaz.
  const unsafe = (dirty && invalid) || errorCode !== null
  useEffect(() => {
    onUnsafeChange?.(unsafe)
    return () => {
      onUnsafeChange?.(false)
    }
  }, [unsafe, onUnsafeChange])
  const status = saving ? 'saving' : errorCode !== null ? 'error' : dirty ? (invalid ? 'invalid' : 'dirty') : savedId === null ? 'new' : 'saved'
  const missing = missingTranslations(values, locales, def)
  const hasVideo = values.videoUrl.trim() !== ''
  const letterCode = (e: KeyboardEvent): number => {
    const m = /^Digit([1-6])$/.exec(e.code)
    return m?.[1] !== undefined ? Number(m[1]) - 1 : -1
  }

  const missingIn = new Set(missing.map((m) => m.locale))
  const patchOption = (key: string, p: Partial<OptionValues>): void => {
    patch({ options: values.options.map((x) => (x.key === key ? { ...x, ...p } : x)) })
  }
  const toggleAudio = (key: string): void => {
    setAudioOpen((cur) => (cur === key ? null : key))
  }

  useImperativeHandle(ref, () => ({
    adopt: (items) => {
      const it = items.find((x) => x.id === idRef.current)
      if (it === undefined) return
      const next: QuestionFormValues = {
        ...latest.current,
        ...(it.time_limit_sec !== undefined ? { timeLimit: String(it.time_limit_sec) } : {}),
        ...(it.points !== undefined ? { points: String(it.points) } : {}),
      }
      if (signature(latest.current, locales) === lastSig.current) {
        lastSig.current = signature(next, locales)
        setSavedSig(lastSig.current)
      }
      latest.current = next
      setValues(next)
    },
  }))

  const has = (prefix: string): boolean => Object.keys(shown).some((k) => k.startsWith(prefix))
  const versus = values.type === 'versus'
  const rules = { time: amountRule('time', versus), points: amountRule('points', versus) }
  const time = toInt(values.timeLimit) ?? rules.time.def
  const points = toInt(values.points) ?? rules.points.def
  const others = questions.filter((q) => q.id !== savedId)
  const total = questions.length
  const quizPoints = others.reduce((sum, q) => sum + (q.type === 'versus' ? 0 : q.points), points)
  const share = Math.round((points / quizPoints) * 100)
  const look = themeLook(i18n, theme)
  const ownTheme = question !== undefined && question.theme_id !== null
  const images = useMediaPages('image', panel === 'media')
  const audios = useMediaPages('audio', panel === 'media')
  const mediaName = (pages: typeof images, id: string | null): string => {
    const asset = pages.data?.pages.flatMap((x) => x.items).find((x) => x.id === id)
    return id === null ? t('question.none') : asset === undefined ? t('question.chosen') : assetName(asset)
  }
  const textRow = (map: Record<string, string>): string => plainText(map[lang] ?? '').trim() || t('question.none')
  const hasMedia = values.imageAssetId !== null || hasAudio(values) || hasVideo
  const amount = (kind: 'time' | 'points', n: number): string => amountText(i18n, kind, n)
  const shortTime = time >= 60 && time % 60 > 0 ? t('amount.min', { n: `${String(Math.floor(time / 60))}:${String(time % 60).padStart(2, '0')}` }) : amount('time', time)
  const timeName = t(versus ? 'amount.vote_time' : 'amount.time')
  const allTools: ToolButton[] = [
    { id: 'time', icon: 'clock', label: shortTime, name: `${timeName}: ${amount('time', time)}` },
    { id: 'points', icon: 'star', label: amount('points', points), name: `${t('amount.points')}: ${amount('points', points)}` },
    { id: 'media', icon: 'photo', label: `${t('question.chip_media')}${hasMedia ? ' ●' : ''}`, name: t('question.chip_media'), warn: has('video') || has('audio') },
    { id: 'theme', icon: 'palette', label: ownTheme ? look.name : t('form.theme'), name: ownTheme ? `${t('form.theme')}: ${look.name}` : t('form.theme') },
    { id: 'more', icon: 'dots', label: t('question.chip_more'), short: t('question.chip_more_short'), warn: has('explanation') || has('passage') },
  ]
  // Oylama puansızdır ve soru medyası almaz.
  const tools = versus ? allTools.filter(({ id }) => id !== 'points' && id !== 'media') : allTools
  const open = tools.some(({ id }) => id === panel) ? panel : null
  const rowProps = (id: string): { open: boolean; onToggle: () => void } => ({
    open: row === id,
    onToggle: () => {
      setRow((cur) => (cur === id ? null : id))
    },
  })
  const range = (value: Omit<QuestionValues, 'id'>): ReactNode =>
    total > 1 && (
      <RangeApply
        key={panel}
        total={total}
        from={Math.min(number ?? total, total)}
        pending={busy}
        onApply={(first, last) => {
          onRange(value, first, last)
        }}
      />
    )
  const resetTo = (kind: 'time' | 'points', n: number): ReactNode =>
    n !== rules[kind].def && (
      <button
        type="button"
        className={btnSecondary}
        onClick={() => {
          patch(kind === 'time' ? { timeLimit: String(rules.time.def) } : { points: String(rules.points.def) })
        }}
      >
        {t('amount.default', { value: amount(kind, rules[kind].def) })}
      </button>
    )
  const titles: Record<Panel, string> = { time: timeName, points: t('amount.points'), media: t('question.chip_media'), theme: t('question_theme.label'), more: t('question.chip_more') }
  const extras: Partial<Record<Panel, ReactNode>> = {
    time: resetTo('time', time),
    points: resetTo('points', points),
    theme: question !== undefined &&
      (ownTheme ? (
        <button type="button" className={btnSecondary} disabled={busy} onClick={() => void onTheme(null)}>
          {t('question_theme.reset')}
        </button>
      ) : (
        <span className={helpCls}>{t('question_theme.inherited')}</span>
      )),
  }
  const audioStartNames: readonly (readonly ['auto' | 'host', string])[] = [
    ['auto', t('question.audio_playback_auto')],
    ['host', t('question.video_playback_host')],
  ]
  const layoutNames: readonly (readonly [ImageLayout, string])[] = [
    ['side', t('question.image_layout_side')],
    ['below', t('question.image_layout_below')],
    ['media', t('question.image_layout_media')],
  ]
  const sizes: readonly (readonly [TextSize, string])[] = [
    ['normal', t('question.text_size_normal')],
    ['large', t('question.text_size_large')],
    ['huge', t('question.text_size_huge')],
  ]
  const fonts = QUESTION_FONTS.map((f) => [f, f === 'theme' ? t('question.font_theme') : dyn(`theme.font_${f}`)] as const)
  const modes: readonly (readonly [AnswerMode | '', string])[] = [
    ['', t('question.inherit', { mode: dyn(`answer_mode.${quiz.answer_mode}`) })],
    ...ANSWER_MODES.map((m) => [m, dyn(`answer_mode.${m}`)] as const),
  ]
  const nameOf = <T extends string>(list: readonly (readonly [T, string])[], v: T): string => list.find(([x]) => x === v)?.[1] ?? ''

  return (
    <div
      role="group"
      aria-label={savedId === null ? t('question.new') : t('question.edit')}
      className="w-full min-w-0"
      style={fieldFont == null ? undefined : ({ '--f-rich': fieldFont } as CSSProperties)}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
          e.preventDefault()
          void run()
        } else if (e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && letterCode(e) >= 0 && !optionTypes(e)) {
          const opt = values.options[letterCode(e)]
          if (opt !== undefined && values.type !== 'versus') {
            e.preventDefault()
            patch({ correctKeys: toggleKey(values.correctKeys, opt.key) })
          }
        }
      }}
    >
      {themeFont !== null && themeFont.faces !== '' && <style>{themeFont.faces}</style>}
      {statusSlot !== null &&
        createPortal(
          <>
            <span aria-hidden="true"> · </span>
            <span role="status" aria-live="polite" className={status === 'error' || status === 'invalid' ? 'font-semibold text-warn' : ''}>
              {t(`editor.status.${status}`)}
              {status === 'error' && errorCode !== null && `: ${errorText(i18n, errorCode)}`}
            </span>
            {status === 'error' && (
              <button
                type="button"
                className="ml-2 min-h-6.5 font-bold text-ink underline underline-offset-4"
                onClick={() => {
                  void run()
                }}
              >
                {t('editor.retry')}
              </button>
            )}
          </>,
          statusSlot,
        )}
      <div className={`grid items-start gap-4 ${preview ? 'min-[66.25rem]:grid-cols-[minmax(0,1fr)_minmax(18rem,42%)]' : ''}`}>
        <div
          className={`${panelCls} @container flex min-w-0 flex-col gap-3 p-4.5!`}
          onBlur={(e) => {
            if (e.relatedTarget?.closest('[data-emphasis]') == null) setRich(null)
          }}
        >
          <div className="flex min-h-11 flex-wrap items-center gap-2">
            <span className="flex-1 text-sm text-ink-muted" aria-hidden="true">
              {number === undefined ? t('question.new') : t('question.number', { n: number })}
            </span>
            {rich !== null && (
              <span data-emphasis="" className="contents">
                <EmphasisBar
                  fieldId={rich.fieldId}
                  label={rich.option === null ? t('question.part.text') : t('question.option_n', { letter: optionLetter(values.options.findIndex((o) => o.key === rich.option)) })}
                  onChange={(text) => {
                    if (rich.option === null) patch({ text: { ...values.text, [lang]: text } })
                    else setOptionText(rich.option, text)
                  }}
                />
              </span>
            )}
            {locales.length > 1 && (
              <div role="group" aria-label={t('editor.content_language')} className="flex gap-1.5">
                {locales.map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    aria-pressed={loc === lang}
                    className={`${btnSecondary} px-3 aria-pressed:border-transparent aria-pressed:bg-ink aria-pressed:text-paper`}
                    onClick={() => {
                      setLang(loc)
                    }}
                  >
                    {dyn(`locale.${loc}`)}
                    {missingIn.has(loc) ? ` · ${t('editor.lang_missing')}` : ''}
                  </button>
                ))}
              </div>
            )}
          </div>
          <LocalizedFields
            labelKey="question.text_in"
            locales={locales}
            defaultLocale={def}
            only={lang}
            values={values.text}
            onChange={(text) => {
              patch({ text })
            }}
            max={MAX_QUESTION}
            errorPrefix="text"
            rich
            bare
            onFocus={(fieldId) => {
              setRich({ fieldId, option: null })
            }}
            errors={shown}
            required
            multiline
            rows={2}
            labelClassName="sr-only"
            fieldClassName="min-h-23 w-full resize-y rounded-1 bg-transparent text-[1.375rem] leading-tight font-bold text-ink outline-offset-4 placeholder:text-ink-muted"
          />
          {locales.some((l) => runeCount(values.text[l] ?? '') > LONG_QUESTION) && <p className={helpCls}>{t('question.long_hint')}</p>}
        {versus ? (
          <VersusFields values={values} lang={lang} defaultLocale={def} errors={shown} onChange={patch} />
        ) : values.type === 'numeric' ? (
          <div className="flex flex-col gap-2">
            <label htmlFor={`${uid}-value`} className={labelCls}>
              {t('question.correct_value')}
            </label>
            <input
              id={`${uid}-value`}
              type="text"
              inputMode="decimal"
              className={`${inputCls} max-w-60 tabular-nums`}
              value={values.correctValue}
              aria-invalid={shown.correct !== undefined}
              aria-describedby={`${uid}-value-help`}
              onChange={(e) => {
                patch({ correctValue: e.target.value })
              }}
            />
            <p id={`${uid}-value-help`} className="text-sm text-ink-muted">
              {t('question.correct_value_help')}
            </p>
            {shown.correct !== undefined && <p className={errorCls}>{dyn(`form.error.${shown.correct}`)}</p>}
          </div>
        ) : values.type === 'true_false' ? (
          <fieldset className="flex flex-col gap-3">
            <legend className="pb-2 text-sm text-ink-muted">{t('question.tf_answer')}</legend>
            <div className="flex flex-wrap gap-3">
              {values.options.map((o, i) => {
                const correct = values.correctKeys.includes(o.key)
                return (
                  <button
                    key={o.key}
                    type="button"
                    aria-pressed={correct}
                    className={`${btnSecondary} px-6 text-md ${correct ? 'border-transparent bg-ok text-on-status hover:bg-ok' : ''}`}
                    onClick={() => {
                      patch({ correctKeys: [o.key] })
                    }}
                  >
                    {correct && <Icon name="check" className="size-4.5" />}
                    {t(i === 0 ? 'question.tf_true' : 'question.tf_false')}
                  </button>
                )
              })}
            </div>
            {shown.correct !== undefined && <p className={errorCls}>{dyn(`form.error.${shown.correct}`)}</p>}
          </fieldset>
        ) : (
            <fieldset className="flex flex-col gap-2.5" aria-describedby={`${uid}-opts-help`}>
              <legend className="sr-only">{t('question.options')}</legend>
              <p id={`${uid}-opts-help`} className="sr-only">
                {t('question.options_help', { min: MIN_OPTIONS, max: MAX_OPTIONS })} {t('question.correct_private')}
              </p>
              {values.options.map((o, i) => {
                const letter = optionLetter(i)
                const correct = values.correctKeys.includes(o.key)
                const fieldId = `${uid}-opt-${o.key}`
                const code = shown[`option.${o.key}.${lang}`]
                const hasAudio = o.audioAssetId !== null
                const required = lang === def ? ` (${t('form.required')})` : ''
                return (
                  <div key={o.key} role="group" aria-label={t('question.option_n', { letter })} className="flex flex-col gap-2">
                    <div className={`flex items-center gap-1 rounded-2 border-(length:--bw-1) p-1.5 pl-2 ${correct ? 'border-ok bg-ok/12' : 'border-edge bg-paper'}`}>
                      <span
                        aria-hidden="true"
                        data-opt={String(optionPos(i))}
                        className="mr-1 flex size-8.5 shrink-0 items-center justify-center gap-0.5 rounded-1 bg-opt text-sm font-bold text-opt-on"
                      >
                        <OptionShape index={i} size="0.75rem" />
                        {letter}
                      </span>
                      <RichField
                        id={fieldId}
                        lang={lang}
                        value={o.text[lang] ?? ''}
                        placeholder={t('question.option_n', { letter })}
                        aria-label={`${t('question.option_in', { letter, language: dyn(`locale.${lang}`) })}${required}`}
                        aria-invalid={code !== undefined}
                        aria-describedby={code !== undefined ? `${fieldId}-msg` : undefined}
                        wrapperClassName="min-w-0 flex-1"
                        className="min-h-10.5 rounded-1 bg-transparent px-1 text-md font-semibold text-ink placeholder:text-ink-muted"
                        onChange={(e) => {
                          setOptionText(o.key, e.target.value)
                        }}
                        onKeyDown={(e) => {
                          emphasisKeys(e, (text) => {
                            setOptionText(o.key, text)
                          })
                        }}
                        onFocus={() => {
                          setRich({ fieldId, option: o.key })
                        }}
                      />
                      <button
                        type="button"
                        className={`${OPT_BTN} ${hasAudio ? 'text-accent!' : ''}`}
                        aria-expanded={audioOpen === o.key}
                        aria-label={t('question.option_audio', { letter })}
                        onClick={() => {
                          toggleAudio(o.key)
                        }}
                      >
                        <Icon name="volume" />
                      </button>
                      <button
                        type="button"
                        aria-pressed={correct}
                        aria-label={t('question.correct_n', { letter })}
                        aria-keyshortcuts={`Alt+${String(i + 1)}`}
                        className={`${OPT_BTN} ${correct ? 'w-auto bg-ok px-3 text-on-status hover:bg-ok @max-[24rem]:w-10.5 @max-[24rem]:px-0' : ''}`}
                        onClick={() => {
                          patch({ correctKeys: toggleKey(values.correctKeys, o.key) })
                        }}
                      >
                        <Icon name="check" />
                        {correct && <span className="@max-[24rem]:hidden">{t('question.correct_mark')}</span>}
                      </button>
                      <button
                        type="button"
                        className={OPT_BTN}
                        disabled={values.options.length <= MIN_OPTIONS}
                        aria-label={t('question.remove_option', { letter })}
                        onClick={() => {
                          const rest = values.options.filter((x) => x.key !== o.key)
                          const keys = values.correctKeys.filter((k) => k !== o.key)
                          patch({ options: rest, correctKeys: keys.length > 0 || rest[0] === undefined ? keys : [rest[0].key] })
                        }}
                      >
                        <Icon name="x" />
                      </button>
                    </div>
                    {code !== undefined && (
                      <p id={`${fieldId}-msg`} className={errorCls}>
                        {dyn(`form.error.${code}`, { max: MAX_OPTION })}
                      </p>
                    )}
                    {(audioOpen === o.key || shown[`option_audio.${o.key}`] !== undefined) && (
                      <MediaPicker
                        kind="audio"
                        label={t('question.option_audio', { letter })}
                        value={o.audioAssetId}
                        onChange={(id) => {
                          patchOption(o.key, { audioAssetId: id, audioStart: '', audioEnd: '' })
                        }}
                        trim={{
                          range: { start: o.audioStart, end: o.audioEnd },
                          invalid: shown[`option_audio.${o.key}`] !== undefined,
                          onChange: ({ start, end }) => {
                            patchOption(o.key, { audioStart: start, audioEnd: end })
                          },
                        }}
                      />
                    )}
                  </div>
                )
              })}
              {shown.options !== undefined && <p className={errorCls}>{dyn(`form.error.${shown.options}`, { min: MIN_OPTIONS, max: MAX_OPTIONS })}</p>}
              {shown.correct !== undefined && <p className={errorCls}>{dyn(`form.error.${shown.correct}`)}</p>}
            </fieldset>
          )}
          <div aria-live="polite">
            {missing.map((m) => (
              <p key={m.locale} className="text-sm font-semibold text-warn">
                {t('question.missing_translation', {
                  language: dyn(`locale.${m.locale}`),
                  parts: m.parts.map((p) => dyn(`question.part.${p}`)).join(', '),
                })}
              </p>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {values.type === 'multiple_choice' && (
              <button
                type="button"
                className={btnSecondary}
                disabled={values.options.length >= MAX_OPTIONS}
                onClick={() => {
                  patch({ options: [...values.options, newOption()] })
                }}
              >
                <Icon name="plus" className="size-4.5" />
                {t('question.add_option')}
              </button>
            )}
            <span className="flex-1" />
            {savedId !== null && (
              <>
                <button
                  type="button"
                  className={btnIcon}
                  disabled={busy || dirty}
                  aria-label={t('question.duplicate_long')}
                  title={t('question.duplicate_long')}
                  aria-keyshortcuts="Alt+D"
                  onClick={onDuplicate}
                >
                  <Icon name="copy" />
                </button>
                <ConfirmInline
                  icon="trash"
                  label={t('question.delete_long')}
                  message={t('question.delete_confirm', { n: number ?? total })}
                  confirmLabel={t('question.delete_yes')}
                  pending={busy}
                  onConfirm={onRemove}
                />
              </>
            )}
          </div>
        </div>
        {preview && (
          <QuestionLivePreview quiz={quiz} themeId={themeId} themeName={look.name} values={values} lang={lang} ordinal={number ?? total + 1} total={number === undefined ? total + 1 : total} />
        )}
      </div>

      <QuestionToolbar tools={tools} panel={open} onPanel={onPanel} preview={preview} onPreview={onPreview} title={open === null ? '' : titles[open]} extra={open === null ? undefined : extras[open]}>
        {open === 'time' && (
          <>
            <AmountPanel
              kind="time"
              name={timeName}
              rule={rules.time}
              value={time}
              onChange={(n) => {
                patch({ timeLimit: String(n) })
              }}
              note={t('amount.time_note', { n: quizMinutes([...others, { time_limit_sec: time }]) })}
            />
            {range({ time_limit_sec: time })}
          </>
        )}
        {open === 'points' && (
          <>
            <AmountPanel
              kind="points"
              name={t('amount.points')}
              rule={rules.points}
              value={points}
              onChange={(n) => {
                patch({ points: String(n) })
              }}
              note={t('amount.points_note', { total: amount('points', quizPoints), share: share < 1 ? '<1' : share })}
            />
            {range({ points })}
          </>
        )}
        {open === 'media' && (
          <>
            <SettingRow icon="photo" label={t('slide.image')} value={mediaName(images, values.imageAssetId)} {...rowProps('image')}>
              {hasVideo ? (
                <p className={helpCls}>{t('question.image_or_video')}</p>
              ) : (
                <MediaPicker
                  kind="image"
                  label={t('question.image')}
                  value={values.imageAssetId}
                  onChange={(id) => {
                    patch({ imageAssetId: id })
                  }}
                />
              )}
            </SettingRow>
            <SettingRow icon="brand-youtube" label={t('question.video')} value={hasVideo ? values.videoUrl : t('question.none')} warn={has('video')} {...rowProps('video')}>
              {values.imageAssetId !== null ? <p className={helpCls}>{t('question.video_or_image')}</p> : <VideoFields values={values} errors={shown} onChange={patch} />}
            </SettingRow>
            {(values.imageAssetId !== null || hasVideo) && (
              <SettingRow icon="layout-columns" label={t('question.image_layout')} value={nameOf(layoutNames, values.imageLayout)} {...rowProps('layout')}>
                <Choices
                  label={t('question.image_layout')}
                  value={values.imageLayout}
                  options={layoutNames}
                  onChange={(imageLayout) => {
                    patch({ imageLayout })
                  }}
                />
                {values.imageLayout === 'media' && Object.values(values.passage).some((x) => x.trim() !== '') && (
                  <p className={helpCls}>{t('question.image_layout_media_passage')}</p>
                )}
              </SettingRow>
            )}
            <SettingRow icon="volume" label={t('question.audio')} value={mediaName(audios, values.audioAssetId)} warn={has('audio')} {...rowProps('audio')}>
              <MediaPicker
                kind="audio"
                label={t('question.audio')}
                value={values.audioAssetId}
                onChange={(id) => {
                  patch({ audioAssetId: id, audioStart: '', audioEnd: '' })
                }}
                trim={{
                  range: { start: values.audioStart, end: values.audioEnd },
                  invalid: shown.audio_range !== undefined,
                  onChange: ({ start, end }) => {
                    patch({ audioStart: start, audioEnd: end })
                  },
                }}
              />
            </SettingRow>
            {hasAudio(values) && (
              <SettingRow icon="player-play" label={t('question.audio_playback')} value={nameOf(audioStartNames, values.audioManual ? 'host' : 'auto')} {...rowProps('audio-start')}>
                <Choices
                  label={t('question.audio_playback')}
                  value={values.audioManual ? 'host' : 'auto'}
                  options={audioStartNames}
                  onChange={(mode) => {
                    patch({ audioManual: mode === 'host' })
                  }}
                />
              </SettingRow>
            )}
          </>
        )}
        {open === 'theme' &&
          (question === undefined ? (
            <p className={helpCls}>{t('question_theme.save_first')}</p>
          ) : (
            <>
              <QuestionThemePanel
                themeId={themeId}
                text={plainText(values.text[lang] ?? '')}
                options={values.type === 'multiple_choice' ? values.options.slice(0, 4).map((o) => plainText(o.text[lang] ?? '')) : []}
                onPick={onTheme}
              />
              <p className={`${helpCls} mt-3`}>{t('question_theme.help')}</p>
              {range({ theme_id: question.theme_id })}
            </>
          ))}
        {open === 'more' && (
          <>
            <SettingRow icon="list-check" label={t('question.type')} value={t(`question.types.${values.type}`)} {...rowProps('type')}>
              <Choices
                label={t('question.type')}
                value={values.type}
                options={QUESTION_TYPES.map((x) => [x, t(`question.types.${x}`)] as const)}
                onChange={(type) => {
                  setValues((v) => withType(v, type))
                }}
              />
            </SettingRow>
            <SettingRow icon="text-size" label={t('question.text_size')} value={nameOf(sizes, values.textSize)} {...rowProps('size')}>
              <Choices
                label={t('question.text_size')}
                value={values.textSize}
                options={sizes}
                onChange={(textSize) => {
                  patch({ textSize })
                }}
              />
            </SettingRow>
            <SettingRow icon="typography" label={t('question.font')} value={nameOf(fonts, values.font)} {...rowProps('font')}>
              <Choices
                label={t('question.font')}
                value={values.font}
                options={fonts}
                onChange={(font) => {
                  patch({ font })
                }}
              />
            </SettingRow>
            {!versus && (
              <>
                <SettingRow icon="book" label={t('question.passage')} value={textRow(values.passage)} warn={has('passage')} {...rowProps('passage')}>
                    <LocalizedFields
                      labelKey="question.passage_in"
                      locales={locales}
                      defaultLocale={def}
                      only={lang}
                      values={values.passage}
                      onChange={(passage) => {
                        patch({ passage })
                      }}
                      max={MAX_PASSAGE}
                      errorPrefix="passage"
                      rich
                      errors={shown}
                      multiline
                      rows={4}
                    />
                </SettingRow>
                <SettingRow icon="bulb" label={t('question.explanation')} value={textRow(values.explanation)} warn={has('explanation')} {...rowProps('explanation')}>
                  <LocalizedFields
                    labelKey="question.explanation_in"
                    locales={locales}
                    defaultLocale={def}
                    only={lang}
                    values={values.explanation}
                    onChange={(explanation) => {
                      patch({ explanation })
                    }}
                    max={MAX_EXPLANATION}
                    errorPrefix="explanation"
                    rich
                    errors={shown}
                    multiline
                    rows={3}
                  />
                </SettingRow>
              </>
            )}
            <SettingRow icon="users" label={t('form.answer_mode')} value={nameOf(modes, values.answerMode)} {...rowProps('mode')}>
              <Choices
                label={t('form.answer_mode')}
                value={values.answerMode}
                options={modes}
                onChange={(answerMode) => {
                  patch({ answerMode })
                }}
              />
            </SettingRow>
          </>
        )}
      </QuestionToolbar>
    </div>
  )
}
