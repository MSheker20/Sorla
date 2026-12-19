import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { Quiz } from '@/api/types'
import '@/features/display/display.css'
import { QuestionStage } from '@/features/display/QuestionStage'
import { buildThemeCss, safeAssetUrl } from '@/lib/theme'

import type { QuestionFormValues } from './contentLogic'
import { useMediaPages } from './mediaHooks'
import { previewState } from './previewLogic'
import { listThemes, studioKeys } from './studioApi'
import { previewTheme, themeValues } from './themeLogic'
import { btnSecondary, errorCls } from './ui'

const W = 1920
const H = 1080
const SCOPE = 'data-display-preview'
const noop = (): void => undefined

interface Props {
  quiz: Quiz
  values: QuestionFormValues
  lang: string
  ordinal: number
  total: number
}

/** Kaydedilmemiş form değerlerini gerçek display sahnesiyle (QuestionStage) 1920×1080'de çizip kaba sığdırır. */
function Stage({ quiz, values, lang, ordinal, total, revealed }: Props & { revealed: boolean }): JSX.Element {
  const { t } = useTranslation('studio')
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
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
  const studioTheme = themes.data?.find((th) => th.id === quiz.theme_id)
  const theme = useMemo(() => (studioTheme === undefined ? undefined : previewTheme(themeValues(studioTheme))), [studioTheme])
  const state = previewState({ values, lang, defaultLocale: quiz.default_locale, ordinal, total, imageUrl: mediaUrl(values.imageAssetId), mediaUrl, revealed, theme })

  useEffect(() => {
    const el = box.current
    if (el === null || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => {
      if (e !== undefined) setScale(e.contentRect.width / W)
    })
    ro.observe(el)
    const check = (): void => {
      setClipped(el.querySelector('[data-clipped]') !== null)
    }
    check()
    const mo = new MutationObserver(check)
    mo.observe(el, { attributes: true, attributeFilter: ['data-clipped'], subtree: true, childList: true })
    return () => {
      ro.disconnect()
      mo.disconnect()
    }
  }, [])

  return (
    <>
      <div ref={box} className="relative aspect-video w-full overflow-hidden rounded-1 border-(length:--bw-1) border-line">
        <style>{buildThemeCss(theme, `[${SCOPE}]`)}</style>
        {/* Kopya içerik: odak ve ekran okuyucu formda kalır. */}
        <div
          {...{ [SCOPE]: '' }}
          inert
          aria-hidden="true"
          className="absolute top-0 left-0 flex flex-col gap-6 overflow-hidden bg-paper px-(--safe-x) py-(--safe-y) font-sans text-ink [--d-opt-row:12.5rem]"
          style={{ width: W, height: H, transform: `scale(${String(scale)})`, transformOrigin: '0 0', visibility: scale === 0 ? 'hidden' : undefined }}
        >
          <QuestionStage state={state} receivedAt={receivedAt} audioBlocked={false} onUnlockAudio={noop} />
        </div>
      </div>
      {clipped && (
        <p role="status" className={errorCls}>
          {t('question.preview_clipped')}
        </p>
      )}
    </>
  )
}

/** Soru editörü önizlemesi: display'de nasıl görüneceği; doğru cevap yalnız istenince işaretlenir. */
export function QuestionLivePreview(props: Props): JSX.Element {
  const { t } = useTranslation('studio')
  const [revealed, setRevealed] = useState(false)
  return (
    <section aria-label={t('question.preview')} className="flex flex-col gap-2">
      <Stage {...props} revealed={revealed} />
      <div>
        <button
          type="button"
          aria-pressed={revealed}
          className={btnSecondary}
          onClick={() => {
            setRevealed((v) => !v)
          }}
        >
          {t(props.values.type === 'versus' ? 'versus.preview_match' : 'question.preview_reveal')}
        </button>
      </div>
    </section>
  )
}
