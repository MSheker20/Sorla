import { createContext, useContext } from 'react'

/** Bildirimdeki tek düğme ("Geri al"); bildirim o zaman 10 sn kalır. */
export interface ToastAction {
  label: string
  run: () => void
}

export type Notify = (message: string, action?: ToastAction) => void

// Sağlayıcı yoksa (yalıtılmış bileşen testi) bildirim sessizce düşer.
export const ToastContext = createContext<Notify>(() => undefined)

/** Başarı bildirimi verir: `const notify = useToast(); notify(t('...'))`. */
export function useToast(): Notify {
  return useContext(ToastContext)
}
