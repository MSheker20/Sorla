import { useState, type JSX } from 'react'

import { isApiError } from '@/api/client'
import { useDisplayState } from '@/hooks/useLiveState'
import { useWakeLock } from '@/hooks/useWakeLock'

import { useAudioStarted } from './audioEngine'
import { DisplayView } from './DisplayView'
import { DisplayLoading, ServerProblem, SessionLost } from './Notices'
import { StartOverlay } from './StartOverlay'

/** Canlı durumu (SSE + sorgu) bağlayıp görünüme verir. Yalnız oturum hazırken çizilir. */
export function DisplayLive(): JSX.Element {
  const live = useDisplayState()
  const started = useAudioStarted()
  useWakeLock(live.data !== undefined && !live.revoked)
  // Ses aygıtı yoksa motor hiç başlamaz; katman yine de tıklamayla kapanmalı.
  const [dismissed, setDismissed] = useState(false)

  if (live.revoked) return <SessionLost />
  if (live.data === undefined) {
    if (live.error !== null && !(isApiError(live.error) && live.error.status === 401)) return <ServerProblem />
    return <DisplayLoading />
  }
  return (
    <>
      <DisplayView state={live.data} connected={live.connected} receivedAt={live.receivedAt} />
      {!started && !dismissed && (
        <StartOverlay
          onStart={() => {
            setDismissed(true)
          }}
        />
      )}
    </>
  )
}
