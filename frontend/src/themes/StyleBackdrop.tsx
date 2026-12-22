import { Suspense, type JSX } from 'react'

import { useReducedMotion } from '@/hooks/useReducedMotion'

import { BACKDROPS, type ThemeStyle } from '.'

/** Stilin display arka planı: içeriğin arkasında, dekoratif. */
export function StyleBackdrop({ style, still = false }: { style: ThemeStyle; still?: boolean }): JSX.Element | null {
  const reduced = useReducedMotion()
  const Backdrop = BACKDROPS[style]
  if (Backdrop === undefined) return null
  return (
    <div aria-hidden="true" data-testid="style-backdrop" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <Suspense fallback={null}>
        <Backdrop still={still || reduced || document.documentElement.dataset.motion === 'lite'} />
      </Suspense>
    </div>
  )
}
