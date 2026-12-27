/** Başlıklar ve konuları; konu kimlikleri paylaşılan `/help#…` bağlantıları ve `public/yardim` dosya adlarıdır, dile göre değişmez. */
export const HELP_GROUPS = [
  ['prepare', ['quiz', 'types', 'media', 'slides', 'themes', 'settings', 'import']],
  ['play', ['start', 'join', 'host', 'fix', 'phone']],
  ['after', ['final', 'results']],
  ['tournament', ['competition', 'teams']],
  ['studio', ['account']],
] as const

export type HelpTopic = (typeof HELP_GROUPS)[number][1][number]

/** Bütün konular, sayfadaki sırayla. */
export const HELP_TOPICS: readonly HelpTopic[] = HELP_GROUPS.flatMap(([, topics]) => [...topics])

/** Adresteki `#konu`; tanınmıyorsa konu listesi gösterilir. */
export function topicFromHash(hash: string): HelpTopic | undefined {
  return HELP_TOPICS.find((id) => `#${id}` === hash)
}
