import { useCallback, useRef, useState, type ComponentType, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { loadNamespaces } from '@/i18n'

import type { FeedbackPopupProps } from './FeedbackPopup'

type Opened = Omit<FeedbackPopupProps, 'onClose'> & { Popup: ComponentType<FeedbackPopupProps> }

/**
 * Geri bildirim penceresi (S75): kod ve metinler ilk açılışta yüklenir. `popup` ekranın köküne konur; pencere kipli
 * değildir, arkadaki ekran kullanılmaya devam eder. Yalnız yol okunur: `#` ve sorgu bilet ya da PIN taşıyabilir.
 */
export function useFeedback(auth: FeedbackPopupProps['auth'], opts: { error?: string; raised?: boolean } = {}): { openFeedback: () => void; popup: JSX.Element | null } {
  const { t, i18n } = useTranslation('common')
  const [opened, setOpened] = useState<Opened | null>(null)
  const [failed, setFailed] = useState(false)
  const loading = useRef(false)
  const { error = '', raised = false } = opts

  const openFeedback = useCallback(() => {
    // Açıkken yeniden basılırsa yazılan kaybolmaz, odak pencereye döner.
    const open = document.querySelector<HTMLElement>('[data-feedback] textarea, [data-feedback] [data-autofocus]')
    if (open !== null) {
      open.focus()
      return
    }
    if (loading.current) return
    loading.current = true
    setFailed(false)
    const page = window.location.pathname
    Promise.all([import('./FeedbackPopup'), loadNamespaces(['feedback'], i18n)])
      .then(([mod]) => {
        setOpened({ Popup: mod.FeedbackPopup, auth, page, error, raised })
      })
      .catch(() => {
        setFailed(true)
      })
      .finally(() => {
        loading.current = false
      })
  }, [auth, error, raised, i18n])

  let popup: JSX.Element | null = null
  if (opened !== null) {
    const { Popup, ...props } = opened
    popup = (
      <Popup
        {...props}
        onClose={() => {
          setOpened(null)
        }}
      />
    )
  } else if (failed) {
    popup = (
      <p role="alert" className="fixed right-4 bottom-4 z-(--z-toast) max-w-sm rounded-2 border-(length:--bw-2) border-bad bg-paper p-4 text-sm font-semibold text-bad">
        {t('feedback.load_failed')}
      </p>
    )
  }
  return { openFeedback, popup }
}
