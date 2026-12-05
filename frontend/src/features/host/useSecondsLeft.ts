import { useEffect, useState } from 'react'

/** Bitiş zamanına kalan saniye (yalnız görsel geri sayım; karar sunucuda: bilet süresi dolunca uç reddeder). */
export function useSecondsLeft(expiresAt: string | null): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (expiresAt === null) return undefined
    const id = setInterval(() => {
      setNow(Date.now())
    }, 1000)
    return () => {
      clearInterval(id)
    }
  }, [expiresAt])
  if (expiresAt === null) return null
  const end = Date.parse(expiresAt)
  return Number.isNaN(end) ? null : Math.max(0, Math.ceil((end - now) / 1000))
}

export function clockText(sec: number): string {
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`
}
