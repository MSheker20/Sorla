import type { JSX } from 'react'

import { HostPair } from '@/features/host/HostPair'
import { useScreenChrome } from '@/hooks/useScreenChrome'

/** Rota: /host/pair#t=<bilet> — telefon eşleştirme. */
export default function HostPairPage(): JSX.Element {
  useScreenChrome('host', 'ink')
  return <HostPair />
}
