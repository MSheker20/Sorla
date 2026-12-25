import { useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { Dialog } from '@/components/Dialog'
import { CURRENT, LAST_SEEN_KEY, releaseName, shouldShowWhatsNew } from '@/lib/changelog'

import { btnPrimary } from './ui'

/** Güncelleme sonrası bir kez açılan "Neler yeni" penceresi; kapatınca sürüm görüldü sayılır. `children` (rehber) sırasını bekler. */
export function WhatsNew({ children }: { children: ReactNode }): JSX.Element {
  const { t, i18n } = useTranslation()
  // Otomasyon tarayıcısında (Playwright) açılmaz; e2e akışlarını kapatmasın.
  const [open, setOpen] = useState(() => !navigator.webdriver && shouldShowWhatsNew(localStorage.getItem(LAST_SEEN_KEY)))
  if (!open) return <>{children}</>
  const lang = i18n.resolvedLanguage === 'tr' ? 'tr' : 'en'
  const markSeen = (): void => {
    localStorage.setItem(LAST_SEEN_KEY, CURRENT.version)
  }
  const close = (): void => {
    markSeen()
    setOpen(false)
  }
  return (
    <Dialog title={t('release.dialog_title', { name: releaseName(CURRENT) })} onClose={close}>
      <ul className="list-disc ps-6">
        {CURRENT.items[lang].map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-end gap-4">
        {/* Pencere kapatılmaz: stüdyodan çıkılırken arkadan rehber açılıp kapanmasın. */}
        <Link to="/changelog" onClick={markSeen} className="font-bold underline underline-offset-2">
          {t('release.see_all')}
        </Link>
        <button type="button" className={btnPrimary} onClick={close}>
          {t('release.close')}
        </button>
      </div>
    </Dialog>
  )
}
