import { purgeSessions } from '@/api/session'
import type { DisplayTicket } from '@/api/types'

import { createDisplayTicket } from './hostApi'

/**
 * "Bu bilgisayarda aç" (PC §9.3): `window.open` tıklama olayında eşzamanlı çağrılır (açılır pencere
 * engelleyici kullanıcı etkinliğini ister), bilet sonra alınır ve pencere display adresine yönlenir.
 * Pencere oturum deposunun kopyasını devralır; host token'ı display'e sızmasın diye hemen silinir.
 * Pencere engellendiyse bileti döner (bağlantı olarak gösterilir); açıldıysa null.
 */
export async function openDisplayHere(label: string): Promise<DisplayTicket | null> {
  const win = window.open('about:blank', 'sorla-display')
  if (win !== null) {
    try {
      purgeSessions(win.sessionStorage)
      win.opener = null
    } catch {
      // Depo okunamadı: pencere yine de yalnız display bileti ile açılır; display kendi tarafında da host kaydını yok sayar.
    }
  }
  try {
    const ticket = await createDisplayTicket(label)
    if (win === null || win.closed) return ticket
    win.location.replace(ticket.display_url)
    return null
  } catch (err) {
    win?.close()
    throw err
  }
}
