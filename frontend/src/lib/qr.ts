import qrcode from 'qrcode-generator'

/** Sessiz alan (modül). */
const QUIET_ZONE = 4

export interface QrShape {
  /** Sessiz alan dahil kenar uzunluğu (modül). */
  size: number
  /** Koyu modüllerin SVG yolu; ekranda `<path>`, tuvalde `Path2D` olur. */
  d: string
}

/** Değer QR'a sığmazsa null. */
export function qrShape(value: string): QrShape | null {
  try {
    const qr = qrcode(0, 'M')
    qr.addData(value)
    qr.make()
    const n = qr.getModuleCount()
    let d = ''
    for (let r = 0; r < n; r += 1) {
      for (let c = 0; c < n; c += 1) {
        if (qr.isDark(r, c)) d += `M${String(c + QUIET_ZONE)} ${String(r + QUIET_ZONE)}h1v1h-1z`
      }
    }
    return { size: n + QUIET_ZONE * 2, d }
  } catch {
    return null
  }
}
