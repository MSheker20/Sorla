import { useSyncExternalStore, type JSX } from 'react'
import { useParams } from 'react-router'

import { getSession, subscribeSession } from '@/api/session'
import { HostLogin } from '@/features/host/HostLogin'
import { HostPanel } from '@/features/host/HostPanel'
import { useScreenChrome } from '@/hooks/useScreenChrome'

/** Rota: /host/:competitionId — oturum yoksa PIN formu, varsa host paneli. */
export default function HostPage(): JSX.Element {
  useScreenChrome('host', 'ink')
  const { competitionId = '' } = useParams()
  const signedIn = useSyncExternalStore(
    (onChange) => subscribeSession(onChange),
    () => {
      const s = getSession('host')
      return s !== null && s.competitionId === competitionId
    },
  )
  return signedIn ? <HostPanel key={competitionId} competitionId={competitionId} /> : <HostLogin competitionId={competitionId} />
}
