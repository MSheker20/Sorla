import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState, type CSSProperties, type JSX, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'
import type { ImageLayout, Locale, Question, Quiz, TextSize } from '@/api/types'
import { QUESTION_FONTS, questionFontFamily, type QuestionFont } from '@/lib/fonts'
import { fontCss } from '@/lib/theme'
import { OptionShape } from '@/components/OptionTile'
import { optionPos } from '@/components/optionPos'

import {
  MAX_EXPLANATION,
  MAX_OPTION,
  MAX_OPTIONS,
  MAX_PASSAGE,
  LONG_QUESTION,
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
  QUESTION_TYPES,
  questionValues,
  validateQuestion,
  VOTE_TIME_MAX,
  withType,
  type Errors,
  type QuestionFormValues,
} from './contentLogic'
import { emphasisKeys } from './emphasis'
import { EmphasisBar } from './EmphasisBar'
import { RichField } from './RichField'
import { errorText, studioText } from './errorText'
import { LocalizedFields } from './LocalizedFields'
import { MediaPicker } from './MediaParts'
import { QuestionLivePreview } from './QuestionLivePreview'
import { createQuestion, invalidateContent, listThemes, studioKeys, updateQuestion } from './studioApi'
import { ANSWER_MODES, runeCount } from './studioLogic'
import { btnSecondary, errorCls, helpCls, inputCls, labelCls } from './ui'
import { previewTheme, themeValues } from './themeLogic'
import { VersusFields } from './VersusFields'
import { VideoFields } from './VideoFields'

const AUTOSAVE_MS = 800

type Panel = 'type' | 'time' | 'points' | 'media' | 'theme' | 'more'

