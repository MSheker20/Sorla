import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { listThemes, studioKeys } from './studioApi'
import { themeLook } from './themeCatalog'

/** Temanın adı, renkleri ve kart tonu; tema silinmişse ya da liste gelmediyse Sorla. */
export function useThemeLook(themeId: string | null | undefined): ReturnType<typeof themeLook> {
  const { i18n } = useTranslation('studio')
  const themes = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false })
  return themeLook(i18n, themes.data?.find((th) => th.id === themeId))
}
