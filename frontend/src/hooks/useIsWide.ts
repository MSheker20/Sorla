import { useSyncExternalStore } from 'react'

/** Host'un bilgisayar düzeni (DESIGN §3.7 --bp-host; Tailwind `lg`). */
const QUERY = '(min-width: 1024px)'

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined
  const mql = window.matchMedia(QUERY)
  mql.addEventListener('change', onChange)
  return () => {
    mql.removeEventListener('change', onChange)
  }
}

function snapshot(): boolean {
  return typeof window.matchMedia !== 'function' || window.matchMedia(QUERY).matches
}

/** Yalnız CSS ile çözülemeyen farklar için (görünen düğme sayısı, metin); yerleşim `lg:` sınıflarındadır. */
export function useIsWide(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => true)
}
