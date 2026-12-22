import { useContext, type JSX } from 'react'

import { OptionStyleContext, shapesOf } from '@/themes/optionShapes'

import { optionPos } from './optionPos'

/** Şık konumuna göre stilin şekli (renk körlüğü güvencesi, DESIGN §3.1.5). Konum 6'dan sonra başa döner. */
export function OptionShape({ index, size = '2.5rem' }: { index: number; size?: string }): JSX.Element {
  const shapes = shapesOf(useContext(OptionStyleContext))
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="currentColor">
      <path d={shapes[optionPos(index)]} />
    </svg>
  )
}

interface OptionTileProps {
  index: number
  letter: string
  /** Küçük kutu (sonuç ekranı): şekil harfe binmesin. */
  compact?: boolean
  className?: string
}

/** Play ve display ortak kimliği (DESIGN §3.1.5). Harf + şekil + renk; dekoratif (erişilebilir ad üst öğeden gelir). Renk `data-opt` tokenlarından. */
export function OptionTile({ index, letter, compact = false, className = '' }: OptionTileProps): JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-opt={String(optionPos(index))}
      className={`opt-tile relative flex size-full items-center justify-center bg-opt text-opt-on ${className}`}
    >
      <span className={`absolute ${compact ? 'left-2 top-2' : 'left-3 top-3'}`}>
        <OptionShape index={index} size={compact ? '1.75rem' : '2.5rem'} />
      </span>
      <span className={`font-mono font-bold leading-none ${compact ? 'text-[3rem]' : 'text-[4rem]'}`}>{letter}</span>
    </span>
  )
}
