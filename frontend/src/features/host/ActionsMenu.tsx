import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import { isSingleStage } from './hostLogic'
import { MenuButton } from './MenuButton'
import { JoinToggle } from './QuestionPane'
import { DevicesDialog, RemoveTeamDialog, RemoveTeamsDialog, StageTeamsDialog, WithdrawDialog } from './TeamDialogs'
import { btnSecondary } from './ui'
import type { HostRunner } from './useHostRunner'

const ITEMS = ['stage_teams', 'withdraw', 'devices', 'remove_team'] as const
type Item = (typeof ITEMS)[number]

interface ActionsMenuProps {
  state: HostState
  locales: readonly string[]
  connected: boolean
  runner: HostRunner
}

/** Açık girişte katılımı kapatma ve toplu çıkarma; "Grup işlemleri ▾": hazır grup modunda etap grubu düzenleme, grup çekme, cihazlar ve çıkarma (DESIGN §5.2). */
export function ActionsMenu({ state, locales, connected, runner }: ActionsMenuProps): JSX.Element | null {
  const { t } = useTranslation('host')
  const [dialog, setDialog] = useState<Item | 'remove_teams' | null>(null)
  if (state.session === null) return null
  const closeDialog = (): void => {
    setDialog(null)
  }
  if (state.game.join_mode === 'open') {
    if (state.game.status !== 'open') return null
    return (
      <div role="group" aria-label={t('actions.label')} className="flex flex-wrap items-end gap-2">
        <JoinToggle state={state} runner={runner} connected={connected} />
        <button
          type="button"
          className={btnSecondary}
          disabled={!connected || runner.pending !== null}
          onClick={() => {
            setDialog('remove_teams')
          }}
        >
          {t('actions.remove_teams')}
        </button>
        {dialog === 'remove_teams' && <RemoveTeamsDialog state={state} locales={locales} onClose={closeDialog} />}
      </div>
    )
  }
  return (
    <>
      <MenuButton
        label={t('actions.label')}
        className={btnSecondary}
        placement="left-0 top-full mt-1"
        disabled={runner.pending !== null || !connected}
        items={ITEMS.map((item) => ({
          id: item,
          label: t(isSingleStage(state) && (item === 'stage_teams' || item === 'withdraw') ? `single.${item}` : `actions.${item}`),
          onSelect: () => {
            setDialog(item)
          },
        }))}
      >
        {t('actions.label')} ▾
      </MenuButton>
      {dialog === 'stage_teams' && <StageTeamsDialog state={state} locales={locales} onClose={closeDialog} />}
      {dialog === 'withdraw' && <WithdrawDialog state={state} locales={locales} onClose={closeDialog} />}
      {dialog === 'devices' && <DevicesDialog state={state} locales={locales} onClose={closeDialog} />}
      {dialog === 'remove_team' && <RemoveTeamDialog state={state} locales={locales} onClose={closeDialog} />}
    </>
  )
}
