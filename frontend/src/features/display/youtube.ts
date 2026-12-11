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
