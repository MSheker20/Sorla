/** Yol → `feedback:page.*` anahtarı; ilk eşleşen geçerlidir. Bilinmeyen yol olduğu gibi gösterilir. */
const PAGES = [
  [/^\/studio$/, 'home'],
  [/^\/studio\/quizzes$/, 'quizzes'],
  [/^\/studio\/quizzes\/new$/, 'quiz_create'],
  [/^\/studio\/quizzes\/[^/]+$/, 'quiz_editor'],
  [/^\/studio\/quizzes\/[^/]+\/settings$/, 'quiz_settings'],
  [/^\/studio\/(quizzes|competitions)\/[^/]+\/games$/, 'games'],
  [/^\/studio\/competitions(\/|$)/, 'competitions'],
  [/^\/studio\/explore(\/|$)/, 'explore'],
  [/^\/studio\/themes(\/|$)/, 'themes'],
  [/^\/studio\/media$/, 'media'],
  [/^\/studio\/admin(\/|$)/, 'admin'],
  [/^\/studio\/account$/, 'account'],
  [/^\/studio\/help$/, 'help'],
  [/^\/studio\/demo$/, 'demo'],
  [/^\/host\//, 'host'],
] as const

export type FeedbackPageKey = (typeof PAGES)[number][1]

export function feedbackPageKey(path: string): FeedbackPageKey | null {
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path
  return PAGES.find(([pattern]) => pattern.test(clean))?.[1] ?? null
}
