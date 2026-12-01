import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { HostResults } from '@/api/types'
import { createI18n, LANGUAGE_STORAGE_KEY } from '@/i18n'

import { makeState, makeTeam } from './hostFixtures'
import { StageResults } from './StageResults'

const team1 = makeTeam(1)
const team2 = makeTeam(2)
const team3 = makeTeam(3)
const teams = [team1, team2, team3]

function setup(results: HostResults | undefined, selection: string[] = [], onToggle = vi.fn()) {
  const state = makeState('stage_results', { teams, results })
  const view = render(
    <I18nextProvider i18n={createI18n()}>
      <StageResults state={state} locales={['tr']} selection={selection} onToggle={onToggle} />
    </I18nextProvider>,
  )
  return { view, onToggle }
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
        { team_id: team2.id, rank: 1, total: 80, correct_count: 8 },
        { team_id: team1.id, rank: 2, total: 50, correct_count: 5 },
      ],
      tie: null,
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
    const { onToggle } = setup(
      {
        ranking: [
          { team_id: team1.id, rank: 1, total: 50, correct_count: 5 },
          { team_id: team2.id, rank: 1, total: 50, correct_count: 5 },
          { team_id: team3.id, rank: 3, total: 10, correct_count: 1 },
        ],
        tie: { rank: 1, team_ids: [team1.id, team2.id], slots: 1 },
      },
      [team2.id],
    )
    const tie = screen.getByRole('group', { name: 'Eşitlik (sıra 1): 1 grup ilerler' })
    const boxes = within(tie).getAllByRole('checkbox')
    expect(boxes).toHaveLength(2)
    expect(boxes[0]).not.toBeChecked()
    expect(boxes[1]).toBeChecked()
    expect(within(tie).getByText('Seçilen 1 / 1')).toBeInTheDocument()
    await user.click(boxes[0] as HTMLElement)
    expect(onToggle).toHaveBeenCalledWith(team1.id)
  })
})
