import type { JSX, ReactNode } from 'react'

import { LogoMark } from '@/components/Wordmark'

/** Menü sayfalarının başlığı; telefonda yan menü olmadığından marka işareti burada durur. */
export function PageTitle({ children }: { children: ReactNode }): JSX.Element {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark className="h-11 w-12 md:hidden" />
      <h1 className="text-2xl font-extrabold max-sm:text-xl">{children}</h1>
    </div>
  )
}
