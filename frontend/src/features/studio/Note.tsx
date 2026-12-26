import type { JSX, ReactNode } from 'react'

import { Icon, type IconName } from '@/components/Icon'

/** Simgeli açıklama kutusu; `warn` engel ya da eksik içindir. */
export function Note({ icon, warn = false, children }: { icon: IconName; warn?: boolean; children: ReactNode }): JSX.Element {
  return (
    <div className={`flex gap-3 rounded-1 border-(length:--bw-1) bg-paper-2 p-3.5 text-sm ${warn ? 'border-warn' : 'border-line'}`}>
      <Icon name={icon} className={`size-5 shrink-0 ${warn ? 'text-warn' : 'text-ink-muted'}`} />
      <div className="flex min-w-0 flex-col gap-1 wrap-anywhere">{children}</div>
    </div>
  )
}
