import { useEffect } from 'react'

/**
 * `active` sürdükçe ekranın kararmasını engeller. Tarayıcı kilidi sayfa gizlenince kendisi bırakır; geri dönünce
 * yeniden istenir. İstek reddedilebilir (pil tasarrufu, henüz dokunulmamış sayfa): sonraki dokunuşta yine denenir.
 * Desteklemeyen tarayıcıda hiçbir şey yapmaz.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return undefined
    let lock: WakeLockSentinel | null = null
    let pending = false
    let stopped = false

    const acquire = async (): Promise<void> => {
      if (pending || document.visibilityState !== 'visible' || (lock !== null && !lock.released)) return
      pending = true
      try {
        const next = await navigator.wakeLock.request('screen')
        // `stopped` beklerken değişmiş olabilir: ekran kapandıysa kilit hemen bırakılır.
        if (stopped) await next.release()
        else lock = next
      } catch {
        // Reddedildi: sonraki dokunuş ya da sayfaya dönüş yeniden dener.
      } finally {
        pending = false
      }
    }
    const onEvent = (): void => {
      void acquire()
    }

    onEvent()
    document.addEventListener('visibilitychange', onEvent)
    document.addEventListener('click', onEvent)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', onEvent)
      document.removeEventListener('click', onEvent)
      lock?.release().catch(() => undefined)
    }
  }, [active])
}
