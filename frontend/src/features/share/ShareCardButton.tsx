import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { Theme } from '@/api/types'

import type { CardSpec } from './cardSpec'
import { canShareFile, shareOrSave } from './shareCard'

interface Props {
  spec: CardSpec
  theme: Theme | undefined
}

/**
 * Telefonda "Kartı paylaş". Kart önceden çizilir: Safari paylaşma menüsünü yalnız dokunuşun hemen ardından açar,
 * çizimi beklersek izin düşer.
 */
export function ShareCardButton({ spec, theme }: Props): JSX.Element {
  const { t } = useTranslation('common')
  const [card, setCard] = useState<{ key: string; file: File | null } | null>(null)
  // Durum her olayda yeniden gelir; kart yalnız içeriği değişince çizilir.
  const key = JSON.stringify([spec, theme ?? null])

  useEffect(() => {
    let stale = false
    const [s, th] = JSON.parse(key) as [CardSpec, Theme | null]
    import('./renderCard')
      .then(({ renderCard }) => renderCard(s, th))
      .catch(() => null)
      .then((file) => {
        if (!stale) setCard({ key, file })
      })
      .catch(() => undefined)
    return () => {
      stale = true
    }
  }, [key])

  const ready = card?.key === key ? card : null
  if (ready !== null && ready.file === null) {
    return (
      <p role="alert" className="text-sm font-bold text-bad">
        {t('card.failed')}
      </p>
    )
  }
  const file = ready?.file ?? null
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        disabled={file === null}
        aria-busy={file === null}
        className="min-h-[3.5rem] rounded-2 border-ink bg-paper-2 px-4 text-lg font-bold disabled:opacity-60"
        style={{ borderWidth: 'var(--bw-2)' }}
        onClick={() => {
          if (file !== null) void shareOrSave(file)
        }}
      >
        {file !== null && !canShareFile(file) ? t('card.download') : t('card.share')}
      </button>
      <p className="text-sm text-ink-muted">{t('card.hint')}</p>
    </div>
  )
}
