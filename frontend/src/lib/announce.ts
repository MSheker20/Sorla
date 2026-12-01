/**
 * Ekran okuyucu duyuru mantığı (WCAG 4.1.3). Geri sayım her saniye okunmaz (aşırı konuşma):
 * yalnız "kalan süre" eşiklerinde ve süre bittiğinde bir duyuru çıkar.
 */
export const TIMER_ANNOUNCE_AT = [10, 5] as const

export type TimerAnnouncement = { kind: 'remaining'; seconds: number } | { kind: 'time_up' }

/** Eşik adayları, öncelik sırasıyla: önce süre bitişi, sonra büyükten küçüğe kalan süre eşikleri. */
function crossed(prev: number, now: number): TimerAnnouncement[] {
  const out: TimerAnnouncement[] = []
  if (now <= 0 && prev > 0) out.push({ kind: 'time_up' })
  for (const at of TIMER_ANNOUNCE_AT) {
    if (prev > at && now <= at) out.push({ kind: 'remaining', seconds: at })
  }
  return out
}

/**
 * Önceki ve şimdiki tam kalan saniyeye bakarak duyurulacak olayı döner (yoksa null). Durumsuzdur:
 * aynı eşiğin tekrarını önlemek için `trackTimerAnnouncement` kullanılır.
 * Eşik, önceki değerden büyük ve şimdikinden küçük/eşit olduğunda tetiklenir;
 * sayaç atlasa bile (sekme arka planda) en yüksek geçilen eşik söylenir.
 */
export function timerAnnouncement(prev: number | null, now: number | null): TimerAnnouncement | null {
  if (prev === null || now === null || now >= prev) return null
  return crossed(prev, now)[0] ?? null
}

/** Süre eşiği 0 = "süre doldu"; diğerleri `TIMER_ANNOUNCE_AT` değerleri. */
const TIME_UP_MARK = 0

/**
 * Sayaç artınca eşiğin yeniden açılması için gereken en küçük pay (sn). Yeniden çekimde saniye
 * 11→10→11→10 gibi 1 sn zıplar (tam saniyeye yukarı yuvarlama); bu zıplama uzatma sayılmaz.
 */
const REARM_MARGIN = 1

export interface TrackedTimer {
  announcement: TimerAnnouncement | null
  /** Bu soru/tur için söylenmiş eşikler (0 = süre doldu). Çağıran saklar; soru/tur değişince `[]`'a sıfırlar. */
  spoken: readonly number[]
}

/**
 * `timerAnnouncement` + söylenmiş eşik kümesi: aynı eşik soru başına bir kez konuşulur.
 * - Sayaç azalırken geçilen tüm eşikler söylenmiş sayılır (atlanan 5 sn sonradan geri konuşulmaz).
 * - Sayaç, bir eşiğin `REARM_MARGIN`'den fazla üstüne çıkarsa (süre uzatma) o eşik kümeden çıkar ve
 *   yeniden duyurulabilir; 1 sn'lik yeniden çekim zıplaması eşiği açmaz.
 */
export function trackTimerAnnouncement(spoken: readonly number[], prev: number | null, now: number | null): TrackedTimer {
  if (prev === null || now === null || now === prev) return { announcement: null, spoken }
  if (now > prev) {
    const kept = spoken.filter((mark) => now <= mark + REARM_MARGIN)
    return { announcement: null, spoken: kept.length === spoken.length ? spoken : kept }
  }
  const markOf = (a: TimerAnnouncement): number => (a.kind === 'time_up' ? TIME_UP_MARK : a.seconds)
  const announcement = crossed(prev, now).find((a) => !spoken.includes(markOf(a))) ?? null
  const passed = [...TIMER_ANNOUNCE_AT, TIME_UP_MARK].filter((mark) => now <= mark && prev > mark)
  const added = passed.filter((mark) => !spoken.includes(mark))
  return { announcement, spoken: added.length === 0 ? spoken : [...spoken, ...added] }
}
