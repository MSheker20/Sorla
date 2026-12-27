import type { TFunction } from 'i18next'

import type { GameSummary, PlayState, TeamFinding } from '@/api/types'

/** Kartta çizilen grup kimliği. */
export interface CardTeam {
  name: string
  color: string
  shape: string
  fill: string
}

interface CardBase {
  title: string
  date: string
  fileName: string
}

export interface TeamCardSpec extends CardBase {
  kind: 'team'
  team: CardTeam
  /** "3. / 12"; çekilmiş grupta null. */
  rank: string | null
  praise: string | null
  stats: { label: string; value: string }[]
}

export interface GameCardSpec extends CardBase {
  kind: 'game'
  rows: { rank: string; team: CardTeam; points: string }[]
  footer: string[]
}

/** Sonuç kartının içeriği. Soru metni hiçbir kartta yoktur; soru yalnız numarasıyla anılır (PC §5.1). */
export type CardSpec = TeamCardSpec | GameCardSpec

const PODIUM = 3

type T = TFunction

function formatDay(lang: string, iso: string | null): string {
  return iso === null ? '' : new Intl.DateTimeFormat(lang, { dateStyle: 'long' }).format(new Date(iso))
}

/** Harf ve rakam dışındakiler tireye döner; Türkçe harfler kalır. */
export function fileSlug(name: string): string {
  return name.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60)
}

function fileName(name: string): string {
  const slug = fileSlug(name)
  return `sorla-${slug === '' ? 'sonuc' : slug}.png`
}

interface TeamCardInput {
  title: string
  finishedAt: string | null
  teamCount: number
  team: CardTeam
  rank: number | null
  total: number
  correct: number
  questions: number
  streak: number
  /** En zor soruyu bilen grup sayısı; bu grup bilmediyse null. */
  hardestKnownBy: number | null
}

export function teamCard(t: T, lang: string, c: TeamCardInput): TeamCardSpec {
  return {
    kind: 'team',
    title: c.title,
    date: formatDay(lang, c.finishedAt),
    fileName: fileName(c.team.name),
    team: c.team,
    rank: c.rank === null ? null : t('card.rank', { rank: c.rank, total: c.teamCount }),
    praise: c.hardestKnownBy === null ? null : t('card.praise', { count: c.hardestKnownBy }),
    stats: [
      { label: t('card.points'), value: new Intl.NumberFormat(lang).format(c.total) },
      { label: t('card.correct'), value: `${String(c.correct)}/${String(c.questions)}` },
      { label: t('card.streak'), value: String(c.streak) },
    ],
  }
}

/** Telefondaki grubun kartı; oyun bitmediyse null. */
export function playCard(t: T, lang: string, state: PlayState): TeamCardSpec | null {
  const s = state.summary
  if (s === undefined) return null
  const { name, color, shape, fill } = state.team
  return teamCard(t, lang, {
    title: state.game?.title.text ?? '',
    finishedAt: s.finished_at,
    teamCount: s.team_count,
    team: { name: name.text, color, shape, fill },
    rank: s.rank,
    total: s.total,
    correct: s.correct,
    questions: s.questions,
    streak: s.longest_streak,
    hardestKnownBy: s.hardest?.correct ?? null,
  })
}

interface StudioCardInput {
  title: string
  finishedAt: string | null
  summary: GameSummary
  nameOf: (t: TeamFinding) => string
}

/** Herkesin bildiği soru "en zor" sayılmaz (sunucudaki `views` kuralı). */
function hardestOf(s: GameSummary): GameSummary['hardest'] {
  return s.hardest !== null && s.hardest.correct < s.hardest.teams ? s.hardest : null
}

function cardTeam(r: TeamFinding, nameOf: StudioCardInput['nameOf']): CardTeam {
  return { name: nameOf(r), color: r.color, shape: r.shape, fill: r.fill }
}

export function studioTeamCard(t: T, lang: string, c: StudioCardInput, r: TeamFinding): TeamCardSpec {
  const hardest = hardestOf(c.summary)
  return teamCard(t, lang, {
    title: c.title,
    finishedAt: c.finishedAt,
    teamCount: c.summary.team_count,
    team: cardTeam(r, c.nameOf),
    rank: r.rank,
    total: r.total,
    correct: r.correct,
    questions: r.questions,
    streak: r.longest_streak,
    hardestKnownBy: r.knew_hardest ? (hardest?.correct ?? null) : null,
  })
}

export function gameCard(t: T, lang: string, c: StudioCardInput & { multiStage: boolean }): GameCardSpec {
  const top = c.summary.teams.filter((r) => r.rank !== null && r.rank <= PODIUM).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
  const hardest = hardestOf(c.summary)
  // Eşitlikte ilk üç sıraya üçten çok grup girebilir: sığmayanlar sayıyla yazılır, sessizce düşmez.
  const more = top.length - PODIUM
  const footer = [t('card.teams', { count: c.summary.team_count })]
  if (hardest !== null) {
    footer.push(c.multiStage ? t('card.hardest_stage', { stage: hardest.stage_position + 1, n: hardest.ordinal }) : t('card.hardest', { n: hardest.ordinal }))
  }
  if (more > 0) footer.splice(1, 0, t('card.more', { count: more }))
  return {
    kind: 'game',
    title: c.title,
    date: formatDay(lang, c.finishedAt),
    fileName: fileName(c.title),
    rows: top.slice(0, PODIUM).map((r) => ({ rank: String(r.rank), team: cardTeam(r, c.nameOf), points: t('card.points_value', { count: r.total }) })),
    footer,
  }
}
