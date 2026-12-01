import type { JSX } from 'react'

import { teamColorProps } from './hues'
import { isTeamShape, SHAPE_PATHS, SHAPE_ROTATION, type TeamFill } from './shapes'

export interface TeamIdentity {
  /** `team-1` … `team-20` */
  color: string
  /** 10 şekil anahtarından biri; bilinmiyorsa `circle` çizilir. */
  shape: string
  fill: string
  /** Grup numarası (`StageTeam.position`); işarette değil rozette gösterilir. */
  number?: number
}

interface TeamMarkProps {
  team: TeamIdentity
  /** CSS uzunluğu; varsayılan `1em`. */
  size?: string
  /** Verilirse işaret anlamlı görsel olur (`role="img"`); verilmezse dekoratiftir. */
  label?: string
  className?: string
}

/** Grup damgası: şekil + dolgu, rengi `--g-color` değişkeninden alır (DESIGN §3.1.4). */
export function TeamMark({ team, size = '1em', label, className }: TeamMarkProps): JSX.Element {
  const shape = isTeamShape(team.shape) ? team.shape : 'circle'
  const fill: TeamFill = team.fill === 'ring' ? 'ring' : 'solid'
  const rotation = SHAPE_ROTATION[shape]
  const path = (
    <path
      d={SHAPE_PATHS[shape]}
      data-shape={shape}
      data-fill={fill}
      fill={fill === 'solid' ? 'currentColor' : 'none'}
      stroke={fill === 'ring' ? 'currentColor' : 'none'}
      strokeWidth={fill === 'ring' ? 5 : undefined}
      strokeLinejoin="round"
      transform={rotation === undefined ? undefined : `rotate(${String(rotation)} 12 12)`}
    />
  )
  const { style, ...dataProps } = teamColorProps(team.color)

  return (
    <svg
      {...dataProps}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={`shrink-0 text-group ${className ?? ''}`.trim()}
      style={style}
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
      focusable="false"
    >
      {path}
    </svg>
  )
}
