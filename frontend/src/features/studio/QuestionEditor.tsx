import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { Question, Quiz } from '@/api/types'

import {
  MAX_EXPLANATION,
  MAX_OPTION,
  MAX_OPTIONS,
  MAX_PASSAGE,
  MAX_QUESTION,
  MIN_OPTIONS,
  POINTS_MAX,
  POINTS_MIN,
  TIME_MAX,
  TIME_MIN,
  missingTranslations,
  newOption,
  optionLetter,
  questionPayload,
  questionValues,
  validateQuestion,
  type Errors,
  type QuestionFormValues,
} from './contentLogic'
import { errorText, studioText } from './errorText'
import { LocalizedFields } from './LocalizedFields'
import { MediaPicker } from './MediaParts'
import { createQuestion, invalidateContent, studioKeys, updateQuestion } from './studioApi'
import { ANSWER_MODES } from './studioLogic'
import { btnSecondary, errorCls, helpCls, inputCls, labelCls } from './ui'

const AUTOSAVE_MS = 800

interface QuestionEditorProps {
  quiz: Quiz
  /** Yoksa yeni soru: ilk geçerli durumda `POST` (afterId varsa onun arkasına), sonra `PUT`. */
  question?: Question
  afterId?: string
  /** Sunucu soruyu yazınca (ilk kayıtta `created`) çağrılır; üst bileşen seçimi/önbelleği günceller. */
  onSaved: (saved: Question, created: boolean) => void
  /** Kaydedilmiş soruda ayarlar paneline eklenen eylemler (çoğalt/sil); `dirty` iken çoğaltma kapatılmalıdır. */
  actions?: (state: { dirty: boolean }) => ReactNode
}

/** Kayıt imzası: şık kimlikleri hariç yük; kimlik dolunca "değişti" sayılmaz. */
function signature(v: QuestionFormValues, locales: readonly string[]): string {
  const p = questionPayload(v, locales)
  return JSON.stringify({ ...p, options: p.options.map((o) => [o.text, o.is_correct, o.audio_asset_id]) })
}

/**
 * Slayt editörü (DESIGN §5.4): ortada slayt (soru metni, görsel, 2×2 şık kartları), sağda ayarlar.
 * Otomatik kayıt: değişiklik 800 ms durunca ya da bileşen sökülünce (soru şeridi değişince) `PUT`;
 * geçersiz durum (zorunlu alan boş vb.) kaydedilmez ve uyarı gösterilir.
 */
