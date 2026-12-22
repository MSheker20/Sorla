import type { DisplayState, DisplayTeam, Theme } from '@/api/types'
import type { Language } from '@/i18n'

export const SCENES = ['lobby', 'question', 'reveal', 'final'] as const
export type Scene = (typeof SCENES)[number]

/** Stüdyo → sahne çerçevesi. `loud`: sesler de çalar; sesi sahnedeki gerçek display kodu çalar. */
export interface SceneMessage {
  kind: 'show' | 'play'
  loud: boolean
  scene: Scene
  theme: Theme
  run: number
}
/** Sahne çerçevesi → stüdyo. */
export type SceneReply = { ready: true } | { done: Scene; run: number }

export interface SceneText {
  language: Language
  question: string
  options: string[]
  teams: string[]
}

/** `at` ms sonra çizilecek durum. */
type Step = readonly [at: number, state: () => DisplayState]
export interface SceneScript {
  /** Durgun hâl. */
  still: () => DisplayState
  steps: readonly Step[]
  /** Oynatma süresi (ms). */
  length: number
}

const SHAPES = ['circle', 'square', 'triangle', 'diamond', 'plus', 'star']
const TOTALS = [40, 30, 50, 20, 10, 10]
const RANKS = [2, 3, 1, 4, 5, 5]
const PICKS = ['a', 'b', 'a', 'a', 'c', 'a']
const LIMIT_MS = 20_000

/** Tanıtım sahneleri: örnek veriyle gerçek display durumları (gerçek quiz sorusu ya da cevabı kullanılmaz). */
export function sceneScripts({ language, question, options, teams }: SceneText): Record<Scene, SceneScript> {
  const text = (value: string): { text: string; locale: string } => ({ text: value, locale: language })
  // Sesler yalnız ileri giden sürümde çalar (soundSlots.detectSlots).
  let version = 0
  const state = (status: string, remaining: number | null, team: (i: number) => Partial<DisplayTeam> = () => ({}), extra: Partial<DisplayState> = {}): DisplayState => {
    version += 1
    return {
      server_now: new Date().toISOString(),
      session: {
        status,
        version,
        rev: version,
        deadline_at: null,
        remaining_ms: remaining,
        time_limit_ms: LIMIT_MS,
        host_connected: true,
        content_locale: language,
        ordinal: 3,
        total_questions: 10,
      },
      join: { pin: '482913', url: `${window.location.origin}/play` },
      stage: { name: '', ordinal: 1, stage_count: 1, advance_count: null, carry_in: false, is_last: true, tie_pending: false },
      teams: teams.map((name, i) => ({
        id: `t${String(i)}`,
        number: i + 1,
        name: text(name),
        color: `team-${String(i + 1)}`,
        shape: SHAPES[i] ?? 'circle',
        fill: 'solid',
        total: TOTALS[i] ?? 0,
        rank: RANKS[i] ?? teams.length,
        ...team(i),
      })),
      ...extra,
    }
  }
  const asked = (answer: { correct_option_id?: string; correct_option_ids?: string[] } = {}): Partial<DisplayState> => ({
    question: {
      sq_id: 'sample',
      type: 'multiple_choice',
      ordinal: 3,
      total: 10,
      text: text(question),
      options: options.map((o, i) => ({ id: 'abcd'[i] ?? '', label: 'ABCD'[i] ?? '', text: text(o) })),
      ...answer,
    },
  })
  const lobby = (n: number) => () => state('lobby', null, (i) => ({ connected: i < n }))
  const shown = (): DisplayState => state('question_shown', LIMIT_MS, undefined, asked())
  const answering = (ms: number, n: number) => () => state('answering', ms, (i) => ({ answered: i < n }), asked())
  const locked = (): DisplayState => state('locked', 0, () => ({ answered: true }), asked())
  const revealed = (): DisplayState =>
    state(
      'revealed',
      0,
      (i) => ({ answered: true, option_id: PICKS[i] ?? 'a', answer_order: i + 1, question_delta: PICKS[i] === 'a' ? 10 : 0 }),
      { ...asked({ correct_option_id: 'a', correct_option_ids: ['a'] }), option_counts: { a: 4, b: 1, c: 1, d: 0 } },
    )
  const board = (): DisplayState => state('scoreboard', null)
  const finished = (): DisplayState => state('finished', null)
  return {
    lobby: { still: lobby(6), steps: [[0, lobby(1)], [500, lobby(2)], [950, lobby(3)], [1400, lobby(4)], [1850, lobby(5)], [2300, lobby(6)]], length: 3800 },
    question: {
      still: shown,
      steps: [[0, board], [150, shown], [4600, answering(LIMIT_MS, 0)], [6000, answering(18_600, 1)], [6900, answering(17_700, 3)]],
      length: 8200,
    },
    // 3,4 sn kala başlar: geri sayım tikleri ve süre sonu sesi sayaçtan gelir.
    reveal: { still: revealed, steps: [[0, answering(3400, 4)], [3700, locked], [5000, revealed]], length: 8600 },
    final: { still: finished, steps: [[0, board], [150, finished]], length: 5400 },
  }
}