/** Doğru işaretini açar/kapatır; birden çok doğru şık olabilir. */
function toggleKey(keys: readonly string[], key: string): string[] {
  return keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]
}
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
  /** Quiz'deki kayıtlı soru sayısı (önizlemedeki "n / toplam"). */
  total?: number
  /** Sunucu soruyu yazınca (ilk kayıtta `created`) çağrılır; üst bileşen seçimi/önbelleği günceller. */
  onSaved: (saved: Question, created: boolean) => void
  /** Kaydedilmiş soruda ayarlar paneline eklenen eylemler (çoğalt/sil); `dirty` iken çoğaltma kapatılmalıdır. */
  actions?: (state: { dirty: boolean }) => ReactNode
  /** Tema bölmesinin içeriği (kendi ucuyla yazılır); kaydedilmemiş soruda yoktur. */
  themePanel?: ReactNode
  /** Editör bırakılırsa kaybolacak değişiklik var mı (geçersiz ya da kaydı başarısız); sayfa onay ister. */
  onUnsafeChange?: (unsafe: boolean) => void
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
export function QuestionEditor({ quiz, question, afterId, number, total = 0, onSaved, actions, themePanel, onUnsafeChange }: QuestionEditorProps): JSX.Element {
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
  const [panel, setPanel] = useState<Panel | null>(null)
  const [previewOpen, setPreviewOpen] = useState(false)
  // Şıkların ortak kalın/italik düğmeleri en son odaklanan şıkka uygulanır.
  const [lastOption, setLastOption] = useState<string | null>(null)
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

  const has = (prefix: string): boolean => Object.keys(shown).some((k) => k.startsWith(prefix))
  const hasMedia = values.imageAssetId !== null || values.audioAssetId !== null || hasVideo
  const versus = values.type === 'versus'
  const allChips: [Panel, string, boolean][] = [
    ['type', t(`question.types.${values.type}`), false],
    ['time', t('question.chip_time', { n: values.timeLimit }), shown.time !== undefined],
    ['points', t('question.chip_points', { n: values.points }), shown.points !== undefined],
    ['media', `${t('question.chip_media')}${hasMedia ? ' ●' : ''}`, has('video')],
    ['theme', `${t('form.theme')}${question !== undefined && question.theme_id !== null ? ' ●' : ''}`, false],
    ['more', t('question.chip_more'), has('explanation') || has('passage')],
  ]
  // Oylama puansızdır ve soru medyası almaz.
  const chipList = versus ? allChips.filter(([id]) => id !== 'points' && id !== 'media') : allChips

  return (
    <div
      role="group"
      aria-label={savedId === null ? t('question.new') : t('question.edit')}
      className="flex w-full min-w-0 flex-col gap-5"
      style={fieldFont == null ? undefined : ({ '--f-rich': fieldFont } as CSSProperties)}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
          e.preventDefault()
          void run()
        } else if (e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && letterCode(e) >= 0) {
          const opt = values.options[letterCode(e)]
          if (opt !== undefined && values.type !== 'versus') {
            e.preventDefault()
            patch({ correctKeys: toggleKey(values.correctKeys, opt.key) })
          }
        }
      }}
    >
      {themeFont !== null && themeFont.faces !== '' && <style>{themeFont.faces}</style>}
      <div className="@container flex min-w-0 flex-col gap-5">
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
            {savedId !== null && actions !== undefined && <div className="flex flex-wrap gap-2">{actions({ dirty })}</div>}
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <div role="group" aria-label={t('editor.settings')} className="flex flex-wrap items-center gap-2 rounded-2 border-(length:--bw-1) border-line bg-paper-2 p-2 [&>button]:flex-auto [&>button]:justify-center">
            {chipList.map(([id, label, warn]) => (
              <button
                key={id}
                type="button"
                aria-expanded={panel === id}
                aria-controls={`${uid}-panel`}
                className={`${PILL} ${panel === id ? 'bg-ink text-paper' : warn ? 'border-warn text-warn hover:bg-paper' : 'bg-transparent text-ink hover:bg-paper'}`}
                onClick={() => {
                  setPanel((cur) => (cur === id ? null : id))
                }}
              >
                {label}
                {warn && panel !== id ? ' !' : ''}
              </button>
            ))}
            <button
              type="button"
              aria-expanded={previewOpen}
              className={`${PILL} ${previewOpen ? 'bg-ink text-paper' : 'bg-transparent text-ink hover:bg-paper'}`}
              onClick={() => {
                setPreviewOpen((v) => !v)
              }}
            >
              {t('question.preview')}
            </button>
          </div>
          {panel !== null && (
            <div id={`${uid}-panel`} className="@container flex flex-col gap-4 rounded-2 border-(length:--bw-2) border-ink bg-paper-2 p-4">
              {panel === 'type' && (
                <div className="flex flex-col gap-2">
                  <label htmlFor={`${uid}-type`} className={labelCls}>
                    {t('question.type')}
                  </label>
                  <select
                    id={`${uid}-type`}
                    className={inputCls}
                    value={values.type}
                    onChange={(e) => {
                      const next = QUESTION_TYPES.find((x) => x === e.target.value)
                      if (next !== undefined) setValues((v) => withType(v, next))
                    }}
                  >
                    {QUESTION_TYPES.map((x) => (
                      <option key={x} value={x}>
                        {t(`question.types.${x}`)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {panel === 'time' && (
                <div className="flex flex-col gap-2">
                  <label htmlFor={`${uid}-time`} className={labelCls}>
                    {t(versus ? 'versus.time_limit' : 'question.time_limit')}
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
                  {numberMsg('time', TIME_MIN, versus ? VOTE_TIME_MAX : TIME_MAX)}
                </div>
              )}
              {panel === 'points' && (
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
              )}
              {panel === 'media' && (
              <div className="grid gap-4 @2xl:grid-cols-2">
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
                      <VideoFields
                        values={values}
                        errors={shown}
                        onChange={(p) => {
                          patch(p)
                        }}
                      />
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
                          patch({ imageLayout: e.target.value as ImageLayout })
                        }}
                      >
                        <option value="side">{t('question.image_layout_side')}</option>
                        <option value="below">{t('question.image_layout_below')}</option>
                        <option value="media">{t('question.image_layout_media')}</option>
                      </select>
                      {values.imageLayout === 'media' && Object.values(values.passage).some((x) => x.trim() !== '') && (
                        <p className={helpCls}>{t('question.image_layout_media_passage')}</p>
                      )}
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
              )}
              {panel === 'theme' && (themePanel ?? <p className={helpCls}>{t('question_theme.save_first')}</p>)}
              {panel === 'more' && (
                <>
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
                  {!versus && (
                  <>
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
                      rich
                      errors={shown}
                      multiline
                      rows={4}
                    />
                  </details>
                  </>
                  )}
                </>
              )}
            </div>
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
          </div>

        {previewOpen && (
          <QuestionLivePreview quiz={quiz} themeId={themeId} values={values} lang={lang} ordinal={number ?? total + 1} total={number === undefined ? total + 1 : total} />
        )}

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
            rich
            errors={shown}
            required
            multiline
            rows={2}
            labelClassName="sr-only"
            fieldClassName={`${inputCls} min-h-24 resize-y rounded-2 text-2xl leading-tight font-bold`}
          />
          {locales.some((l) => runeCount(values.text[l] ?? '') > LONG_QUESTION) && (
            <p className={helpCls}>{t('question.long_hint')}</p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor={`${uid}-size`} className={labelCls}>
              {t('question.text_size')}
            </label>
            <select
              id={`${uid}-size`}
              className={`${inputCls} max-w-48`}
              value={values.textSize}
              onChange={(e) => {
                patch({ textSize: e.target.value as TextSize })
              }}
            >
              <option value="normal">{t('question.text_size_normal')}</option>
              <option value="large">{t('question.text_size_large')}</option>
              <option value="huge">{t('question.text_size_huge')}</option>
            </select>
            <label htmlFor={`${uid}-font`} className={labelCls}>
              {t('question.font')}
            </label>
            <select
              id={`${uid}-font`}
              className={`${inputCls} max-w-56`}
              value={values.font}
              onChange={(e) => {
                patch({ font: e.target.value as QuestionFont })
              }}
            >
              {QUESTION_FONTS.map((f) => (
                <option key={f} value={f}>
                  {f === 'theme' ? t('question.font_theme') : dyn(`theme.font_${f}`)}
                </option>
              ))}
            </select>
          </div>
        </div>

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
            <legend className="pb-2 font-mono text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('question.tf_answer')}</legend>
            <div className="flex flex-wrap gap-3">
              {values.options.map((o, i) => {
                const correct = values.correctKeys.includes(o.key)
                return (
                  <button
                    key={o.key}
                    type="button"
                    aria-pressed={correct}
                    className={`${MARK_BTN} min-h-12 px-6 text-md ${correct ? 'bg-ok text-on-status' : 'bg-transparent text-ink hover:bg-paper-2'}`}
                    onClick={() => {
                      patch({ correctKeys: [o.key] })
                    }}
                  >
                    {correct ? '✓ ' : ''}
                    {t(i === 0 ? 'question.tf_true' : 'question.tf_false')}
                  </button>
                )
              })}
            </div>
            {shown.correct !== undefined && <p className={errorCls}>{dyn(`form.error.${shown.correct}`)}</p>}
          </fieldset>
        ) : (
        <fieldset className="flex flex-col gap-3" aria-describedby={`${uid}-opts-help`}>
          <legend className="pb-2 font-mono text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('question.options')}</legend>
          <p id={`${uid}-opts-help`} className="sr-only">
            {t('question.options_help', { min: MIN_OPTIONS, max: MAX_OPTIONS })} {t('question.correct_private')}
          </p>
          <EmphasisBar
            label={t('question.options')}
            fieldId={values.options.some((o) => o.key === lastOption) ? `${uid}-opt-${String(lastOption)}` : null}
            onChange={(text) => {
              if (lastOption !== null) setOptionText(lastOption, text)
            }}
          />
          <div className="grid gap-3 @2xl:grid-cols-2">
            {values.options.map((o, i) => {
              const letter = optionLetter(i)
              const correct = values.correctKeys.includes(o.key)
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
                    <RichField
                      id={fieldId}
                      lang={lang}
                      value={o.text[lang] ?? ''}
                      aria-label={`${t('question.option_in', { letter, language: dyn(`locale.${lang}`) })}${required}`}
                      aria-invalid={code !== undefined}
                      aria-describedby={code !== undefined ? `${fieldId}-msg` : undefined}
                      wrapperClassName="min-w-0 flex-1 basis-48"
                      className="min-h-10 rounded-1 bg-transparent px-1 text-md font-semibold text-ink placeholder:text-ink-muted"
                      onChange={(e) => {
                        setOptionText(o.key, e.target.value)
                      }}
                      onKeyDown={(e) => {
                        emphasisKeys(e, (text) => {
                          setOptionText(o.key, text)
                        })
                      }}
                      onFocus={() => {
                        setLastOption(o.key)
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
                      className={`${MARK_BTN} ${correct ? 'bg-ok text-on-status' : 'bg-transparent text-ink hover:bg-paper-2'}`}
                      onClick={() => {
                        patch({ correctKeys: toggleKey(values.correctKeys, o.key) })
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
                        const keys = values.correctKeys.filter((k) => k !== o.key)
                        patch({ options: rest, correctKeys: keys.length > 0 || rest[0] === undefined ? keys : [rest[0].key] })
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
        )}

      </div>
    </div>
  )
}
