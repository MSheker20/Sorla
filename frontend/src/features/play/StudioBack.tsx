import type { JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { getToken } from '@/api/session'
import { Icon } from '@/components/Icon'
import { isEmbedded } from '@/lib/embedded'

const QUIET = 'inline-flex min-h-11 items-center gap-1.5 px-3 text-sm font-semibold text-ink underline underline-offset-4'

/**
 * Stüdyodan katılan hesap için dönüş; grup oyunda kalır, stüdyodaki "Oyuna katıl" geri getirir.
 * Yönetici oturumu olmayan cihazda (yarışmacı telefonu) çizilmez.
 */
export function StudioBack({ className = '', big = false }: { className?: string; big?: boolean }): JSX.Element | null {
  const { t } = useTranslation('play')
  if (getToken('admin') === null || isEmbedded()) return null
  return (
    <Link
      to="/studio"
      className={`${big ? 'inline-flex min-h-[3.5rem] items-center justify-center rounded-2 border-(length:--bw-2) border-ink bg-paper px-4 text-lg font-bold text-ink' : QUIET} ${className}`}
    >
      {!big && <Icon name="arrow-left" className="size-4.5" />}
      {t('studio_back')}
    </Link>
  )
}
