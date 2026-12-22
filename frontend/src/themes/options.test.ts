import { describe, expect, it } from 'vitest'

import css from './options.css?raw'
import { THEME_STYLES } from '.'
import { OPTION_SHAPES } from './optionShapes'

type Lab = [number, number, number]
type Lch = [number, number, number]

const lab = ([l, c, h]: Lch): Lab => [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)]

function linear(lch: Lch): Lab {
  const [L, a, b] = lab(lch)
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const rgb: Lab = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return rgb.map((v) => Math.min(1, Math.max(0, v))) as Lab
}

const luminance = (lch: Lch): number => {
  const [r, g, b] = linear(lch)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (x: Lch, y: Lch): number => {
  const [hi, lo] = [luminance(x), luminance(y)].sort((p, q) => q - p) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

function toLab([r, g, b]: Lab): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  ]
}

/** Machado 2009, tam şiddet: normal, protan, döteran, tritan. */
const VISION: Record<string, [Lab, Lab, Lab]> = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
}

function distance(x: Lch, y: Lch, m: [Lab, Lab, Lab]): number {
  const see = (c: Lch): Lab => {
    const rgb = linear(c)
    return toLab(m.map((row) => Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2])) as Lab)
  }
  const [p, q] = [see(x), see(y)]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}

const RULE = /\[data-opts='([a-z]+)'\] \[data-opt='(\d)'\] \{ --opt-color: light-dark\(oklch\(([\d. ]+)\), oklch\(([\d. ]+)\)\); \}/g
const colors = new Map<string, { light: Lch[]; dark: Lch[] }>()
for (const [, style = '', pos = '', light = '', dark = ''] of css.matchAll(RULE)) {
  const entry = colors.get(style) ?? { light: [], dark: [] }
  entry.light[Number(pos)] = light.split(' ').map(Number) as Lch
  entry.dark[Number(pos)] = dark.split(' ').map(Number) as Lch
  colors.set(style, entry)
}
// `--opt-on` (index.css): açık zeminde krem, koyuda mürekkep.
const ON = { light: [0.97, 0.012, 85] as Lch, dark: [0.19, 0.012, 70] as Lch }

describe.each(THEME_STYLES.filter((s) => s !== 'stamp'))('%s şık kimliği', (style) => {
  it('altı farklı şekil tanımlar', () => {
    expect(new Set(OPTION_SHAPES[style]).size).toBe(6)
  })

  it.each(['light', 'dark'] as const)('%s: harf ≥ 4.5:1, renkler her görüşte ayrışır', (mode) => {
    const set = colors.get(style)?.[mode] ?? []
    expect(set).toHaveLength(6)
    for (const [i, c] of set.entries()) expect(ratio(c, ON[mode]), `${String(i)} yazı`).toBeGreaterThanOrEqual(4.5)
    const close: string[] = []
    // Eşik Sorla'nın kendi A–D renklerinin en düşük değerine yakındır; renk tek başına kimlik değildir (harf ve şekil de var).
    for (const [vision, m] of Object.entries(VISION))
      for (let i = 0; i < 4; i++)
        for (let j = i + 1; j < 4; j++) {
          const d = distance(set[i] as Lch, set[j] as Lch, m)
          if (d < (vision === 'normal' ? 0.12 : 0.05)) close.push(`${vision} ${String(i)}-${String(j)} ${d.toFixed(3)}`)
        }
    expect(close).toEqual([])
  })
})
