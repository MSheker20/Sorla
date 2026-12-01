import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'

import { errorText } from './errorText'
import { errorCls } from './ui'

/** Sunucu hatasını `errors.<kod>` ile çevirip duyurur. Hata yoksa boş canlı bölge kalır (duyuru için kapsayıcı sabit). */
export function ErrorAlert({ error }: { error: unknown }): JSX.Element {
  const { i18n } = useTranslation('studio')
  return (
    <div aria-live="assertive">
      {error !== null && error !== undefined && (
        <p role="alert" className={errorCls}>
          {errorText(i18n, isApiError(error) ? error.code : 'unknown')}
        </p>
      )}
    </div>
  )
}
