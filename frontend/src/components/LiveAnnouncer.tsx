import type { JSX, ReactNode } from 'react'

interface LiveAnnouncerProps {
  /** Metin ya da parça parça düğüm: içerik başka dildeyse o parça `lang`'lı bir öğeyle sarılır. */
  message: ReactNode
  nonce?: number
  /** Mesajın tamamının dili (arayüz dilinden farklıysa); yoksa belge dili geçerlidir. */
  lang?: string
}

/**
 * Görünmeyen, nazik (polite) canlı bölge. `message` değişince okunur; boş mesaj bir şey söylemez.
 * Aynı metin art arda gelirse okunsun diye `nonce` değiştirilir (iç düğüm yeniden oluşur).
 * Bölge DOM'da kalıcıdır: ekran okuyucular sonradan eklenen bölgeleri güvenilir duyurmaz.
 */
export function LiveAnnouncer({ message, nonce = 0, lang }: LiveAnnouncerProps): JSX.Element {
  return (
    <div role="status" aria-live="polite" aria-atomic="true" lang={lang} className="sr-only">
      <span key={nonce}>{message}</span>
    </div>
  )
}
