import type { Theme } from '@/api/types'
import { parseThemeColors, relativeLuminance } from '@/lib/theme'

import type { CardSpec, GameCardSpec, TeamCardSpec } from './cardSpec'
import { openProbe, Pen } from './pen'

/** Kare kart: WhatsApp ve Instagram'da kırpılmaz. */
export const CARD_SIZE = 1080
const PAD = 80
const INNER = CARD_SIZE - PAD * 2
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
