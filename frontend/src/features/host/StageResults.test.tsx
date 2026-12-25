import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { HostResults } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { makeState, makeTeam } from './hostFixtures'
import { StageResults, StageSummary } from './StageResults'

const team1 = makeTeam(1)
const team2 = makeTeam(2)
const team3 = makeTeam(3)
const teams = [team1, team2, team3]

function setup(results: HostResults | undefined, selection: string[] = [], onSelect = vi.fn()) {
  const state = makeState('stage_results', { teams, results })
  const view = render(
    <I18nextProvider i18n={createI18n()}>
      <StageResults state={state} locales={['tr']} selection={selection} onSelect={onSelect} onTeam={vi.fn()} />
    </I18nextProvider>,
  )
  return { view, onSelect }
}

beforeEach(() => {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, 'tr')
})

describe('StageResults', () => {
  it('sonuç yoksa hiçbir şey çizmez', () => {
    const { view } = setup(undefined)
    expect(view.container).toBeEmptyDOMElement()
  })

  it('sıralamayı verilen sırayla, doğru sayısı ve puanla gösterir; eşitlik yoksa kutu yoktur', () => {
    setup({
      ranking: [
        { team_id: team2.id, rank: 1, total: 80, correct_count: 8, tiebreak_points: 0 },
        { team_id: team1.id, rank: 2, total: 50, correct_count: 5, tiebreak_points: 0 },
      ],
      tie: null,
      tiebreak: null,
      questions: [],
    })
    const rows = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Grup 2')
    expect(rows[0]).toHaveTextContent('8 doğru')
    expect(rows[0]).toHaveTextContent('80')
    expect(rows[1]).toHaveTextContent('Grup 1')
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
  })

  it('eşitlikte adaylar işaretlenebilir, seçim sayısı ipucunda görünür', async () => {
    const user = userEvent.setup()
    const { onSelect } = setup(
      {
        ranking: [
          { team_id: team1.id, rank: 1, total: 50, correct_count: 5, tiebreak_points: 0 },
          { team_id: team2.id, rank: 1, total: 50, correct_count: 5, tiebreak_points: 0 },
          { team_id: team3.id, rank: 3, total: 10, correct_count: 1, tiebreak_points: 0 },
        ],
        tie: { rank: 1, team_ids: [team1.id, team2.id], slots: 1 },
        tiebreak: { rounds_played: 0, questions_left: 2 },
        questions: [],
      },
      [team2.id],
    )
    const tie = screen.getByRole('group', { name: 'Eşitlik (sıra 1): 1 grup ilerler' })
    const boxes = within(tie).getAllByRole('checkbox')
    expect(boxes).toHaveLength(2)
    expect(boxes[0]).not.toBeChecked()
    expect(boxes[1]).toBeChecked()
    expect(within(tie).getByText('Seçilen 1 / 1')).toBeInTheDocument()
    expect(within(tie).getByTestId('tiebreak-note')).toHaveTextContent('Eşitlik turu için 2 soru kaldı')
    await user.click(boxes[0] as HTMLElement)
    expect(onSelect).toHaveBeenLastCalledWith([team2.id, team1.id])
    await user.click(boxes[1] as HTMLElement)
    expect(onSelect).toHaveBeenLastCalledWith([])
  })

  it('birincilik eşitliğinde ortak birincilik ya da tek grup seçilir; kendiliğinden seçim yoktur', async () => {
    const user = userEvent.setup()
    const results: HostResults = {
      ranking: [team1, team2].map((x) => ({ team_id: x.id, rank: 1, total: 50, correct_count: 5, tiebreak_points: 0 })),
      tie: { rank: 1, team_ids: [team1.id, team2.id], slots: 1, final: true },
      tiebreak: null,
      questions: [],
    }
    const { onSelect } = setup(results)
    const radios = within(screen.getByRole('group', { name: 'Birincilik eşit: 2 grup' })).getAllByRole('radio')
    expect(radios).toHaveLength(3)
    for (const radio of radios) expect(radio).not.toBeChecked()
    expect(screen.getByTestId('tiebreak-note')).toHaveTextContent('Eşitlik turu için soru yok')
    await user.click(screen.getByRole('radio', { name: 'Ortak birincilik' }))
    expect(onSelect).toHaveBeenLastCalledWith([team1.id, team2.id])
    await user.click(radios[2] as HTMLElement)
    expect(onSelect).toHaveBeenLastCalledWith([team2.id])
  })

  it('tur oynandıysa eşitlik puanı sütunu görünür; havuz bitince elle seçim istenir', () => {
    setup({
      ranking: [
        { team_id: team1.id, rank: 1, total: 50, correct_count: 5, tiebreak_points: 10 },
        { team_id: team2.id, rank: 2, total: 50, correct_count: 5, tiebreak_points: 0 },
        { team_id: team3.id, rank: 2, total: 50, correct_count: 5, tiebreak_points: 0 },
      ],
      tie: { rank: 2, team_ids: [team2.id, team3.id], slots: 1 },
      tiebreak: { rounds_played: 1, questions_left: 0 },
      questions: [],
    })
    const rows = within(screen.getByRole('list')).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Eşitlik 10')
    expect(screen.getByTestId('tiebreak-note')).toHaveTextContent('Eşitlik soruları bitti')
  })
})

describe('StageSummary', () => {
  it('birinci(ler)i ve soru başına doğru sayısını gösterir', () => {
    const results: HostResults = {
      ranking: [
        { team_id: team2.id, rank: 1, total: 20, correct_count: 2, tiebreak_points: 0 },
        { team_id: team1.id, rank: 2, total: 10, correct_count: 1, tiebreak_points: 0 },
      ],
      tie: null,
      tiebreak: null,
      questions: [{ text: { tr: 'Kolay soru' }, correct_count: 2 }, { text: { tr: 'Zor soru' }, correct_count: 1 }],
    }
    render(
      <I18nextProvider i18n={createI18n()}>
        <StageSummary state={makeState('stage_results', { teams, results })} locales={['tr']} />
      </I18nextProvider>,
    )
    expect(screen.getByRole('heading', { name: 'Grup 2' })).toBeInTheDocument()
    expect(screen.getByText('Birinci, 20 puan')).toBeInTheDocument()
    const rows = screen.getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('2 / 2 doğru')
    expect(rows[1]).toHaveTextContent('1 / 2 doğru')
  })
})
