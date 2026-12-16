import enHost from '@/locales/en/host.json'
import trHost from '@/locales/tr/host.json'

/** Host çevirileri ana pakete girmez; /host ve /studio rotaları `loadNamespaces` ile yükler (play paket bütçesi). */
export const hostResources = { tr: trHost, en: enHost } as const
