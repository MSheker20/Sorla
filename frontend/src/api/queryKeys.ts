/** Sorgu anahtarı fabrikaları (CODING_RULES 7.3): elle yazılmış anahtar dizisi dağıtılmaz. */
export const liveKeys = {
  play: (lang?: string) => ['play', 'state', lang ?? null] as const,
  playAll: () => ['play', 'state'] as const,
  display: () => ['display', 'state'] as const,
  host: () => ['host', 'state'] as const,
  hostCompetition: () => ['host', 'competition'] as const,
}
