import type { JSX } from 'react'

import { TeamMark, type TeamIdentity } from './TeamMark'

interface TeamBadgeProps {
  team: TeamIdentity
  /** Çözümlü grup adı (Text → string). */
  name: string
  /** Şekil boyutu (CSS uzunluğu). */
  markSize?: string
  className?: string
}

/** Şekil + numara + ad; uzun ad tek satırda kırpılır, tam ad `title` ile verilir. */
export function TeamBadge({ team, name, markSize = '1.25em', className }: TeamBadgeProps): JSX.Element {
  return (
    <span className={`inline-flex min-w-0 max-w-full items-center gap-2 ${className ?? ''}`.trim()}>
      <TeamMark team={team} size={markSize} />
      {team.number !== undefined && (
        <span className="shrink-0 font-mono font-bold tabular-nums">{team.number}</span>
      )}
      <span className="min-w-0 truncate" title={name}>
        {name}
      </span>
    </span>
  )
}