export function QuestionEditor({ quiz, question, afterId, onSaved, actions }: QuestionEditorProps): JSX.Element {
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
  const latest = useRef(values)
  const lastSig = useRef(savedSig)
  const idRef = useRef(savedId)
  const running = useRef(false)
  const rerun = useRef(false)
  const runRef = useRef<() => Promise<void>>(() => Promise.resolve())
  const dyn = (key: string, opts?: Record<string, unknown>): string => studioText(i18n, key, opts)
  const patch = (p: Partial<QuestionFormValues>): void => {
    setValues((v) => ({ ...v, ...p }))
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
  const status = saving ? 'saving' : errorCode !== null ? 'error' : dirty ? (invalid ? 'invalid' : 'dirty') : savedId === null ? 'new' : 'saved'
  const missing = missingTranslations(values, locales, def)
  const letterCode = (e: KeyboardEvent): number => {
    const m = /^Digit([1-6])$/.exec(e.code)
    return m?.[1] !== undefined ? Number(m[1]) - 1 : -1
  }

  const numberMsg = (key: 'time' | 'points', min: number, max: number): JSX.Element => {
    const code = shown[key]
    return (
      <p id={`${uid}-${key}-msg`} className={code !== undefined ? errorCls : helpCls}>
        {code !== undefined ? dyn(`form.error.${code}`, { min, max }) : t('question.range', { min, max })}
      </p>
    )
  }

  return (
    <div
      role="group"
      aria-label={savedId === null ? t('question.new') : t('question.edit')}
      className="flex flex-col gap-4"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
          e.preventDefault()
          void run()
        } else if (e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && letterCode(e) >= 0) {
          const opt = values.options[letterCode(e)]
          if (opt !== undefined) {
            e.preventDefault()
            patch({ correctKey: opt.key })
          }
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <p role="status" aria-live="polite" className={status === 'error' || status === 'invalid' ? 'text-sm font-semibold text-warn' : 'text-sm text-ink-muted'}>
          {t(`editor.status.${status}`)}
        </p>
        {status === 'error' && errorCode !== null && (
          <>
            <span className={errorCls}>{errorText(i18n, errorCode)}</span>
            <button
              type="button"
              className={btnSecondary}
              onClick={() => {
                void run()
              }}
            >
              {t('editor.retry')}
            </button>
          </>
        )}
        {dirty && status !== 'error' && (
          <button
            type="button"
            className={btnSecondary}
            disabled={saving}
            aria-keyshortcuts="Control+S Meta+S"
            onClick={() => {
              void run()
            }}
          >
            {t('editor.save_now')}
          </button>
        )}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex flex-col gap-4 rounded-2 border-(length:--bw-2) border-ink bg-paper p-4 shadow-(--shadow-stamp)">
          <LocalizedFields
            labelKey="question.text_in"
            locales={locales}
            defaultLocale={def}
            values={values.text}
            onChange={(text) => {
              patch({ text })
            }}
            max={MAX_QUESTION}
            errorPrefix="text"
            errors={shown}
            required
          />
          <MediaPicker
            kind="image"
            label={t('question.image')}
            value={values.imageAssetId}
            onChange={(id) => {
              patch({ imageAssetId: id })
            }}
          />
          <fieldset className="flex flex-col gap-3" aria-describedby={`${uid}-opts-help`}>
            <legend className={labelCls}>{t('question.options')}</legend>
            <p id={`${uid}-opts-help`} className={helpCls}>
              {t('question.options_help', { min: MIN_OPTIONS, max: MAX_OPTIONS })} {t('question.correct_private')}
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              {values.options.map((o, i) => {
                const letter = optionLetter(i)
                return (
                  <div
                    key={o.key}
                    role="group"
                    aria-label={t('question.option_n', { letter })}
                    className="flex flex-col gap-3 rounded-1 border-(length:--bw-1) border-line bg-paper-2 p-3"
                  >
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-mono text-lg font-bold" aria-hidden="true">
                        {letter}
                      </span>
                      <label className="flex min-h-10 items-center gap-2 text-md">
                        <input
                          type="radio"
                          name={`${uid}-correct`}
                          className="size-5 accent-accent"
                          checked={values.correctKey === o.key}
                          aria-label={t('question.correct_n', { letter })}
                          aria-keyshortcuts={`Alt+${String(i + 1)}`}
                          onChange={() => {
                            patch({ correctKey: o.key })
                          }}
                        />
                        {t('question.correct')}
                      </label>
                      <button
                        type="button"
                        className={`${btnSecondary} ml-auto`}
                        disabled={values.options.length <= MIN_OPTIONS}
                        aria-label={t('question.remove_option', { letter })}
                        onClick={() => {
                          const rest = values.options.filter((x) => x.key !== o.key)
                          patch({ options: rest, correctKey: values.correctKey === o.key ? (rest[0]?.key ?? '') : values.correctKey })
                        }}
                      >
                        {t('question.remove')}
                      </button>
                    </div>
                    <LocalizedFields
                      labelKey="question.option_in"
                      labelVars={{ letter }}
                      locales={locales}
                      defaultLocale={def}
                      values={o.text}
                      onChange={(text) => {
                        patch({ options: values.options.map((x) => (x.key === o.key ? { ...x, text } : x)) })
                      }}
                      max={MAX_OPTION}
                      errorPrefix={`option.${o.key}`}
                      errors={shown}
                      required
                    />
                    <MediaPicker
                      kind="audio"
                      label={t('question.option_audio', { letter })}
                      value={o.audioAssetId}
                      onChange={(id) => {
                        patch({ options: values.options.map((x) => (x.key === o.key ? { ...x, audioAssetId: id } : x)) })
                      }}
                    />
                  </div>
                )
              })}
            </div>
            {shown.options !== undefined && <p className={errorCls}>{dyn(`form.error.${shown.options}`, { min: MIN_OPTIONS, max: MAX_OPTIONS })}</p>}
            {shown.correct !== undefined && <p className={errorCls}>{dyn(`form.error.${shown.correct}`)}</p>}
            <div>
              <button
                type="button"
                className={btnSecondary}
                disabled={values.options.length >= MAX_OPTIONS}
                onClick={() => {
                  patch({ options: [...values.options, newOption()] })
                }}
              >
                {t('question.add_option')}
              </button>
            </div>
          </fieldset>
        </div>

        <aside aria-label={t('editor.settings')} className="flex flex-col gap-4 rounded-2 border-(length:--bw-2) border-ink bg-paper-2 p-4 shadow-(--shadow-stamp)">
          <div className="flex flex-col gap-2">
            <label htmlFor={`${uid}-time`} className={labelCls}>
              {t('question.time_limit')}
            </label>
            <input
              id={`${uid}-time`}
              type="text"
              inputMode="numeric"
              className={`${inputCls} max-w-32`}
              value={values.timeLimit}
              aria-invalid={shown.time !== undefined}
              aria-describedby={`${uid}-time-msg`}
              onChange={(e) => {
                patch({ timeLimit: e.target.value })
              }}
            />
            {numberMsg('time', TIME_MIN, TIME_MAX)}
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor={`${uid}-points`} className={labelCls}>
              {t('question.points')}
            </label>
            <input
              id={`${uid}-points`}
              type="text"
              inputMode="numeric"
              className={`${inputCls} max-w-32`}
              value={values.points}
              aria-invalid={shown.points !== undefined}
              aria-describedby={`${uid}-points-msg`}
              onChange={(e) => {
                patch({ points: e.target.value })
              }}
            />
            {numberMsg('points', POINTS_MIN, POINTS_MAX)}
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor={`${uid}-mode`} className={labelCls}>
              {t('form.answer_mode')}
            </label>
            <select
              id={`${uid}-mode`}
              className={inputCls}
              value={values.answerMode}
              onChange={(e) => {
                patch({ answerMode: ANSWER_MODES.find((m) => m === e.target.value) ?? '' })
              }}
            >
              <option value="">{t('question.inherit', { mode: dyn(`answer_mode.${quiz.answer_mode}`) })}</option>
              {ANSWER_MODES.map((m) => (
                <option key={m} value={m}>
                  {dyn(`answer_mode.${m}`)}
                </option>
              ))}
            </select>
          </div>
          <MediaPicker
            kind="audio"
            label={t('question.audio')}
            value={values.audioAssetId}
            onChange={(id) => {
              patch({ audioAssetId: id })
            }}
          />
          <LocalizedFields
            labelKey="question.passage_in"
            locales={locales}
            defaultLocale={def}
            values={values.passage}
            onChange={(passage) => {
              patch({ passage })
            }}
            max={MAX_PASSAGE}
            errorPrefix="passage"
            errors={shown}
            multiline
            rows={4}
          />
          <LocalizedFields
            labelKey="question.explanation_in"
            locales={locales}
            defaultLocale={def}
            values={values.explanation}
            onChange={(explanation) => {
              patch({ explanation })
            }}
            max={MAX_EXPLANATION}
            errorPrefix="explanation"
            errors={shown}
            multiline
            rows={3}
          />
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
          {savedId !== null && actions !== undefined && <div className="flex flex-wrap gap-2">{actions({ dirty })}</div>}
        </aside>
      </div>
    </div>
  )
}
