import { useCallback, useRef, useState } from 'react'

import { isApiError } from '@/api/client'
import { purgeSessions } from '@/api/session'

import { createDisplayTicket } from './hostApi'

export interface Blocked {
  url: string
  expiresAt: string
}

/**
 * "Ekranı aç" (PC §9.3): `window.open` tıklama olayında eşzamanlı çağrılır (açılır pencere engelleyici
 * kullanıcı etkinliğini ister), bilet sonra alınır ve pencere display adresine yönlenir. Pencere
 * oturum deposunun kopyasını devralır; host token'ı display'e sızmasın diye hemen silinir.
 */
export function useOpenDisplay(): { open: () => void; pending: boolean; blocked: Blocked | null; error: string | null; dismiss: () => void } {
  const [pending, setPending] = useState(false)
  const [blocked, setBlocked] = useState<Blocked | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)

  const open = useCallback(() => {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError(null)
    setBlocked(null)
    const win = window.open('about:blank', 'sorla-display')
    if (win !== null) {
      try {
        purgeSessions(win.sessionStorage)
        win.opener = null
      } catch {
        // Depo okunamadı: pencere yine de yalnız display bileti ile açılır; display kendi tarafında da host kaydını yok sayar.
      }
    }
    createDisplayTicket()
      .then((res) => {
        if (win !== null && !win.closed) win.location.replace(res.display_url)
        else setBlocked({ url: res.display_url, expiresAt: res.expires_at })
      })
      .catch((err: unknown) => {
        win?.close()
        setError(isApiError(err) ? err.code : 'unknown')
      })
      .finally(() => {
        busy.current = false
        setPending(false)
      })
  }, [])

  const dismiss = useCallback(() => {
    setBlocked(null)
    setError(null)
  }, [])
  return { open, pending, blocked, error, dismiss }
}
