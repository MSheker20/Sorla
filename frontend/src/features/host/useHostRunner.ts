import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef, useState } from 'react'

import { hostAction, isApiError, newRequestId } from '@/api/client'
import { liveKeys } from '@/api/queryKeys'

export type HostNotice = { kind: 'error'; code: string } | { kind: 'conflict' }

export interface HostRunner {
  /** Uçuştaki işin anahtarı; null = boşta. Boşta değilken tüm düğmeler devre dışıdır. */
  pending: string | null
  notice: HostNotice | null
  dismiss: () => void
  /** Tek uçuş kilidiyle iş çalıştırır; kilit doluysa istek atılmaz. */
  run: (key: string, fn: (requestId: string) => Promise<void>) => Promise<boolean>
  runAction: (
    sessionId: string,
    action: string,
    fromVersion: number,
    params?: Record<string, unknown>,
  ) => Promise<boolean>
}

const REFETCH_CODES = new Set(['version_conflict', 'invalid_transition', 'already_answered', 'question_not_current', 'not_allowed_during_answering'])

/**
 * Host yazma işlerinin çift gönderimi engelleyen çalıştırıcısı (PC §4.4).
 * - Aynı anda tek istek (senkron kilit; durum güncellemesini beklemez).
 * - Ağ hatasında aynı anahtar için yeniden denemede AYNI `request_id` kullanılır (idempotent).
 * - version_conflict/invalid_transition: durum yeniden çekilir, eylem otomatik tekrarlanmaz.
 */
export function useHostRunner(): HostRunner {
  const queryClient = useQueryClient()
  const lock = useRef(false)
  const retryIds = useRef(new Map<string, string>())
  const [pending, setPending] = useState<string | null>(null)
  const [notice, setNotice] = useState<HostNotice | null>(null)

  const run = useCallback(
    async (key: string, fn: (requestId: string) => Promise<void>): Promise<boolean> => {
      if (lock.current) return false
      lock.current = true
      setPending(key)
      setNotice(null)
      const requestId = retryIds.current.get(key) ?? newRequestId()
      try {
        await fn(requestId)
        retryIds.current.delete(key)
        return true
      } catch (err) {
        const code = isApiError(err) ? err.code : 'unknown'
        if (code === 'network_error') retryIds.current.set(key, requestId)
        else retryIds.current.delete(key)
        if (REFETCH_CODES.has(code)) await queryClient.invalidateQueries({ queryKey: liveKeys.host() })
        setNotice(code === 'version_conflict' ? { kind: 'conflict' } : { kind: 'error', code })
        return false
      } finally {
        lock.current = false
        setPending(null)
      }
    },
    [queryClient],
  )

  const runAction = useCallback(
    (sessionId: string, action: string, fromVersion: number, params: Record<string, unknown> = {}) =>
      run(`${action}@${String(fromVersion)}:${JSON.stringify(params)}`, async (requestId) => {
        const res = await hostAction(sessionId, action, fromVersion, params, requestId)
        // applied=false (başka cihaz aynı geçişi yapmış) sessizce güncel durumu gösterir.
        queryClient.setQueryData(liveKeys.host(), res.state)
      }),
    [run, queryClient],
  )

  const dismiss = useCallback(() => {
    setNotice(null)
  }, [])

  return { pending, notice, dismiss, run, runAction }
}
