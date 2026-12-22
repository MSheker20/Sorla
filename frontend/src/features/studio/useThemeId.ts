import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import type { StudioTheme } from '@/api/types'

import { studioText } from './errorText'
import { createTheme, listThemes, studioKeys } from './studioApi'
import { itemValues, SORLA_COLORS, sorlaColorOf, type GalleryItem, type SorlaColor } from './themeCatalog'
import { copyName, themePayload } from './themeLogic'
import { useToast } from './toastContext'

/** Hesabın, Sorla'nın bu rengiyle birebir aynı (yazısı ve sesi varsayılan, görselsiz) teması. */
export function plainSorlaTheme(themes: readonly StudioTheme[], color: SorlaColor): StudioTheme | undefined {
  return themes.find(
    (th) => !th.system && th.style === 'stamp' && th.font_family === 'system' && Object.keys(th.assets).length === 0 && sorlaColorOf(th.colors)?.id === color.id,
  )
}

/**
 * Galeride seçilen kartın `theme_id` karşılığı. Kâğıt yerleşik temadır (`null`). Sorla'nın öteki renkleri kayıt ister:
 * aynısı varsa o kullanılır, yoksa "Sorla Mürekkep" gibi bir tema "Temalarım"a eklenir ve söylenir.
 * `needsRecord`: `null` başka anlam taşıyorsa (soruda "quiz'in teması") Kâğıt için de kayıt açılır.
 */
export function useThemeId(needsRecord = false): (item: GalleryItem) => Promise<string | null> {
  const { t, i18n } = useTranslation('studio')
  const qc = useQueryClient()
  const notify = useToast()
  return async (item) => {
    if (item.kind !== 'sorla') return item.theme.id
    if (!needsRecord && item.color.id === SORLA_COLORS[0].id) return null
    const themes = await listThemes()
    const same = plainSorlaTheme(themes, item.color)
    if (same !== undefined) return same.id
    const name = copyName(
      `Sorla ${studioText(i18n, `theme.color_name.${item.color.id}`)}`,
      '',
      themes.map((th) => th.name),
    )
    const saved = await createTheme(themePayload({ ...itemValues(item), name }))
    qc.setQueryData<StudioTheme[]>(studioKeys.themes(), (old) => [...(old ?? []), saved])
    notify(t('theme.use.created', { name }))
    return saved.id
  }
}
