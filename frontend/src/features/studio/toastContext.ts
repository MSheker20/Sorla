import { createContext, useContext } from 'react'

export type Notify = (message: string) => void

// Sağlayıcı yoksa (yalıtılmış bileşen testi) bildirim sessizce düşer.
export const ToastContext = createContext<Notify>(() => undefined)

/** Başarı bildirimi verir: `const notify = useToast(); notify(t('...'))`. */
export function useToast(): Notify {
  return useContext(ToastContext)
}
