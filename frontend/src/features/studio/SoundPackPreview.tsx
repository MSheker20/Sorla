import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/Dialog'
import { SOUND_SLOTS, slotAssetKey } from '@/features/display/soundSlots'

import { studioText } from './errorText'
import type { PackSounds, SoundPackPreview } from './soundPackLogic'
import { btnSecondary } from './ui'

/** Ses paketi kartındaki dinle/durdur düğmesi (DESIGN §7.5). */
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

/** Paketin 13 sesini tek tek dinletir; çalma anahtarı `<paket>:<yuva>`. */
export function SoundPackDialog({
  packKey,
  name,
  sounds,
  preview,
  onClose,
}: {
  packKey: string
  name: string
  sounds: PackSounds
  preview: SoundPackPreview
  onClose: () => void
}): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  return (
    <Dialog title={name} onClose={onClose} className="max-w-2xl">
      <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {SOUND_SLOTS.map((slot) => {
          const key = `${packKey}:${slot}`
          const label = studioText(i18n, `theme.slot.${slotAssetKey(slot)}`)
          return (
            <li key={slot} className="flex items-center justify-between gap-3">
              <span>{label}</span>
              <PreviewButton
                name={label}
                active={preview.playing === key}
                onClick={() => {
                  preview.toggle(key, sounds, [[slot, 0]])
                }}
              />
            </li>
          )
        })}
      </ul>
      <div className="flex justify-end">
        <button type="button" className={btnSecondary} onClick={onClose}>
          {t('theme.sound_pack_close')}
        </button>
      </div>
    </Dialog>
  )
}
