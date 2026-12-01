import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { displayConnect, isApiError } from '@/api/client'
import { liveKeys } from '@/api/queryKeys'
import { consumeHashParam, getToken } from '@/api/session'

/**
 * - `connecting`: anahtar doğrulanıyor
 * - `ready`: oturum var, canlı durum çekilebilir
 * - `lost`: anahtar yok ya da geçersiz/iptal (401)
 * - `error`: sunucuya ulaşılamadı; periyodik yeniden denenir
 */
export type ConnectionPhase = 'connecting' | 'ready' | 'lost' | 'error'

export const RETRY_MS = 3_000

/**
 * `#k=` anahtarını alır (adres çubuğundan siler) ve doğrular. Anahtar yoksa önceki sekme oturumu
 * (sessionStorage) kullanılır; o da yoksa `lost`. İlk doğrulama yanıtı sorgu önbelleğine yazılır.
 */
export function useDisplayConnection(): ConnectionPhase {
  const queryClient = useQueryClient()
  const [phase, setPhase] = useState<ConnectionPhase>('connecting')
  const alive = useRef(false)
  const started = useRef(false)
  const attempting = useRef(false)
  const keyRef = useRef<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => {
    alive.current = true
    // StrictMode'da efekt iki kez çalışır; anahtar ilkinde adres çubuğundan silinir, bu yüzden saklanır.
    if (!started.current) {
      started.current = true
      keyRef.current = consumeHashParam('k')
    }
    const key = keyRef.current

    const attempt = async (k: string): Promise<void> => {
      try {
        const data = await displayConnect(k)
        queryClient.setQueryData(liveKeys.display(), data)
        if (alive.current) setPhase('ready')
      } catch (err) {
        if (!alive.current) return
        if (isApiError(err) && err.status === 401) {
          setPhase('lost')
          return
        }
        setPhase('error')
        timer.current = setTimeout(() => {
          void attempt(k)
        }, RETRY_MS)
      }
    }

    if (key === null) {
      timer.current = setTimeout(() => {
        setPhase(getToken('display') !== null ? 'ready' : 'lost')
      }, 0)
    } else if (!attempting.current) {
      attempting.current = true
      void attempt(key)
    }
    return () => {
      alive.current = false
      clearTimeout(timer.current)
    }
  }, [queryClient])

  return phase
}
