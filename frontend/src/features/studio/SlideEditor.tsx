import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { Quiz, QuizSlide } from '@/api/types'

import { ConfirmInline } from './ConfirmInline'
import { MAX_SLIDE_TITLE, slidePayload, slideValues, validateSlide, type SlideFormValues } from './contentLogic'
import { ErrorAlert } from './ErrorAlert'
import { LocalizedFields } from './LocalizedFields'
import { MediaPicker } from './MediaParts'
import { QuestionThemePanel } from './QuestionThemePanel'
import { SettingRow } from './QuestionToolbar'
import { SlideLivePreview } from './SlideLivePreview'
import { createSlide, deleteSlide, invalidateContent, listThemes, studioKeys, updateSlide } from './studioApi'
import { themeLook } from './themeCatalog'
import { useToast } from './toastContext'
import { useDirty } from './useUnsavedChanges'
import { btnPrimary, btnSecondary, errorCls, helpCls, panelCls } from './ui'
import { VideoFields } from './VideoFields'

interface SlideEditorProps {
  quiz: Quiz
  /** Yoksa yeni slayt: `afterId` sorusunun arkasına (null: en başa) eklenir. */
  slide?: QuizSlide
  afterId: string | null
  onSaved: (saved: QuizSlide) => void
  onDeleted: () => void
  /** Kaydedilmemiş değişiklik var mı; sayfa öğe değişiminde onay ister. */
  onUnsafeChange?: (unsafe: boolean) => void
}

/**
 * Ara slayt editörü: isteğe bağlı başlık ve görsel ya da YouTube videosu. Sorular arasında display'de
 * gösterilir; soru numarasını etkilemez. Soru editöründen farklı olarak açık "Kaydet" ile yazılır.
 */
export function SlideEditor({ quiz, slide, afterId, onSaved, onDeleted, onUnsafeChange }: SlideEditorProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  const locales = quiz.content_locales
  const def = quiz.default_locale
  const [values, setValues] = useState<SlideFormValues>(() => slideValues(slide))
  const [attempted, setAttempted] = useState(false)
  const [themeOpen, setThemeOpen] = useState(false)
  const themeId = values.themeId ?? quiz.theme_id
  const themes = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false })
  const themeName = themeLook(i18n, themes.data?.find((th) => th.id === themeId)).name
  const patch = (p: Partial<SlideFormValues>): void => {
    setValues((v) => ({ ...v, ...p }))
  }
  const { dirty, reset } = useDirty(values)
  useEffect(() => {
    onUnsafeChange?.(dirty)
    return () => {
      onUnsafeChange?.(false)
    }
  }, [dirty, onUnsafeChange])
  const errors = validateSlide(values, locales, def)
  const shown = attempted ? errors : {}
  const hasVideo = values.videoUrl.trim() !== ''

  const save = useMutation({
    mutationFn: () => {
      const body = slidePayload(values, locales, slide?.after_question_id ?? afterId)
      return slide === undefined ? createSlide(quiz.id, body) : updateSlide(slide.id, body)
    },
    onSuccess: async (saved) => {
      reset()
      notify(t('slide.saved'))
      await invalidateContent(qc, quiz.id, [studioKeys.slides(quiz.id)])
      onSaved(saved)
    },
  })
  const remove = useMutation({
    mutationFn: () => (slide === undefined ? Promise.resolve({}) : deleteSlide(slide.id)),
    onSuccess: async () => {
      notify(t('slide.deleted'))
      await invalidateContent(qc, quiz.id, [studioKeys.slides(quiz.id)])
      onDeleted()
    },
  })

  return (
    <div className="grid items-start gap-4 min-[66.25rem]:grid-cols-[minmax(0,1fr)_minmax(18rem,42%)]">
      <form
        aria-label={slide === undefined ? t('slide.new') : t('slide.edit')}
        className={`${panelCls} flex min-w-0 flex-col gap-5`}
        onSubmit={(e) => {
          e.preventDefault()
          setAttempted(true)
          if (Object.keys(errors).length === 0) save.mutate()
        }}
      >
        <div className="flex flex-col gap-1">
          <span className="font-mono text-xs font-semibold uppercase tracking-wide text-ink-muted">{t('slide.label')}</span>
          <p className={helpCls}>{t('slide.help')}</p>
        </div>
        <LocalizedFields
          labelKey="slide.title_in"
          locales={locales}
          defaultLocale={def}
          values={values.title}
          onChange={(title) => {
            patch({ title })
          }}
          max={MAX_SLIDE_TITLE}
          errorPrefix="title"
          errors={shown}
        />
        <div className="flex flex-col gap-3">
          {hasVideo ? (
            <p className={helpCls}>{t('question.image_or_video')}</p>
          ) : (
            <MediaPicker
              kind="image"
              label={t('slide.image')}
              value={values.imageAssetId}
              onChange={(id) => {
                patch({ imageAssetId: id })
              }}
            />
          )}
          {values.imageAssetId === null && (
            <div className="flex flex-col gap-2">
              <VideoFields values={values} errors={shown} onChange={patch} />
            </div>
          )}
        </div>
        <SettingRow
          icon="palette"
          label={t('slide.theme')}
          value={values.themeId === null ? t('question_theme.inherited') : themeName}
          open={themeOpen}
          onToggle={() => {
            setThemeOpen((v) => !v)
          }}
        >
          <QuestionThemePanel
            themeId={themeId}
            text={values.title[def] ?? ''}
            options={[]}
            onPick={(id) => {
              patch({ themeId: id })
              return Promise.resolve()
            }}
          />
          {values.themeId !== null && (
            <button
              type="button"
              className={`${btnSecondary} self-start`}
              onClick={() => {
                patch({ themeId: null })
              }}
            >
              {t('question_theme.reset')}
            </button>
          )}
          <p className={helpCls}>{t('slide.theme_help')}</p>
        </SettingRow>
        {shown.slide !== undefined && (
          <p role="alert" className={errorCls}>
            {t('form.error.slide_empty')}
          </p>
        )}
        <ErrorAlert error={save.error ?? remove.error} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={btnPrimary} disabled={save.isPending}>
            {t('slide.save')}
          </button>
          {slide !== undefined && (
            <ConfirmInline
              label={t('editor.delete')}
              message={t('slide.delete_confirm')}
              confirmLabel={t('slide.delete_yes')}
              pending={remove.isPending}
              onConfirm={() => {
                remove.mutate()
              }}
            />
          )}
        </div>
      </form>
      <SlideLivePreview values={values} themeId={themeId} themeName={themeName} locale={def} />
    </div>
  )
}
