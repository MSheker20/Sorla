import type { IconName } from '@/components/Icon'

interface GuideStep {
  key: 'create' | 'play' | 'host' | 'demo'
  icon: IconName
  /** Vurgulanacak öğe adayları; sayfada görünen ilki seçilir, hiçbiri yoksa adım vurgusuz çizilir. */
  targets: readonly string[]
}

/** Metinler `guide.steps.<key>` altındadır. */
export const GUIDE_STEPS: readonly GuideStep[] = [
  { key: 'create', icon: 'plus', targets: ['#studio-main a[href="/studio/quizzes/new"]', 'nav a[href="/studio/quizzes"]'] },
  { key: 'play', icon: 'player-play', targets: ['[data-library-card] button[data-play]'] },
  { key: 'host', icon: 'device-tv', targets: [] },
  // Son adım: pencere demoyu açan bağlantıyı da taşır.
  { key: 'demo', icon: 'bulb', targets: ['#studio-main a[href="/studio/demo"]'] },
]

/** Hesap başına: aynı bilgisayardaki ikinci hesap da rehberi bir kez görür. */
export const guideSeenKey = (userId: string): string => `sorla.guideSeen.${userId}`
