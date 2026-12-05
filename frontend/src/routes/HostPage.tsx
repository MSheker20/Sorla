import { useSyncExternalStore, type JSX } from 'react'
import { useParams } from 'react-router'

import { getSession, subscribeSession } from '@/api/session'
import { HostNoAccess } from '@/features/host/HostNoAccess'
import { HostPanel } from '@/features/host/HostPanel'
import { useScreenChrome } from '@/hooks/useScreenChrome'

/** Rota: /host/:gameId — bu oyun için host oturumu varsa panel, yoksa "yetki yok" ekranı. */
export default function HostPage(): JSX.Element {
  useScreenChrome('host', 'ink')
  const { gameId = '' } = useParams()
  const signedIn = useSyncExternalStore(
    (onChange) => subscribeSession(onChange),
    () => {
      const s = getSession('host')
      return s !== null && s.gameId === gameId
    },
  )
  return signedIn ? <HostPanel key={gameId} gameId={gameId} /> : <HostNoAccess gameId={gameId} />
}
