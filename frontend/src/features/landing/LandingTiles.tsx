import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigation } from 'react-router'

import { OptionShape } from '@/components/OptionTile'

const TILES = [
  { key: 'play', to: '/play', move: 'hop' },
  { key: 'studio', to: '/studio', move: 'spin' },
  { key: 'promo.watch', to: null, move: 'bounce' },
  { key: 'help', to: '/help', move: 'roll' },
] as const

/** Dört giriş, cevap şıkkı kılığında (DESIGN §5.0). Sayfa yüklenirken seçilen kalkar, ötekiler söner. */
export function LandingTiles({ onWatch }: { onWatch: () => void }): JSX.Element {
  const { t } = useTranslation()
  const target = useNavigation().location?.pathname

  return (
    <nav aria-label={t('landing.start')} className="grid auto-rows-fr grid-cols-2 gap-3">
      {TILES.map(({ key, to, move }, i) => {
        const picked = TILES.some((tile) => tile.to === target) ? to === target : undefined
        const props = {
          'data-opt': String(i),
          'data-move': move,
          'data-picked': picked,
          className: 'landing-tile rounded-2 bg-opt text-lg font-extrabold text-opt-on',
        }
        const content = (
          <>
            <OptionShape index={i} size="2.75rem" />
            <span>{t(`landing.${key}`)}</span>
          </>
        )
        return to === null ? (
          <button key={key} type="button" onClick={onWatch} {...props}>
            {content}
          </button>
        ) : (
          <Link key={key} to={to} {...props}>
            {content}
          </Link>
        )
      })}
    </nav>
  )
}
