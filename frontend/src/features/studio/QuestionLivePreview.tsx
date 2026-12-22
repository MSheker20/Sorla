import { useQuery } from '@tanstack/react-query'
import { useMemo, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { Quiz } from '@/api/types'
import { Icon } from '@/components/Icon'
import { QuestionStage } from '@/features/display/QuestionStage'
import { safeAssetUrl } from '@/lib/theme'

import type { QuestionFormValues } from './contentLogic'
import { DisplayFrame } from './DisplayFrame'
import { useMediaPages } from './mediaHooks'
import { previewState } from './previewLogic'
import { listThemes, studioKeys } from './studioApi'
import { previewTheme, themeValues } from './themeLogic'
import { btnSecondary, errorCls, helpCls, panelCls } from './ui'

const noop = (): void => undefined

interface Props {
  quiz: Quiz
  /** Sorunun etkin teması (kendi teması ya da quiz'inki). */
  themeId: string | null
  themeName: string
  values: QuestionFormValues
  lang: string
  ordinal: number
  total: number
}

/** Kaydedilmemiş form değerlerini gerçek display sahnesiyle (QuestionStage) 1920×1080'de çizip kaba sığdırır. */
function Stage({ quiz, themeId, values, lang, ordinal, total, revealed }: Omit<Props, 'themeName'> & { revealed: boolean }): JSX.Element {
  const { t } = useTranslation('studio')
  // FitToHeight en küçük ölçekte bile sığdıramazsa `data-clipped` yazar: projeksiyonda içerik kesilir.
  const [clipped, setClipped] = useState(false)
  const [receivedAt] = useState(() => Date.now())
  const themes = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false })
  // shortcut: yalnız yüklenmiş medya sayfalarındaki görsel çözülür (MediaPicker ile aynı); eski sayfadaki görsel önizlemede görünmez.
  const media = useMediaPages('image')
  const mediaUrl = (id: string | null): string | null => {
    const asset = id === null ? undefined : media.data?.pages.flatMap((p) => p.items).find((a) => a.id === id)
    return asset === undefined ? null : safeAssetUrl(asset.url)
  }
  const studioTheme = themes.data?.find((th) => th.id === themeId)
  const theme = useMemo(() => (studioTheme === undefined ? undefined : previewTheme(themeValues(studioTheme))), [studioTheme])
  const state = previewState({ values, lang, defaultLocale: quiz.default_locale, ordinal, total, imageUrl: mediaUrl(values.imageAssetId), mediaUrl, revealed, theme })

  return (
    <>
      <DisplayFrame theme={theme} className="rounded-1 border-(length:--bw-1) border-line" onClipped={setClipped}>
        <QuestionStage state={state} receivedAt={receivedAt} audioBlocked={false} onUnlockAudio={noop} />
      </DisplayFrame>
      {clipped && (
        <p role="status" className={errorCls}>
          {t('question.preview_clipped')}
        </p>
      )}
    </>
  )
}

/** Soru editörü önizlemesi: display'de nasıl görüneceği; doğru cevap yalnız istenince işaretlenir. */
export function QuestionLivePreview({ themeName, ...props }: Props): JSX.Element {
  const { t } = useTranslation('studio')
  const [revealed, setRevealed] = useState(false)
  return (
    <section aria-label={t('question.preview')} className={`${panelCls} flex min-w-0 flex-col gap-2 p-3! max-[66.1875rem]:-order-1 min-[66.25rem]:sticky min-[66.25rem]:top-4`}>
      <Stage {...props} revealed={revealed} />
      <div className="flex items-center gap-3 pl-1">
        <span className={`${helpCls} min-w-0 flex-1 truncate`}>{t('question.preview_theme', { name: themeName })}</span>
        <button
          type="button"
          aria-pressed={revealed}
          className={`${btnSecondary} aria-pressed:border-transparent aria-pressed:bg-ink aria-pressed:text-paper`}
          onClick={() => {
            setRevealed((v) => !v)
          }}
        >
          <Icon name="eye" className="size-4.5" />
          {t(props.values.type === 'versus' ? 'versus.preview_match' : 'question.preview_reveal')}
        </button>
      </div>
    </section>
  )
}
