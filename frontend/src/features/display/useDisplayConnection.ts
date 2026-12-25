import { useEffect, useRef, useState } from 'react'

import { displayClaim, isApiError } from '@/api/client'
import { clearSession, consumeHashParam, getToken } from '@/api/session'
import { isEmbedded } from '@/lib/embedded'

/**
 * - `connecting`: bilet token'a çevriliyor
 * - `ready`: oturum var, canlı durum çekilebilir
 * - `lost`: bilet/oturum yok ya da geçersiz (`invalid_ticket`, 401)
 * - `error`: sunucuya ulaşılamadı; periyodik yeniden denenir
 */
export type ConnectionPhase = 'connecting' | 'ready' | 'lost' | 'error'

export const RETRY_MS = 3_000

/**
 * `#t=` biletini alır (istekten önce adres çubuğundan siler) ve `POST /display/claim` ile token'a çevirir.
 * Bilet yoksa önceki sekme oturumu (sessionStorage) kullanılır; o da yoksa `lost`. Display salt okunurdur:
 * `window.open` ile devralınmış olabilecek host/admin kayıtları ilk iş silinir (PC §9.3, derinlemesine savunma).
 */
export function useDisplayConnection(): ConnectionPhase {
  const [phase, setPhase] = useState<ConnectionPhase>('connecting')
  const alive = useRef(false)
  const started = useRef(false)
  const attempting = useRef(false)
  const ticketRef = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    alive.current = true
    // StrictMode'da efekt iki kez çalışır; bilet ilkinde adres çubuğundan silinir, bu yüzden saklanır.
    if (!started.current) {
      started.current = true
      // Demoda çerçeveler sekmenin oturum deposunu paylaşır: silmek kullanıcıyı stüdyodan ve kumandadan atardı.
      if (!isEmbedded()) {
        clearSession('host')
        clearSession('admin')
      }
      ticketRef.current = consumeHashParam('t')
    }
    const ticket = ticketRef.current

    const attempt = async (tk: string): Promise<void> => {
      try {
        await displayClaim(tk)
        if (alive.current) setPhase('ready')
      } catch (err) {
        if (!alive.current) return
        // 4xx: bilet tek kullanımlık ve tüketilmiş/geçersiz; yeniden denemek anlamsız.
        if (isApiError(err) && err.status >= 400 && err.status < 500 && err.status !== 429) {
          setPhase('lost')
          return
        }
        setPhase('error')
        timer.current = setTimeout(() => {
          void attempt(tk)
        }, RETRY_MS)
      }
    }

    if (ticket === null) {
      timer.current = setTimeout(() => {
        setPhase(getToken('display') !== null ? 'ready' : 'lost')
      }, 0)
    } else if (!attempting.current) {
      attempting.current = true
      void attempt(ticket)
    }
    // Aynı sekmeye yeni `#t=` yapıştırılınca sayfa yüklenmez; temiz başlangıç için yenilenir (eski sorgu/SSE kalmasın).
    const onHash = (): void => {
      if (new URLSearchParams(window.location.hash.replace(/^#/, '')).get('t')) window.location.reload()
    }
    window.addEventListener('hashchange', onHash)
    return () => {
      alive.current = false
      clearTimeout(timer.current)
      window.removeEventListener('hashchange', onHash)
    }
  }, [])

  return phase
}
