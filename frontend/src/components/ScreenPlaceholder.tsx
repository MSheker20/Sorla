import type { JSX } from 'react'

/** Henüz yazılmamış ekranlar için yalnız başlık gösteren yer tutucu. */
export function ScreenPlaceholder({ title }: { title: string }): JSX.Element {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-paper p-5 text-ink">
      <h1 className="text-2xl font-extrabold">{title}</h1>
    </main>
  )
}
