import { useSyncExternalStore, type JSX } from 'react'
import { Navigate, useParams } from 'react-router'

import { getSession, subscribeSession } from '@/api/session'
import { CardsScreen } from '@/features/cards/CardsScreen'
import { useScreenChrome } from '@/hooks/useScreenChrome'

/** Rota: /host/:competitionId/cards — host oturumu yoksa PIN ekranına yönlendirir. */
export default function CardsPage(): JSX.Element {
  // Kartlar kâğıda basılır: açık tema (QR kontrastı).
  useScreenChrome('host', 'paper')
  const { competitionId = '' } = useParams()
  const signedIn = useSyncExternalStore(
    (onChange) => subscribeSession(onChange),
    () => {
      const s = getSession('host')
      return s !== null && s.competitionId === competitionId
    },
  )
  if (!signedIn) return <Navigate to={`/host/${encodeURIComponent(competitionId)}`} replace />
  return <CardsScreen key={competitionId} competitionId={competitionId} />
}
