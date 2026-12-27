import { useMemo, type JSX } from 'react'

import { qrShape } from '@/lib/qr'

interface QrCodeProps {
  value: string
  /** Erişilebilir ad; QR'ın kendisi okunamaz içeriktir. */
  label: string
  className?: string
}

/** Değeri tek `<path>` olarak çizen QR (HTML enjekte edilmez). */
export function QrCode({ value, label, className }: QrCodeProps): JSX.Element | null {
  const qr = useMemo(() => qrShape(value), [value])
  if (qr === null) return null
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${String(qr.size)} ${String(qr.size)}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={qr.size} height={qr.size} className="fill-paper" />
      <path d={qr.d} className="fill-ink" />
    </svg>
  )
}
