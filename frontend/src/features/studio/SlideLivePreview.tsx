import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { SlideStage } from '@/features/display/SlideStage'

import type { SlideFormValues } from './contentLogic'
import { DisplayFrame } from './DisplayFrame'
import { previewSlide } from './previewLogic'
import { helpCls, panelCls } from './ui'
import { usePreviewSources } from './usePreviewSources'

/** Kaydedilmemiş ara slaydı gerçek display sahnesiyle çizer; tema slaydın kendi teması ya da quiz'inkidir. */
export function SlideLivePreview({ values, themeId, themeName, locale }: { values: SlideFormValues; themeId: string | null; themeName: string; locale: string }): JSX.Element {
  const { t } = useTranslation('studio')
  const { theme, mediaUrl } = usePreviewSources(themeId)
  const slide = previewSlide(values, locale, mediaUrl(values.imageAssetId))
  return (
    <section aria-label={t('question.preview')} className={`${panelCls} flex min-w-0 flex-col gap-2 p-3! max-[66.1875rem]:-order-1 min-[66.25rem]:sticky min-[66.25rem]:top-4`}>
      <DisplayFrame theme={theme} className="rounded-1 border-(length:--bw-1) border-line">
        {/* Oynatıcı adresini yalnız kurulurken okur: video değişince yeniden kurulur. */}
        <SlideStage key={slide.video?.id} slide={slide} />
      </DisplayFrame>
      <span className={`${helpCls} truncate pl-1`}>{t('question.preview_theme', { name: themeName })}</span>
    </section>
  )
}
