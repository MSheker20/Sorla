import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { isApiError } from '@/api/client'

import { ErrorAlert } from './ErrorAlert'
import { btnSecondary } from './ui'

/** Yüklenemeyen bölüm: hata ve (bulunamadı dışında) yeniden deneme düğmesi. */
export function LoadFailed({ error, retry }: { error: Error; retry: () => void }): JSX.Element {
  const { t } = useTranslation('studio')
  return (
    <div className="flex flex-col items-start gap-3">
      <ErrorAlert error={error} />
      {!(isApiError(error) && error.status === 404) && (
        <button type="button" className={btnSecondary} onClick={retry}>
          {t('status.retry')}
        </button>
      )}
    </div>
  )
}
