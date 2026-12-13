import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { Dialog } from '@/components/Dialog'
import { CURRENT, LAST_SEEN_KEY, releaseName, shouldShowWhatsNew } from '@/lib/changelog'

import { btnPrimary } from './ui'

/** Güncelleme sonrası bir kez açılan "Neler yeni" penceresi; kapatınca sürüm görüldü sayılır. */
export function WhatsNew(): JSX.Element | null {
  const { t, i18n } = useTranslation()
  // Otomasyon tarayıcısında (Playwright) açılmaz; e2e akışlarını kapatmasın.
  const [open, setOpen] = useState(() => !navigator.webdriver && shouldShowWhatsNew(localStorage.getItem(LAST_SEEN_KEY)))
  if (!open) return null
  const lang = i18n.resolvedLanguage === 'tr' ? 'tr' : 'en'
  const close = (): void => {
    localStorage.setItem(LAST_SEEN_KEY, CURRENT.version)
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
        <Link to="/changelog" onClick={close} className="font-bold underline underline-offset-2">
          {t('release.see_all')}
        </Link>
        <button type="button" className={btnPrimary} onClick={close}>
          {t('release.close')}
        </button>
      </div>
    </Dialog>
  )
}
