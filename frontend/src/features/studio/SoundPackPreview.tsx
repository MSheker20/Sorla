import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { btnSecondary } from './ui'

/** Dinle/durdur düğmesi: ses paketi ya da tek yuva (DESIGN §7.5). */
export function PreviewButton({
  name,
  active,
  onClick,
}: {
  name: string
  active: boolean
  onClick: () => void
}): JSX.Element {
  const { t } = useTranslation('studio')
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={t(active ? 'theme.sound_pack_stop' : 'theme.sound_pack_listen', { name })}
      className={`${btnSecondary} px-3 aria-pressed:bg-accent aria-pressed:text-on-accent`}
      onClick={onClick}
    >
      <span aria-hidden="true">{active ? '■' : '▶'}</span>
    </button>
  )
}
