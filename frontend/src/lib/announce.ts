/**
 * Ekran okuyucu duyuru mantığı (WCAG 4.1.3). Geri sayım her saniye okunmaz (aşırı konuşma):
 * yalnız "kalan süre" eşiklerinde ve süre bittiğinde bir duyuru çıkar.
 */
export const TIMER_ANNOUNCE_AT = [10, 5] as const

export type TimerAnnouncement = { kind: 'remaining'; seconds: number } | { kind: 'time_up' }

/**
 * Önceki ve şimdiki tam kalan saniyeye bakarak duyurulacak olayı döner (yoksa null).
 * Eşik, önceki değerden büyük/eşit ve şimdikinden küçük/eşit olduğunda bir kez tetiklenir;
 * sayaç atlasa bile (sekme arka planda) en yüksek geçilen eşik söylenir.
 */
export function timerAnnouncement(prev: number | null, now: number | null): TimerAnnouncement | null {
  if (prev === null || now === null || now >= prev) return null
  if (now <= 0 && prev > 0) return { kind: 'time_up' }
  for (const at of TIMER_ANNOUNCE_AT) {
    if (prev > at && now <= at) return { kind: 'remaining', seconds: at }
  }
  return null
}
