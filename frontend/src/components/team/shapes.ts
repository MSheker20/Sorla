/** Grup kimliği şekil kümesi (DESIGN §3.1.4). 24×24 viewBox; anahtarlar `Team.shape` değerleridir. */
export const TEAM_SHAPES = [
  'circle',
  'square',
  'triangle',
  'diamond',
  'plus',
  'star',
  'triangle_down',
  'cross',
  'pentagon',
  'half_disc',
] as const

export type TeamShape = (typeof TEAM_SHAPES)[number]
export type TeamFill = 'solid' | 'ring'

export function isTeamShape(value: string): value is TeamShape {
  return (TEAM_SHAPES as readonly string[]).includes(value)
}

function polygon(points: readonly (readonly [number, number])[]): string {
  return (
    points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`).join('') + 'Z'
  )
}

function regularStar(outer: number, inner: number, n: number, cy: number): string {
  const pts: [number, number][] = []
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 === 0 ? outer : inner
    const a = (Math.PI * i) / n - Math.PI / 2
    pts.push([12 + r * Math.cos(a), cy + r * Math.sin(a)])
  }
  return polygon(pts)
}

function regularPolygon(r: number, n: number, cy: number): string {
  const pts: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n - Math.PI / 2
    pts.push([12 + r * Math.cos(a), cy + r * Math.sin(a)])
  }
  return polygon(pts)
}

/** Her şeklin dış hatları; `ring` aynı yolun konturudur. */
export const SHAPE_PATHS: Record<TeamShape, string> = {
  circle: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z',
  square: 'M3.5 3.5h17v17h-17Z',
  triangle: 'M12 3L21.5 20.5H2.5Z',
  diamond: 'M12 2L22 12L12 22L2 12Z',
  plus: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
  star: regularStar(10, 4.4, 5, 12.8),
  triangle_down: 'M12 21L21.5 3.5H2.5Z',
  cross: 'M9.5 2.5h5v7h7v5h-7v7h-5v-7h-7v-5h7Z',
  pentagon: regularPolygon(10, 5, 12.8),
  half_disc: 'M10 3A9 9 0 0 1 10 21Z',
}

/** Çarpı artının 45° döndürülmüş halidir. */
export const SHAPE_ROTATION: Partial<Record<TeamShape, number>> = { cross: 45 }
