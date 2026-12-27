import type { Theme } from '@/api/types'
import { teamColorProps } from '@/components/team/hues'
import { isTeamShape, SHAPE_PATHS, SHAPE_ROTATION } from '@/components/team/shapes'
import { buildThemeCss } from '@/lib/theme'

import type { CardTeam } from './cardSpec'
import { fitText } from './fitText'

const PROBE_ID = 'sorla-card-probe'

export interface Probe {
  color: (css: string, team?: string) => string
  family: (token: string) => string
  close: () => void
}

/** Görünmez öğe: CSS değişkenleri tuvalin anlayacağı değere tarayıcıda çözülür. `sheet`: beyaz kâğıt (yazdırılan kart). */
export function openProbe(theme: Theme | null | undefined, sheet = false): Probe {
  const style = document.createElement('style')
  style.textContent = buildThemeCss(theme, `#${PROBE_ID}`)
  const root = document.createElement('div')
  root.id = PROBE_ID
  root.dataset.theme = 'paper'
  if (sheet) root.dataset.sheet = ''
  root.hidden = true
  const el = document.createElement('span')
  root.append(el)
  document.head.append(style)
  document.body.append(root)
  return {
    color: (css, team) => {
      if (team !== undefined) {
        const { style: vars, ...data } = teamColorProps(team)
        for (const [k, v] of Object.entries(data)) el.setAttribute(k, v)
        for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, String(v))
      }
      el.style.color = css
      return getComputedStyle(el).color
    },
    family: (token) => {
      el.style.fontFamily = `var(${token})`
      return getComputedStyle(el).fontFamily
    },
    close: () => {
      style.remove()
      root.remove()
    },
  }
}

type Face = 'sans' | 'mono' | 'logo'

/** Tuval üstünde küçük yardımcılar: renk, yazı tipi ve sığdırılmış metin. */
export class Pen {
  readonly paper: string
  readonly surface: string
  readonly ink: string
  readonly muted: string
  readonly accent: string
  readonly onAccent: string
  private readonly families: Record<Face, string>
  readonly ctx: CanvasRenderingContext2D
  private readonly probe: Probe

  constructor(ctx: CanvasRenderingContext2D, probe: Probe) {
    this.ctx = ctx
    this.probe = probe
    this.paper = probe.color('var(--c-paper)')
    this.surface = probe.color('var(--c-paper-2)')
    this.ink = probe.color('var(--c-ink)')
    this.muted = probe.color('var(--c-ink-muted)')
    this.accent = probe.color('var(--c-accent)')
    this.onAccent = probe.color('var(--c-on-accent)')
    this.families = { sans: probe.family('--f-sans'), mono: probe.family('--f-mono'), logo: probe.family('--f-logo') }
  }

  font(weight: number, size: number, face: Face = 'sans'): string {
    return `${String(weight)} ${String(size)}px ${this.families[face]}`
  }

  width(text: string, weight: number, size: number, face: Face = 'sans'): number {
    this.ctx.font = this.font(weight, size, face)
    return this.ctx.measureText(text).width
  }

  /** Tek satır; `y` taban çizgisidir. */
  text(text: string, x: number, y: number, weight: number, size: number, color: string, opts: { face?: Face; align?: CanvasTextAlign } = {}): void {
    this.ctx.font = this.font(weight, size, opts.face)
    this.ctx.fillStyle = color
    this.ctx.textAlign = opts.align ?? 'left'
    this.ctx.fillText(text, x, y)
  }

  /** Sığdırılmış metni `box` içinde dikey ortalar. */
  fitted(text: string, box: { x: number; y: number; w: number; h: number }, weight: number, sizes: readonly number[], color: string, opts: { align?: CanvasTextAlign; lines?: number; face?: Face } = {}): void {
    const { size, lines } = fitText((t, s) => this.width(t, weight, s, opts.face), text, box.w, opts.lines ?? 1, sizes)
    const step = size * 1.1
    const x = opts.align === 'center' ? box.x + box.w / 2 : opts.align === 'right' ? box.x + box.w : box.x
    // 0.35em: taban çizgisinden harf ortasına.
    const first = box.y + box.h / 2 - ((lines.length - 1) * step) / 2 + size * 0.35
    lines.forEach((l, i) => {
      this.text(l, x, first + i * step, weight, size, color, opts)
    })
  }

  box(x: number, y: number, w: number, h: number, fill: string, shadow = 0): void {
    const { ctx } = this
    if (shadow > 0) {
      ctx.fillStyle = this.ink
      ctx.beginPath()
      ctx.roundRect(x + shadow, y + shadow, w, h, 16)
      ctx.fill()
    }
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 16)
    ctx.fillStyle = fill
    ctx.fill()
    ctx.lineWidth = 5
    ctx.strokeStyle = this.ink
    ctx.stroke()
  }

  mark(team: CardTeam, x: number, y: number, size: number): void {
    const { ctx } = this
    const shape = isTeamShape(team.shape) ? team.shape : 'circle'
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(size / 24, size / 24)
    ctx.translate(12, 12)
    ctx.rotate(((SHAPE_ROTATION[shape] ?? 0) * Math.PI) / 180)
    ctx.translate(-12, -12)
    const path = new Path2D(SHAPE_PATHS[shape])
    const color = this.probe.color('var(--g-color)', team.color)
    if (team.fill === 'ring') {
      ctx.strokeStyle = color
      ctx.lineWidth = 5
      ctx.lineJoin = 'round'
      ctx.stroke(path)
    } else {
      ctx.fillStyle = color
      ctx.fill(path)
    }
    ctx.restore()
  }
}
