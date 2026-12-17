import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmInline } from './ConfirmInline'
import { btnPrimary } from './ui'

/** `game_open` hatasında iki yol: açık oyuna git ya da (onayla) onu bitirip yenisini başlat. */
export function OpenGameChoice({ pending, onGo, onCloseAndStart }: { pending: boolean; onGo: () => void; onCloseAndStart: () => void }): JSX.Element {
  const { t } = useTranslation('studio')
  return (
    <div className="flex flex-wrap items-start gap-2">
      <button type="button" className={btnPrimary} disabled={pending} onClick={onGo}>
        {t('play.go_open')}
      </button>
      <ConfirmInline
        label={t('play.close_and_start')}
        variant="secondary"
        message={t('play.close_and_start_confirm')}
        confirmLabel={t('play.close_and_start_yes')}
        pending={pending}
        onConfirm={onCloseAndStart}
      />
    </div>
  )
}
