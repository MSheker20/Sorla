/** Reveal sonrası doğru şık kümesi: `correct_option_ids` (birden çok doğru), yoksa tek `correct_option_id`. */
export function correctIdsOf(q: { correct_option_id?: string; correct_option_ids?: string[] } | undefined): string[] {
  if (q === undefined) return []
  if (q.correct_option_ids !== undefined) return q.correct_option_ids
  return q.correct_option_id !== undefined ? [q.correct_option_id] : []
}
