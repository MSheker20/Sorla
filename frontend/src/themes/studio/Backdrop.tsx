import type { JSX } from 'react'

const beam = (from: string, x: string, angle: number): string =>
  `conic-gradient(from ${String(angle)}deg at ${x} -10%, transparent, color-mix(in oklab, ${from} 18%, transparent) 11deg, transparent 22deg)`

/** Üstten inen iki yumuşak spot ve sahne zemini; hep durağandır. */
export default function StudioBackdrop(): JSX.Element {
  return (
    <div
      className="absolute inset-0"
      style={{
        background: [
          beam('var(--c-ink)', '18%', 144),
          beam('var(--c-ink)', '82%', 194),
          'radial-gradient(70% 34% at 50% 104%, color-mix(in oklab, var(--c-accent) 26%, transparent), transparent)',
        ].join(','),
      }}
    />
  )
}
