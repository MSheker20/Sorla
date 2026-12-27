export interface PdfImage {
  jpeg: Uint8Array
  /** Piksel boyutu. */
  width: number
  height: number
  /** Sayfadaki yeri ve boyutu (mm, sol üstten). */
  x: number
  y: number
  w: number
  h: number
}

const PT_PER_MM = 72 / 25.4

/** Yalnız JPEG görsellerden oluşan PDF (PDF 1.4). Metin, yazı tipi ve bağlantı taşımaz; bunun için kütüphane alınmadı. */
export function imagePdf(pages: readonly (readonly PdfImage[])[], pageMm: { w: number; h: number }): Blob {
  const enc = new TextEncoder()
  const parts: Uint8Array<ArrayBuffer>[] = []
  const offsets: number[] = []
  let length = 0
  const push = (data: string | Uint8Array): void => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data.slice()
    parts.push(bytes)
    length += bytes.length
  }
  const object = (id: number, dict: string, stream?: string | Uint8Array): void => {
    offsets[id] = length
    push(`${String(id)} 0 obj\n${dict}\n`)
    if (stream !== undefined) {
      push('stream\n')
      push(stream)
      push('\nendstream\n')
    }
    push('endobj\n')
  }
  const pt = (mm: number): string => (mm * PT_PER_MM).toFixed(3)

  push('%PDF-1.4\n')
  // İkili içerik işareti: aktaran yazılım dosyayı metin sanmasın.
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))

  // 1: katalog, 2: sayfa ağacı; ardından her sayfa için sayfa, içerik ve görseller.
  let next = 3
  const pageIds: number[] = []
  for (const images of pages) {
    const page = next
    const content = page + 1
    const first = page + 2
    next = first + images.length
    pageIds.push(page)
    const xobjects = images.map((_, i) => `/I${String(i)} ${String(first + i)} 0 R`).join(' ')
    object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pt(pageMm.w)} ${pt(pageMm.h)}] /Resources << /XObject << ${xobjects} >> >> /Contents ${String(content)} 0 R >>`)
    // PDF'te başlangıç sol alttır.
    const draw = images.map((m, i) => `q ${pt(m.w)} 0 0 ${pt(m.h)} ${pt(m.x)} ${pt(pageMm.h - m.y - m.h)} cm /I${String(i)} Do Q`).join('\n')
    object(content, `<< /Length ${String(draw.length)} >>`, draw)
    images.forEach((m, i) => {
      object(
        first + i,
        `<< /Type /XObject /Subtype /Image /Width ${String(m.width)} /Height ${String(m.height)} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${String(m.jpeg.length)} >>`,
        m.jpeg,
      )
    })
  }
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  object(2, `<< /Type /Pages /Count ${String(pageIds.length)} /Kids [${pageIds.map((id) => `${String(id)} 0 R`).join(' ')}] >>`)

  const xref = length
  const entries = offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)
  push(`xref\n0 ${String(next)}\n0000000000 65535 f \n${entries.join('')}trailer\n<< /Size ${String(next)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n%%EOF\n`)
  return new Blob(parts, { type: 'application/pdf' })
}
