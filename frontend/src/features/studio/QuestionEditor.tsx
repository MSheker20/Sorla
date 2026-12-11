import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { Locale, Question, Quiz } from '@/api/types'
import { OptionShape } from '@/components/OptionTile'
import { optionPos } from '@/components/optionPos'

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
const PILL = 'inline-flex min-h-11 items-center rounded-pill border-(length:--bw-2) border-ink px-4 text-sm font-semibold'
const ICON_BTN =
  'inline-flex size-10 shrink-0 items-center justify-center rounded-1 border-(length:--bw-2) border-ink text-md font-bold hover:bg-paper-2 disabled:cursor-not-allowed disabled:opacity-40'
const MARK_BTN = 'inline-flex min-h-10 shrink-0 items-center rounded-1 border-(length:--bw-2) border-ink px-3 text-sm font-bold'

interface QuestionEditorProps {
  quiz: Quiz
  /** Yoksa yeni soru: ilk geçerli durumda `POST` (afterId varsa onun arkasına), sonra `PUT`. */
  question?: Question
  afterId?: string
  /** Şeritteki sıra (üstte "SORU n"); yeni taslakta yok. */
  number?: number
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
 * Soru editörü (DESIGN §5.4, onaylı prototip): üstte içerik dili sekmesi ve kayıt durumu, ortada soru
 * metni, görsel/ses kartları ve tek satırlık şıklar (harf pulu, ♪, "Doğru" işareti), sağda ayarlar.
 * Otomatik kayıt: değişiklik 800 ms durunca ya da bileşen sökülünce (soru şeridi değişince) `PUT`;
 * geçersiz durum (zorunlu alan boş vb.) kaydedilmez ve uyarı gösterilir.
 */
export function QuestionEditor({ quiz, question, afterId, number, onSaved, actions }: QuestionEditorProps): JSX.Element {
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
  const hasVideo = values.videoUrl.trim() !== ''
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

  const missingIn = new Set(missing.map((m) => m.locale))
  const toggleAudio = (key: string): void => {
    setAudioOpen((cur) => (cur === key ? null : key))
  }

  return (
    <div
      role="group"
      aria-label={savedId === null ? t('question.new') : t('question.edit')}
      className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_17rem]"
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
      <div className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-wrap items-center gap-3">
          {locales.length > 1 && (
            <div role="group" aria-label={t('editor.content_language')} className="flex flex-wrap gap-2">
              {locales.map((loc) => (
                <button
                  key={loc}
                  type="button"
                  aria-pressed={loc === lang}
                  className={`${PILL} ${loc === lang ? 'bg-ink text-paper' : 'bg-transparent text-ink hover:bg-paper-2'}`}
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
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <p
              role="status"
              aria-live="polite"
              className={`font-mono text-sm ${status === 'error' || status === 'invalid' ? 'font-semibold text-warn' : status === 'saved' ? 'text-ok' : 'text-ink-muted'}`}
            >
              {status === 'saved' && <span aria-hidden="true">● </span>}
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
        </div>

        <div className="flex flex-col gap-2">
          {number !== undefined && (
            <span className="font-mono text-xs font-semibold uppercase tracking-wide text-ink-muted" aria-hidden="true">
              {t('question.number', { n: number })}
            </span>
          )}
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
            errors={shown}
            required
            multiline
            rows={2}
            labelClassName="sr-only"
            fieldClassName={`${inputCls} min-h-24 resize-y rounded-2 text-2xl leading-tight font-bold`}
          />
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-3">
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
            {values.imageAssetId === null && (
              <div className="flex flex-col gap-2">
                <label htmlFor={`${uid}-video`} className={labelCls}>
                  {t('question.video')}
                </label>
                <input
                  id={`${uid}-video`}
                  type="url"
                  inputMode="url"
                  placeholder="https://youtu.be/…"
                  className={inputCls}
                  value={values.videoUrl}
                  aria-invalid={shown.video !== undefined}
                  aria-describedby={`${uid}-video-msg`}
                  onChange={(e) => {
                    patch({ videoUrl: e.target.value })
                  }}
                />
                <p id={`${uid}-video-msg`} className={shown.video !== undefined ? errorCls : helpCls}>
                  {shown.video !== undefined ? t('form.error.invalid_video_url') : t('question.video_help')}
                </p>
                {hasVideo && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex flex-col gap-1">
                        <label htmlFor={`${uid}-vstart`} className={labelCls}>
                          {t('question.video_start')}
                        </label>
                        <input
                          id={`${uid}-vstart`}
                          type="text"
                          inputMode="numeric"
                          placeholder="0:00"
                          className={inputCls}
                          value={values.videoStart}
                          aria-invalid={shown.video_range !== undefined}
                          aria-describedby={`${uid}-vrange-msg`}
                          onChange={(e) => {
                            patch({ videoStart: e.target.value })
                          }}
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <label htmlFor={`${uid}-vend`} className={labelCls}>
                          {t('question.video_end')}
                        </label>
                        <input
                          id={`${uid}-vend`}
                          type="text"
                          inputMode="numeric"
                          placeholder={t('question.video_end_placeholder')}
                          className={inputCls}
                          value={values.videoEnd}
                          aria-invalid={shown.video_range !== undefined}
                          aria-describedby={`${uid}-vrange-msg`}
                          onChange={(e) => {
                            patch({ videoEnd: e.target.value })
                          }}
                        />
                      </div>
                    </div>
                    <p id={`${uid}-vrange-msg`} className={shown.video_range !== undefined ? errorCls : helpCls}>
                      {shown.video_range !== undefined ? t('form.error.video_range') : t('question.video_range_help')}
                    </p>
                    <label htmlFor={`${uid}-vplay`} className={labelCls}>
                      {t('question.video_playback')}
                    </label>
                    <select
                      id={`${uid}-vplay`}
                      className={inputCls}
                      value={values.videoAutoplay ? 'auto' : 'host'}
                      onChange={(e) => {
                        patch({ videoAutoplay: e.target.value === 'auto' })
                      }}
                    >
                      <option value="host">{t('question.video_playback_host')}</option>
                      <option value="auto">{t('question.video_playback_auto')}</option>
                    </select>
                  </>
                )}
              </div>
            )}
            {(values.imageAssetId !== null || hasVideo) && (
              <div className="flex flex-col gap-2">
                <label htmlFor={`${uid}-layout`} className={labelCls}>
                  {t('question.image_layout')}
                </label>
                <select
                  id={`${uid}-layout`}
                  className={inputCls}
                  value={values.imageLayout}
                  onChange={(e) => {
                    patch({ imageLayout: e.target.value === 'below' ? 'below' : 'side' })
                  }}
                >
                  <option value="side">{t('question.image_layout_side')}</option>
                  <option value="below">{t('question.image_layout_below')}</option>
                </select>
              </div>
            )}
          </div>
          <MediaPicker
            kind="audio"
            label={t('question.audio')}
            value={values.audioAssetId}
            onChange={(id) => {
              patch({ audioAssetId: id })
            }}
          />
        </div>

        <fieldset className="flex flex-col gap-3" aria-describedby={`${uid}-opts-help`}>
          <legend className="pb-2 font-mono text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('question.options')}</legend>
          <p id={`${uid}-opts-help`} className="sr-only">
            {t('question.options_help', { min: MIN_OPTIONS, max: MAX_OPTIONS })} {t('question.correct_private')}
          </p>
          <div className="grid gap-3 2xl:grid-cols-2">
            {values.options.map((o, i) => {
              const letter = optionLetter(i)
              const correct = values.correctKey === o.key
              const fieldId = `${uid}-opt-${o.key}`
              const code = shown[`option.${o.key}.${lang}`]
              const hasAudio = o.audioAssetId !== null
              const required = lang === def ? ` (${t('form.required')})` : ''
              return (
                <div key={o.key} role="group" aria-label={t('question.option_n', { letter })} className="flex flex-col gap-2">
                  <div
                    className={`flex flex-wrap items-center gap-2 rounded-2 border-(length:--bw-2) border-ink p-2 ${correct ? 'bg-ok/15' : 'bg-paper'}`}
                  >
                    <span
                      aria-hidden="true"
                      data-opt={String(optionPos(i))}
                      className="flex size-10 shrink-0 items-center justify-center gap-0.5 rounded-1 bg-opt font-mono font-bold text-opt-on"
                    >
                      <OptionShape index={i} size="0.75rem" />
                      {letter}
                    </span>
                    <input
                      id={fieldId}
                      type="text"
                      lang={lang}
                      value={o.text[lang] ?? ''}
                      aria-label={`${t('question.option_in', { letter, language: dyn(`locale.${lang}`) })}${required}`}
                      aria-invalid={code !== undefined}
                      aria-describedby={code !== undefined ? `${fieldId}-msg` : undefined}
                      className="min-h-10 min-w-0 flex-1 basis-48 rounded-1 bg-transparent px-1 text-md font-semibold text-ink placeholder:text-ink-muted"
                      onChange={(e) => {
                        const text = { ...o.text, [lang]: e.target.value }
                        patch({ options: values.options.map((x) => (x.key === o.key ? { ...x, text } : x)) })
                      }}
                    />
                    <button
                      type="button"
                      className={`${ICON_BTN} ${hasAudio ? 'bg-ink text-paper' : ''}`}
                      aria-expanded={audioOpen === o.key}
                      aria-label={t('question.option_audio', { letter })}
                      onClick={() => {
                        toggleAudio(o.key)
                      }}
                    >
                      <span aria-hidden="true">♪</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={correct}
                      aria-label={t('question.correct_n', { letter })}
                      aria-keyshortcuts={`Alt+${String(i + 1)}`}
                      className={`${MARK_BTN} ${correct ? 'bg-ok text-paper' : 'bg-transparent text-ink hover:bg-paper-2'}`}
                      onClick={() => {
                        patch({ correctKey: o.key })
                      }}
                    >
                      {correct ? `✓ ${t('question.correct_mark')}` : t('question.correct_mark')}
                    </button>
                    <button
                      type="button"
                      className={ICON_BTN}
                      disabled={values.options.length <= MIN_OPTIONS}
                      aria-label={t('question.remove_option', { letter })}
                      onClick={() => {
                        const rest = values.options.filter((x) => x.key !== o.key)
                        patch({ options: rest, correctKey: correct ? (rest[0]?.key ?? '') : values.correctKey })
                      }}
                    >
                      <span aria-hidden="true">✕</span>
                    </button>
                  </div>
                  {code !== undefined && (
                    <p id={`${fieldId}-msg`} className={errorCls}>
                      {dyn(`form.error.${code}`, { max: MAX_OPTION })}
                    </p>
                  )}
                  {audioOpen === o.key && (
                    <MediaPicker
                      kind="audio"
                      label={t('question.option_audio', { letter })}
                      value={o.audioAssetId}
                      onChange={(id) => {
                        patch({ options: values.options.map((x) => (x.key === o.key ? { ...x, audioAssetId: id } : x)) })
                      }}
                    />
                  )}
                </div>
              )
            })}
          </div>
          {shown.options !== undefined && <p className={errorCls}>{dyn(`form.error.${shown.options}`, { min: MIN_OPTIONS, max: MAX_OPTIONS })}</p>}
          {shown.correct !== undefined && <p className={errorCls}>{dyn(`form.error.${shown.correct}`)}</p>}
          {values.options.length < MAX_OPTIONS && (
            <div>
              <button
                type="button"
                className={`${btnSecondary} border-dashed`}
                onClick={() => {
                  patch({ options: [...values.options, newOption()] })
                }}
              >
                <span aria-hidden="true">+ </span>
                {t('question.add_option')}
              </button>
            </div>
          )}
        </fieldset>
      </div>

      <aside aria-label={t('editor.settings')} className="flex flex-col gap-4 self-start rounded-2 border-(length:--bw-2) border-ink bg-paper-2 p-4">
        <div className="flex flex-col gap-2">
          <label htmlFor={`${uid}-time`} className={labelCls}>
            {t('question.time_limit')}
          </label>
          <input
            id={`${uid}-time`}
            type="text"
            inputMode="numeric"
            className={inputCls}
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
            className={inputCls}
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
          errors={shown}
          multiline
          rows={3}
        />
        <details className="flex flex-col gap-2" open={(values.passage[lang] ?? '') !== '' || shown[`passage.${lang}`] !== undefined}>
          <summary className="min-h-11 cursor-pointer content-center text-sm font-bold">{t('question.passage')}</summary>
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
            errors={shown}
            multiline
            rows={4}
          />
        </details>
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
        {savedId !== null && actions !== undefined && <div className="flex flex-wrap gap-2 [&>*]:flex-1">{actions({ dirty })}</div>}
      </aside>
    </div>
  )
}
