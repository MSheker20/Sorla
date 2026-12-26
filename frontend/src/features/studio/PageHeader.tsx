import { ViewTransition, type JSX, type ReactNode } from 'react'
import { Link } from 'react-router'

import { Icon } from '@/components/Icon'

import { btnIcon, helpCls } from './ui'

interface Props {
  title: string
  /** Geri okunun adresi ve erişilebilir adı. */
  back: string
  backLabel: string
  /** Başlığın altındaki özet satırı. */
  sub?: ReactNode
  /** Kartla paylaşılan başlık geçişinin adı (`quiz-<id>`). */
  morph?: string
  /** Telefonda düğmeler başlığın altına iner. */
  stacked?: boolean
  /** Sağdaki düğmeler. */
  children?: ReactNode
}

/** Alt sayfaların başlığı: geri oku, başlık, özet satırı ve sağda düğmeler (DESIGN §5.4). */
export function PageHeader({ title, back, backLabel, sub, morph, stacked = false, children }: Props): JSX.Element {
  const heading = (
    <h1 className="truncate text-xl font-extrabold" title={title}>
      {title}
    </h1>
  )
  return (
    <div className="flex flex-wrap items-center gap-3 max-sm:gap-2 print:hidden">
      <Link to={back} className={btnIcon} aria-label={backLabel} title={backLabel}>
        <Icon name="arrow-left" />
      </Link>
      <div className={`min-w-0 flex-1 basis-48 ${stacked ? 'max-sm:basis-3/5' : 'max-sm:basis-28'}`}>
        {morph === undefined ? (
          heading
        ) : (
          <ViewTransition name={morph} share="morph-title" default="none">
            {heading}
          </ViewTransition>
        )}
        {sub !== undefined && <p className={helpCls}>{sub}</p>}
      </div>
      {children}
    </div>
  )
}
