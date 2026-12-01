import qrcode from 'qrcode-generator'
import { useMemo, type JSX } from 'react'

interface QrCodeProps {
  value: string
  /** Erişilebilir ad; QR'ın kendisi okunamaz içeriktir. */
  label: string
  className?: string
}

const QUIET_ZONE = 4

/** Değeri tek `<path>` olarak çizen QR (sıfır bağımlılıklı üreteç; HTML enjekte edilmez). */
export function QrCode({ value, label, className }: QrCodeProps): JSX.Element | null {
  const built = useMemo(() => {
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
      return { n, d }
    } catch {
      return null
    }
  }, [value])
  if (built === null) return null
  const size = built.n + QUIET_ZONE * 2
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={size} height={size} className="fill-paper" />
      <path d={built.d} className="fill-ink" />
    </svg>
  )
}
