import i18n from '@/i18n'
import { fitText } from '@/features/share/fitText'
import { openProbe, Pen } from '@/features/share/pen'
import { formatJoinCode } from '@/lib/joinCode'
import { qrShape } from '@/lib/qr'

import { CARD_MM, cardFileName, chunk, joinUrl, PAGE_MM, sheetLayout, siteHost, type JoinCard, type PerPage } from './cardsLogic'
import { imagePdf, type PdfImage } from './imagePdf'

/** Birim başına piksel. Baskıda iki düzen de 300 dpi'ın üstündedir; mesajla giden görsel hafif kalır. */
const IMAGE_PX = 16
const PRINT_PX = 13

/** Gönderilecek kart görseli. */
export async function joinCardImage(card: JoinCard, origin: string): Promise<File> {
  const blob = await toBlob(await drawCard(card, origin, IMAGE_PX), 'image/png')
  return new File([blob], cardFileName(card), { type: 'image/png' })
}

/** Bütün kart görselleri tek zip'te; PNG zaten sıkışık olduğundan yalnız paketlenir. */
export async function joinCardsZip(cards: readonly JoinCard[], origin: string): Promise<Blob> {
  const { zipSync } = await import('fflate')
  const files: Record<string, Uint8Array> = {}
  for (const card of cards) {
    const image = await joinCardImage(card, origin)
    files[image.name] = new Uint8Array(await image.arrayBuffer())
  }
  return new Blob([zipSync(files, { level: 0 }).slice()], { type: 'application/zip' })
}

/** Yazdırma düzeniyle aynı A4 sayfaları. */
export async function joinCardsPdf(cards: readonly JoinCard[], origin: string, perPage: PerPage): Promise<Blob> {
  const { columns, scale } = sheetLayout(perPage)
  const w = CARD_MM.w * scale
  const h = CARD_MM.h * scale
  const left = (PAGE_MM.w - w * columns) / 2
  const top = (PAGE_MM.h - h * (perPage / columns)) / 2
  const pages: PdfImage[][] = []
  for (const group of chunk(cards, perPage)) {
    const page: PdfImage[] = []
    for (const [i, card] of group.entries()) {
      const canvas = await drawCard(card, origin, PRINT_PX * scale)
      const jpeg = new Uint8Array(await (await toBlob(canvas, 'image/jpeg', 0.92)).arrayBuffer())
      page.push({ jpeg, width: canvas.width, height: canvas.height, x: left + (i % columns) * w, y: top + Math.floor(i / columns) * h, w, h })
    }
    pages.push(page)
  }
  return imagePdf(pages, PAGE_MM)
}

async function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, type, quality)
  })
  if (blob === null) throw new Error('görsel üretilemedi')
  return blob
}

/** `TeamCard` bileşeninin tuval karşılığı; ölçüler onunla aynı birimdedir, `u` birimin piksel karşılığıdır. */
async function drawCard(card: JoinCard, origin: string, u: number): Promise<HTMLCanvasElement> {
  const tr = i18n.getFixedT('tr', 'host')
  const en = i18n.getFixedT('en', 'host')
  const host = siteHost(origin)
  const canvas = document.createElement('canvas')
  canvas.width = CARD_MM.w * u
  canvas.height = CARD_MM.h * u
  const ctx = canvas.getContext('2d')
  if (ctx === null) throw new Error('canvas 2d yok')
  const probe = openProbe(null, true)
  try {
    const pen = new Pen(ctx, probe)
    const labels = [tr('cards.instruction', { host }), en('cards.instruction', { host })]
    const codeLabel = `${tr('cards.code_label')} / ${en('cards.code_label')}`
    const number = tr('cards.team_no', { n: card.number })
    const code = formatJoinCode(card.joinCode)
    // Yazı tipi inmeden çizilmez; metin verilir ki Türkçe harflerin dosyası da insin.
    const text = [card.name, number, code, codeLabel, ...labels, '…'].join(' ')
    await Promise.all([pen.font(700, 40), pen.font(400, 40), pen.font(700, 40, 'mono'), pen.font(400, 40, 'mono')].map((f) => document.fonts.load(f, text)))

    ctx.fillStyle = pen.paper
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const line = 0.3 * u
    ctx.strokeStyle = pen.ink
    ctx.lineWidth = line
    ctx.strokeRect(line / 2, line / 2, canvas.width - line, canvas.height - line)

    // Başlık 16 birim: numara ve ad birlikte dikey ortalanır.
    pen.mark(card, 4.3 * u, 5.8 * u, 13 * u)
    const name = fitText((t, size) => pen.width(t, 700, size), card.name, 70.4 * u, 2, [5.4 * u])
    const step = name.size * 1.1
    const top = 12.3 * u - (3.75 * u + step * name.lines.length) / 2
    pen.text(number, 20.3 * u, top + 2.9 * u, 700, 3 * u, pen.ink, { face: 'mono' })
    name.lines.forEach((l, i) => {
      pen.text(l, 20.3 * u, top + 3.75 * u + step * (i + 0.82), 700, name.size, pen.ink)
    })

    pen.text(codeLabel, 4.3 * u, 26.7 * u, 400, 2.6 * u, pen.ink, { face: 'mono' })
    pen.text(code, 4.3 * u, 35.1 * u, 700, 8 * u, pen.ink, { face: 'mono' })
    labels.forEach((l, i) => {
      pen.fitted(l, { x: 4.3 * u, y: (42.4 + i * 10.4) * u, w: 46 * u, h: 9.4 * u }, 400, [2.5 * u, 2.2 * u], pen.ink, { lines: 3 })
    })

    const qr = qrShape(joinUrl(origin, card.joinCode))
    if (qr === null) throw new Error('qr üretilemedi')
    // Modül tam piksele oturur; yoksa kenarlar bulanıklaşır.
    const cell = Math.floor((39 * u) / qr.size)
    ctx.save()
    ctx.translate(Math.round(71.2 * u - (cell * qr.size) / 2), Math.round(43.2 * u - (cell * qr.size) / 2))
    ctx.scale(cell, cell)
    ctx.fillStyle = pen.ink
    ctx.fill(new Path2D(qr.d))
    ctx.restore()
  } finally {
    probe.close()
  }
  return canvas
}
