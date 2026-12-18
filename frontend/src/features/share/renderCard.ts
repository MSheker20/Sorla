import type { Theme } from '@/api/types'
import { teamColorProps } from '@/components/team/hues'
import { isTeamShape, SHAPE_PATHS, SHAPE_ROTATION } from '@/components/team/shapes'
import { buildThemeCss, parseThemeColors, relativeLuminance } from '@/lib/theme'

import type { CardSpec, CardTeam, GameCardSpec, TeamCardSpec } from './cardSpec'
import { fitText } from './fitText'

/** Kare kart: WhatsApp ve Instagram'da kırpılmaz. */
export const CARD_SIZE = 1080
const PAD = 80
const INNER = CARD_SIZE - PAD * 2
const PROBE_ID = 'sorla-card-probe'
/** Sunucudaki tema eşiği (PC §3.4); altında yerleşik temaya düşülür. */
const MIN_CONTRAST = 4.5

/** Kartı çizip PNG dosyası döner. Renk ve yazı tipi oyunun temasından, yalnız `index.css` tokenlarıyla gelir. */
export async function renderCard(spec: CardSpec, theme: Theme | null | undefined): Promise<File> {
  const canvas = document.createElement('canvas')
  canvas.width = CARD_SIZE
  canvas.height = CARD_SIZE
  const ctx = canvas.getContext('2d')
  if (ctx === null) throw new Error('canvas 2d yok')
  const probe = openProbe(readable(theme) ? theme : null)
  try {
    const pen = new Pen(ctx, probe)
    // Yazı tipi inmeden çizilmez; metin verilir ki Türkçe harflerin dosyası da insin.
    const text = `${JSON.stringify(spec)} Sorla…`
    await Promise.all([pen.font(800, 40), pen.font(600, 40), pen.font(600, 40, 'mono'), pen.font(700, 40, 'logo')].map((f) => document.fonts.load(f, text)))
    drawFrame(pen, spec)
    if (spec.kind === 'team') drawTeam(pen, spec)
    else drawGame(pen, spec)
  } finally {
    probe.close()
  }
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/png')
  })
  if (blob === null) throw new Error('png üretilemedi')
  return new File([blob], spec.fileName, { type: 'image/png' })
}

function readable(theme: Theme | null | undefined): boolean {
  const c = parseThemeColors(theme?.colors)
  // Rengi olmayan tema yerleşik renkleri kullanır.
  if (c === null) return true
  const ratio = (a: string, b: string): number => {
    const [x, y] = [relativeLuminance(a), relativeLuminance(b)]
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
  }
  return ([[c.text, c.background], [c.text, c.surface], [c.on_primary, c.primary]] as const).every(([a, b]) => ratio(a, b) >= MIN_CONTRAST)
}

interface Probe {
  color: (css: string, team?: string) => string
  family: (token: string) => string
  close: () => void
}

