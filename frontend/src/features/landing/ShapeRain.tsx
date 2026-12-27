import type { CSSProperties, JSX } from 'react'

import { teamColorProps } from '@/components/team/hues'
import { SHAPE_PATHS, type TeamShape } from '@/components/team/shapes'

const COUNT = 34
const SHAPES: readonly TeamShape[] = ['circle', 'square', 'triangle', 'diamond', 'plus', 'star', 'pentagon', 'half_disc']
/** Yakınlık 0–1: yakın şekil büyük ve hızlıdır. */
const NEAR = [0, 1, 0.45, 0.2, 0.75] as const

/** Konum ve gecikme ayrı altın oran adımlarıyla dağılır; aynı adım çapraz diziler oluşturur. */
const DROPS = Array.from({ length: COUNT }, (_, i) => {
  const near = NEAR[i % NEAR.length] ?? 0
  const seconds = 21 - near * 11
  const angle = (i * 47) % 360
  const turn = (i % 2 === 0 ? -1 : 1) * (120 + near * 160)
  const { style, ...color } = teamColorProps(`team-${String(((i * 4) % 9) + 1)}`)
  return {
    id: `drop-${String(i)}`,
    path: SHAPE_PATHS[SHAPES[(i * 5) % SHAPES.length] ?? 'circle'],
    ring: i % 4 === 3,
    color,
    style: {
      ...style,
      '--x': `${(((i * 0.7549 + 0.03) % 1) * 104 - 5).toFixed(1)}%`,
      '--size': `${String(Math.round(26 + near * 62))}px`,
      '--rest': String((i * 38) % 97),
      '--time': `${seconds.toFixed(1)}s`,
      '--delay': `${(-seconds * ((i * 0.5698 + 0.2) % 1)).toFixed(2)}s`,
      '--from': `${String(angle)}deg`,
      '--to': `${String(angle + turn)}deg`,
      '--drift': `${String(-30 - near * 50)}px`,
    } as CSSProperties,
  }
})

/** Arka planda yağmur gibi akan grup şekilleri (DESIGN §5.0). Birikmez; yalnız `transform` oynar. */
export function ShapeRain({ paused }: { paused: boolean }): JSX.Element {
  return (
    <div aria-hidden="true" className="shape-rain" data-paused={paused}>
      {DROPS.map((drop) => (
        <svg key={drop.id} {...drop.color} viewBox="0 0 24 24" focusable="false" data-ring={drop.ring} style={drop.style}>
          <path d={drop.path} />
        </svg>
      ))}
    </div>
  )
}
