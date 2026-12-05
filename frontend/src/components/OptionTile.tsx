import type { JSX } from 'react'

import { optionPos } from './optionPos'

/** DESIGN §3.1.5: şık konumuna göre sabit şekil (renk körlüğü güvencesi). Konum 6'dan sonra başa döner. */
const SHAPES = [
  'M12 3 L22 20 H2 Z', // A ▲
  'M12 2 L22 12 L12 22 L2 12 Z', // B ◆
  'M12 2 a10 10 0 1 0 0.01 0 Z', // C ●
  'M3 3 H21 V21 H3 Z', // D ■
  'M12 2 L14.9 8.6 L22 9.3 L16.6 14 L18.2 21 L12 17.3 L5.8 21 L7.4 14 L2 9.3 L9.1 8.6 Z', // E ★
  'M9 2 H15 V9 H22 V15 H15 V22 H9 V15 H2 V9 H9 Z', // F ✚
] as const

export function OptionShape({ index, size = '2.5rem' }: { index: number; size?: string }): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="currentColor">
      <path d={SHAPES[optionPos(index)]} />
    </svg>
  )
}

interface OptionTileProps {
  index: number
  letter: string
  className?: string
}

/** Play ve display ortak kimliği (DESIGN §3.1.5). Harf + şekil + renk; dekoratif (erişilebilir ad üst öğeden gelir). Renk `data-opt` tokenlarından. */
export function OptionTile({ index, letter, className = '' }: OptionTileProps): JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-opt={String(optionPos(index))}
      className={`relative flex size-full items-center justify-center bg-opt text-opt-on ${className}`}
    >
      <span className="absolute left-3 top-3">
        <OptionShape index={index} />
      </span>
      <span className="font-mono text-[4rem] font-bold leading-none">{letter}</span>
    </span>
  )
}
