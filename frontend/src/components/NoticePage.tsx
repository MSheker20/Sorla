import type { JSX, ReactNode } from 'react'
import { Link } from 'react-router'

import { Wordmark } from '@/components/Wordmark'

interface Props {
  title: string
  /** `alert`: ekran okuyucu başlığı hemen okur (sayfa açıldıktan sonra çıkan hata). */
  alert?: boolean
  /** Ne yapılacağı ve düğmeler. */
  children?: ReactNode
}

/** Tam ekran hata ve uyarı sayfalarının ortak düzeni: logo, ne oldu, ne yapılacak (DESIGN §5.0). Yazı projeksiyonda da okunacak kadar büyür. */
export function NoticePage({ title, alert = false, children }: Props): JSX.Element {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-paper p-5 text-ink">
      <div className="flex w-full max-w-[max(28rem,50vw)] flex-col items-start gap-5 text-[clamp(1rem,1.7vw,2.5rem)]">
        <Wordmark className="text-[clamp(1.875rem,3vw,4rem)]" />
        <h1 role={alert ? 'alert' : undefined} className="text-[clamp(1.5rem,3vw,4rem)] leading-tight font-extrabold text-balance">
          {title}
        </h1>
        {children}
      </div>
    </main>
  )
}

export function NoticeLink({ to, children }: { to: string; children: ReactNode }): JSX.Element {
  return (
    <Link to={to} className="inline-flex min-h-11 items-center justify-center rounded-pill border-(length:--bw-2) border-edge px-4 text-sm font-bold text-ink hover:bg-hover">
      {children}
    </Link>
  )
}