/** Görünmez öğe: CSS değişkenleri tuvalin anlayacağı değere tarayıcıda çözülür. */
function openProbe(theme: Theme | null | undefined): Probe {
  const style = document.createElement('style')
  style.textContent = buildThemeCss(theme, `#${PROBE_ID}`)
  const root = document.createElement('div')
  root.id = PROBE_ID
  root.dataset.theme = 'paper'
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
class Pen {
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

/** Zemin, wordmark (`Wordmark` bileşeninin tuval karşılığı), tarih ve oyun adı. */
function drawFrame(pen: Pen, spec: CardSpec): void {
  const { ctx } = pen
  ctx.fillStyle = pen.paper
  ctx.fillRect(0, 0, CARD_SIZE, CARD_SIZE)

  const em = 64
  const dot = em * 0.53
  const gap = em * 0.03
  const s = pen.width('s', 700, em, 'logo')
  const rest = pen.width('rla', 700, em, 'logo')
  const w = em * 0.86 + s + dot + gap * 2 + rest
  const h = em * 1.38
  for (const [dy, color] of [[em * 0.1, pen.ink], [0, pen.accent]] as const) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(PAD, PAD + dy, w, h, h / 2)
    ctx.fill()
  }
  const base = PAD + em * 0.94
  let x = PAD + em * 0.43
  pen.text('s', x, base, 700, em, pen.onAccent, { face: 'logo' })
  x += s + gap
  ctx.fillStyle = pen.onAccent
  ctx.beginPath()
  ctx.arc(x + dot / 2, base - dot / 2, dot * 0.47, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = pen.accent
  ctx.lineWidth = dot / 8
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  for (const [px, py] of [[19, 33], [28, 42], [46, 22]] as const) ctx.lineTo(x + (px / 64) * dot, base - dot + (py / 64) * dot)
  ctx.stroke()
  pen.text('rla', x + dot + gap, base, 700, em, pen.onAccent, { face: 'logo' })

  pen.text(spec.date, CARD_SIZE - PAD, PAD + h / 2 + 11, 600, 32, pen.muted, { face: 'mono', align: 'right' })
}

function drawTeam(pen: Pen, spec: TeamCardSpec): void {
  pen.fitted(spec.title, { x: PAD, y: 190, w: INNER, h: 110 }, 600, [44, 38, 34], pen.muted, { align: 'center', lines: 2 })
  pen.mark(spec.team, CARD_SIZE / 2 - 95, 315, 190)
  pen.fitted(spec.team.name, { x: PAD, y: 515, w: INNER, h: 140 }, 800, [92, 76, 62, 52], pen.ink, { align: 'center', lines: 2 })
  const praise = spec.praise
  if (spec.rank !== null) {
    pen.fitted(spec.rank, { x: PAD, y: 665, w: INNER, h: praise === null ? 160 : 105 }, 800, praise === null ? [128, 104] : [100, 84], pen.accent, { align: 'center' })
  }
  if (praise !== null) pen.fitted(praise, { x: PAD, y: 775, w: INNER, h: 50 }, 600, [34, 30, 26], pen.ink, { align: 'center' })
  const gap = 24
  const w = (INNER - gap * (spec.stats.length - 1)) / spec.stats.length
  spec.stats.forEach((st, i) => {
    const x = PAD + i * (w + gap)
    pen.box(x, 845, w, 150, pen.surface, 8)
    pen.fitted(st.label, { x: x + 16, y: 857, w: w - 32, h: 44 }, 600, [30, 26, 22], pen.muted, { align: 'center' })
    pen.fitted(st.value, { x: x + 16, y: 903, w: w - 32, h: 80 }, 600, [64, 52, 40], pen.ink, { align: 'center', face: 'mono' })
  })
}

function drawGame(pen: Pen, spec: GameCardSpec): void {
  pen.fitted(spec.title, { x: PAD, y: 195, w: INNER, h: 190 }, 800, [84, 70, 58, 48], pen.ink, { align: 'center', lines: 2 })
  const h = 140
  spec.rows.forEach((r, i) => {
    const y = 415 + i * (h + 28)
    const first = r.rank === '1'
    pen.box(PAD, y, INNER, h, first ? pen.accent : pen.surface, 8)
    const color = first ? pen.onAccent : pen.ink
    pen.fitted(r.rank, { x: PAD + 16, y, w: 80, h }, 800, [76, 60], color, { align: 'center' })
    // Pul kendi renginde kalır; vurgu zemininde de seçilsin diye kâğıt rengi daire üstündedir.
    pen.ctx.fillStyle = pen.paper
    pen.ctx.beginPath()
    pen.ctx.arc(PAD + 160, y + h / 2, 52, 0, Math.PI * 2)
    pen.ctx.fill()
    pen.mark(r.team, PAD + 126, y + h / 2 - 34, 68)
    pen.fitted(r.points, { x: CARD_SIZE - PAD - 244, y, w: 220, h }, 600, [42, 36, 30], color, { align: 'right' })
    pen.fitted(r.team.name, { x: PAD + 236, y, w: INNER - 236 - 264, h }, 800, [50, 42, 36, 30], color, { lines: 2 })
  })
  pen.fitted(spec.footer.join(' · '), { x: PAD, y: 935, w: INNER, h: 70 }, 600, [36, 32, 28, 24], pen.muted, { align: 'center' })
}
