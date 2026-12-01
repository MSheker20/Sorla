import type { JSX } from 'react'

/**
 * Görünmeyen, nazik (polite) canlı bölge. `message` değişince okunur; boş mesaj bir şey söylemez.
 * Aynı metin art arda gelirse okunsun diye `nonce` değiştirilir (iç düğüm yeniden oluşur).
 * Bölge DOM'da kalıcıdır: ekran okuyucular sonradan eklenen bölgeleri güvenilir duyurmaz.
 */
export function LiveAnnouncer({ message, nonce = 0 }: { message: string; nonce?: number }): JSX.Element {
  return (
    <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
      <span key={nonce}>{message}</span>
    </div>
  )
}
