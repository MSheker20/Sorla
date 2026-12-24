import type { GameSummary, HostGameOverview, HostQuestion, HostState, HostTeam } from '@/api/types'

export const GAME_ID = '11111111-1111-4111-8111-111111111111'

export function makeTeam(n: number, over: Partial<HostTeam> = {}): HostTeam {
  return {
    id: `team-id-${String(n)}`,
    number: n,
    name: { tr: `Grup ${String(n)}`, en: `Team ${String(n)}` },
    color: `team-${String(n)}`,
    shape: 'circle',
    fill: 'solid',
    status: 'active',
    connected_devices: 1,
    answer: null,
    total: 0,
    question_delta: 0,
    rank: n,
    ...over,
  }
}

export function makeQuestion(over: Partial<HostQuestion> = {}): HostQuestion {
  return {
    sq_id: 'sq-1',
    game_question_id: 'q-1',
    type: 'multiple_choice',
    ordinal: 1,
    total: 3,
    status: 'shown',
    answer_mode: 'players',
    points: 10,
    time_limit_sec: 30,
    text: { tr: 'İlk matbaa nerede kuruldu?', en: 'Where was the first press?' },
    passage: { tr: '', en: '' },
    explanation: { tr: '', en: '' },
    options: [
      { id: 'opt-a', label: 'A', text: { tr: 'İstanbul', en: 'Istanbul' }, is_correct: false },
      { id: 'opt-b', label: 'B', text: { tr: 'Gizli doğru', en: 'Secret correct' }, is_correct: true },
    ],
    correct_option_id: 'opt-b',
    extension_seconds_used: 0,
    tiebreak_team_ids: null,
    ...over,
  }
}

export function makeState(status: string, over: Partial<HostState> = {}): HostState {
  return {
    server_now: '2026-12-01T10:00:00.000Z',
    game: { id: GAME_ID, join_mode: 'teams', status: 'open', join_closed: false },
    host_devices: [{ id: 'hs-self', label: 'Bilgisayar', origin: 'admin', connected: true, is_self: true }],
    display_connected: true,
    session: {
      id: 'sess-1',
      stage_id: 'stage-1',
      status,
      version: 7,
      rev: 9,
      content_locale: 'tr',
      players_enabled: true,
      options_with_timer: false,
      deadline_at: null,
      remaining_ms: status === 'answering' ? 20_000 : null,
      host_connected: true,
      last_transition: null,
    },
    question: status === 'lobby' ? undefined : makeQuestion(),
    next_question: {
      game_question_id: 'q-2',
      type: 'multiple_choice',
      text: { tr: 'Sonraki', en: 'Next' },
      options: [{ id: 'opt-n', label: 'A', text: { tr: 'Sıradaki şık', en: 'Next option' }, is_correct: true }],
      correct_option_id: 'opt-n',
    },
    teams: [makeTeam(1), makeTeam(2)],
    option_counts: {},
    ...over,
  }
}

export function makeGameOverview(over: Partial<HostGameOverview> = {}): HostGameOverview {
  return {
    game: {
      id: GAME_ID,
      title: 'Okullar Yarışması',
      join_mode: 'teams',
      status: 'open',
      default_locale: 'tr',
      content_locales: ['tr', 'en'],
      answer_mode: 'players',
    },
    stages: [],
    teams: [],
    open_session_id: null,
    ...over,
  }
}

export function makeSummary(over: Partial<GameSummary> = {}): GameSummary {
  const finding = (n: number) => ({
    color: `g${String(n)}`, shape: 'circle', fill: 'solid', team_id: `team-id-${String(n)}`, name: { tr: `Grup ${String(n)}`, en: `Team ${String(n)}` }, rank: n, total: 10, correct: 1, questions: 2,
    avg_ms: 2100, longest_streak: 2, knew_hardest: n === 1, status: 'active',
  })
  return {
    team_count: 2, correct: 2, possible: 4, easiest: null, teams: [finding(1), finding(2)],
    hardest: {
      stage_id: 's1', stage_position: 0, ordinal: 2, text: { tr: 'Zor soru', en: 'Hard one' }, correct_letters: 'A', correct_value: null,
      correct: 1, teams: 5, avg_ms: 2000, top_wrong: { option: 'C', count: 3 },
    },
    fastest: { team_id: 'team-id-1', avg_ms: 2140 },
    streak: { team_ids: ['team-id-1', 'team-id-2'], length: 2 },
    views: ['hardest', 'fastest', 'streak'],
    versus_winners: [],
    ...over,
  }
}
