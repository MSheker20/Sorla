import type { TeamIdentity } from '@/components/team/TeamMark'

/** Açılış sayfasındaki canlı sahnenin saf durum makinesi: soru → kilit → cevap → puan → sonraki soru. Sunucuya gitmez. */
export const TICK_MS = 500
export const ASK_SECONDS = 6
export const POINTS = 10

export const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const
export type OptionLetter = (typeof OPTION_LETTERS)[number]

interface DemoQuestion {
  id: 'hearts' | 'biggest' | 'sunlight'
  correct: number
  /** Ziyaretçi basmazsa sahnenin kendi bastığı şık. */
  auto: number
}

/** Metinler `landing.demo.questions.<id>` altındadır; doğru şıkkın yeri iki dilde aynıdır. */
export const QUESTIONS = [
  { id: 'hearts', correct: 2, auto: 2 },
  { id: 'biggest', correct: 0, auto: 1 },
  { id: 'sunlight', correct: 1, auto: 1 },
] as const satisfies readonly DemoQuestion[]

export interface DemoTeam {
  id: 'owls' | 'explorers' | 'night_birds' | 'you'
  mark: TeamIdentity
  /** Soru başına puan; "you" ziyaretçinin cevabından hesaplanır. */
  points: readonly number[] | null
}

export const TEAMS: readonly DemoTeam[] = [
  { id: 'owls', mark: { color: 'team-3', shape: 'square', fill: 'solid' }, points: [10, 0, 10] },
  { id: 'explorers', mark: { color: 'team-2', shape: 'triangle', fill: 'solid' }, points: [0, 10, 0] },
  { id: 'night_birds', mark: { color: 'team-4', shape: 'diamond', fill: 'solid' }, points: [10, 10, 0] },
  { id: 'you', mark: { color: 'team-6', shape: 'star', fill: 'solid' }, points: null },
]

export interface DemoState {
  phase: 'ask' | 'lock' | 'reveal' | 'score'
  question: number
  /** Aşamanın başından beri geçen yarım saniyeler. */
  tick: number
  picked: number | null
  /** Son basış ziyaretçiden mi geldi (ekran okuyucuya yalnız o zaman duyurulur). */
  byVisitor: boolean
  score: number
}

export type DemoAction = { type: 'tick'; paused: boolean } | { type: 'press'; option: number }

export const INITIAL: DemoState = { phase: 'ask', question: 0, tick: 0, picked: null, byVisitor: false, score: 0 }

const AUTO_PRESS_TICK = 9
const LOCK_TICKS = 2
const REVEAL_TICKS = 6
const SCORE_TICKS = 7

function current(state: DemoState): DemoQuestion {
  return QUESTIONS[state.question] ?? QUESTIONS[0]
}

export function isCorrect(state: DemoState): boolean {
  return state.picked === current(state).correct
}

function press(state: DemoState, option: number, byVisitor: boolean): DemoState {
  return state.phase === 'ask' ? { ...state, phase: 'lock', tick: 0, picked: option, byVisitor } : state
}

function advance(state: DemoState): DemoState {
  const tick = state.tick + 1
  switch (state.phase) {
    case 'ask':
      return tick >= AUTO_PRESS_TICK ? press(state, current(state).auto, false) : { ...state, tick }
    case 'lock':
      return tick >= LOCK_TICKS ? { ...state, phase: 'reveal', tick: 0 } : { ...state, tick }
    case 'reveal':
      return tick >= REVEAL_TICKS ? { ...state, phase: 'score', tick: 0 } : { ...state, tick }
    case 'score': {
      if (tick < SCORE_TICKS) return { ...state, tick, score: tick === 1 && isCorrect(state) ? state.score + POINTS : state.score }
      const question = (state.question + 1) % QUESTIONS.length
      return { ...INITIAL, question, score: question === 0 ? 0 : state.score }
    }
  }
}

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  if (action.type === 'press') return press(state, action.option, true)
  // Durdurulmuş sahnede de basılan şıkkın cevabı açılır; sahne orada bekler.
  return action.paused && state.phase !== 'lock' ? state : advance(state)
}

export function secondsLeft(state: DemoState): number {
  return state.phase === 'ask' ? ASK_SECONDS - Math.floor(state.tick / 2) : 0
}

export interface Standing {
  team: DemoTeam
  score: number
  /** 0 = en üst sıra. */
  rank: number
}

/** Tablo önce eski puanlarla görünür, ilk yarım saniyede yeni puanlar eklenir ve satırlar yer değiştirir. */
export function standings(state: DemoState): Standing[] {
  const played = state.question + (state.phase === 'score' && state.tick >= 1 ? 1 : 0)
  const scores = TEAMS.map((team) => team.points?.slice(0, played).reduce((a, b) => a + b, 0) ?? state.score)
  return TEAMS.map((team, i) => {
    const score = scores[i] ?? 0
    // Eşitlikte ziyaretçi üstte: listede sonra gelen öne geçer.
    const rank = scores.filter((other, j) => other > score || (other === score && j > i)).length
    return { team, score, rank }
  })
}
