import enHelp from '@/locales/en/help.json'
import trHelp from '@/locales/tr/help.json'

/** Yardım metinleri ana pakete girmez; yalnız /help rotası `loadNamespaces` ile yükler (play paket bütçesi). */
export const helpResources = { tr: trHelp, en: enHelp } as const
