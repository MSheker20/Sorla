import { useQuery } from '@tanstack/react-query'
import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams, useSearchParams } from 'react-router'

import { isApiError } from '@/api/client'

import { errorText } from './errorText'
import { listThemes, studioKeys } from './studioApi'
import { itemValues, SORLA_COLORS, strongThemes } from './themeCatalog'
import { ThemeEditor } from './ThemeEditor'
import { themeValues } from './themeLogic'
import { btnSecondary, errorCls } from './ui'

/** Rotalar: /studio/themes/new (`?color=ink` ya da `?style=space` ile başlar) ve /studio/themes/:themeId. */
export default function ThemeEditorPage(): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const { themeId } = useParams()
  const [params] = useSearchParams()
  const query = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false })

  if (query.isSuccess) {
    if (themeId === undefined) {
      const strong = strongThemes(query.data).find((th) => th.style === params.get('style'))
      const color = SORLA_COLORS.find((c) => c.id === params.get('color')) ?? SORLA_COLORS[0]
      return <ThemeEditor key="new" initial={strong === undefined ? itemValues({ kind: 'sorla', color }) : { ...themeValues(strong), name: '' }} />
    }
    const theme = query.data.find((th) => th.id === themeId && !th.system)
    if (theme !== undefined) return <ThemeEditor key={theme.id} theme={theme} initial={themeValues(theme)} />
  }
  if (query.isPending) {
    return (
      <p role="status" className="text-ink-muted">
        {t('status.loading')}
      </p>
    )
  }
  return (
    <div role="alert" className="flex flex-col items-start gap-3">
      <p className={errorCls}>{errorText(i18n, query.isError ? (isApiError(query.error) ? query.error.code : 'unknown') : 'not_found')}</p>
      <Link to="/studio/themes" className={btnSecondary}>
        {t('theme.back')}
      </Link>
    </div>
  )
}
