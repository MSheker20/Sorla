import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { HostState } from '@/api/types'

import { MenuButton } from './MenuButton'
import { DevicesDialog, RemoveTeamDialog, StageTeamsDialog, WithdrawDialog } from './TeamDialogs'
import { btnSecondary } from './ui'

const ITEMS = ['stage_teams', 'withdraw', 'devices', 'remove_team'] as const
type Item = (typeof ITEMS)[number]

interface ActionsMenuProps {
  state: HostState
  locales: readonly string[]
  connected: boolean
  disabled: boolean
}

/** "Grup işlemleri ▾": hazır grup modunda etap grubu düzenleme, grup çekme, cihazlar ve çıkarma (DESIGN §5.2). */
export function ActionsMenu({ state, locales, connected, disabled }: ActionsMenuProps): JSX.Element | null {
  const { t } = useTranslation('host')
  const [dialog, setDialog] = useState<Item | null>(null)
  if (state.game.join_mode !== 'teams' || state.session === null) return null
  const closeDialog = (): void => {
    setDialog(null)
  }
  return (
    <>
      <MenuButton
        label={t('actions.label')}
        className={btnSecondary}
        placement="left-0 top-full mt-1"
        disabled={disabled || !connected}
        items={ITEMS.map((item) => ({
          id: item,
          label: t(`actions.${item}`),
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
