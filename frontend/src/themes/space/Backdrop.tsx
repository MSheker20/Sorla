import type { JSX } from 'react'

import type { BackdropProps } from '..'
import stars from './stars.svg'

/** Yıldız alanı: tek katman, yalnız transform ile kayar (tuval yok; her karede çizim yapılmaz). Altta gezegen ufku. */
export default function SpaceBackdrop({ still }: BackdropProps): JSX.Element {
  return (
    <>
      <div
        className={`absolute inset-x-0 top-0 h-[calc(100%+60rem)] ${still ? '' : 'space-drift'}`}
        style={{ background: `url("${stars}") 0 0 / 60rem 60rem` }}
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(90% 60% at 80% 133%, color-mix(in oklab, var(--c-accent) 38%, var(--c-paper)) 58%, var(--c-accent) 59.5%, color-mix(in oklab, var(--c-accent) 26%, transparent) 60.5%, transparent 85%)',
        }}
      />
    </>
  )
}
