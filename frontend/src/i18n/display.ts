import enDisplay from '@/locales/en/display.json'
import trDisplay from '@/locales/tr/display.json'

/** Display çevirileri ana pakete girmez; /display, /host ve /studio rotaları `loadNamespaces` ile yükler. */
export const displayResources = { tr: trDisplay, en: enDisplay } as const
