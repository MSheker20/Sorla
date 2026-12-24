import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import type { Theme } from '@/api/types'
import { safeAssetUrl } from '@/lib/theme'

import { useMediaPages } from './mediaHooks'
import { listThemes, studioKeys } from './studioApi'
import { previewTheme, themeValues } from './themeLogic'

/** Canlı önizlemenin (soru ve slayt) tema ve görsel kaynakları. */
export function usePreviewSources(themeId: string | null): { theme: Theme | undefined; mediaUrl: (id: string | null) => string | null } {
  const themes = useQuery({ queryKey: studioKeys.themes(), queryFn: listThemes, retry: false })
  // shortcut: yalnız yüklenmiş medya sayfalarındaki görsel çözülür (MediaPicker ile aynı); eski sayfadaki görsel önizlemede görünmez.
  const media = useMediaPages('image')
  const studioTheme = themes.data?.find((th) => th.id === themeId)
  const theme = useMemo(() => (studioTheme === undefined ? undefined : previewTheme(themeValues(studioTheme))), [studioTheme])
  return {
    theme,
    mediaUrl: (id) => {
      const asset = id === null ? undefined : media.data?.pages.flatMap((p) => p.items).find((a) => a.id === id)
      return asset === undefined ? null : safeAssetUrl(asset.url)
    },
  }
}
