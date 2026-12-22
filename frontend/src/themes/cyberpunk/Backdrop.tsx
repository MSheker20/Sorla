import type { JSX } from 'react'

/** Tarama çizgileri ve iki köşede neon ışığı; hep durağandır. */
export default function CyberpunkBackdrop(): JSX.Element {
  return (
    <div
      className="absolute inset-0"
      style={{
        background: [
          'repeating-linear-gradient(0deg, color-mix(in oklab, var(--c-ink) 5%, transparent) 0 0.125rem, transparent 0.125rem 0.5rem)',
          'radial-gradient(60% 70% at 0% 100%, color-mix(in oklab, var(--c-accent-2) 22%, transparent), transparent)',
          'radial-gradient(60% 70% at 100% 0%, color-mix(in oklab, var(--c-accent) 18%, transparent), transparent)',
        ].join(','),
      }}
    />
  )
}
