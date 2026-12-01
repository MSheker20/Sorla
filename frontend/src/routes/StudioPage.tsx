import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { ScreenPlaceholder } from '@/components/ScreenPlaceholder'
import { useScreenChrome } from '@/hooks/useScreenChrome'

export default function StudioPage(): JSX.Element {
  const { t } = useTranslation()
  useScreenChrome('studio', 'system')
  return <ScreenPlaceholder title={t('screens.studio')} />
}
