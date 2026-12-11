import type { DisplayVideo } from '@/api/types'

/** Gizlilik kipli YouTube kökü; CSP'de yalnız bu kök `frame-src` olarak izinlidir (PC §9.8). */
export const YOUTUBE_ORIGIN = 'https://www.youtube-nocookie.com'

/** Oynatıcı adresi: denetimsiz, ilgili video önerisiz; oynatma host'un `playing` durumuyla postMessage üzerinden yönetilir. */
export function embedUrl(video: Pick<DisplayVideo, 'id' | 'start_sec' | 'end_sec'>, origin: string): string {
  const p = new URLSearchParams({
    enablejsapi: '1',
    controls: '0',
    rel: '0',
    playsinline: '1',
    disablekb: '1',
    fs: '0',
    iv_load_policy: '3',
    origin,
  })
  if (video.start_sec !== undefined) p.set('start', String(video.start_sec))
  if (video.end_sec !== undefined) p.set('end', String(video.end_sec))
  return `${YOUTUBE_ORIGIN}/embed/${encodeURIComponent(video.id)}?${p.toString()}`
}

/** YouTube oynatıcı mesajından olay adı ve (varsa) oynatıcı durumu; çözülemezse null. */
export function parsePlayerMessage(data: unknown): { event: string; state?: number } | null {
  if (typeof data !== 'string') return null
  try {
    const parsed: unknown = JSON.parse(data)
    if (typeof parsed !== 'object' || parsed === null) return null
    const { event, info } = parsed as { event?: unknown; info?: unknown }
    if (typeof event !== 'string') return null
    const state = typeof info === 'object' && info !== null ? (info as { playerState?: unknown }).playerState : undefined
    return typeof state === 'number' ? { event, state } : { event }
  } catch {
    return null
  }
}
