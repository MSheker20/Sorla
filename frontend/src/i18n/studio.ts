import enStudio from '@/locales/en/studio.json'
import trStudio from '@/locales/tr/studio.json'

/**
 * Stüdyo çevirileri (en büyük ad alanı) ana pakete girmez; yalnız /studio rotası
 * `loadStudioNamespace` ile bunu yükler (Faz 4: play paket bütçesi).
 */
export const studioResources = { tr: trStudio, en: enStudio } as const
