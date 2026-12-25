import type { MediaKind } from '@/api/types'

/** Sunucu sınırlarının istemci aynası (PC §8.6, `mediaproc`). Karar sunucuda; bu yalnız hızlı ön kontroldür. */
export const MAX_BYTES: Record<MediaKind, number> = {
  image: 5 * 1024 * 1024,
  audio: 10 * 1024 * 1024,
  font: 2 * 1024 * 1024,
}
export const MEDIA_KINDS: readonly MediaKind[] = ['image', 'audio', 'font']
export const MAX_LABEL = 80

const EXT_KIND: Record<string, MediaKind> = {
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  webp: 'image',
  mp3: 'audio',
  ogg: 'audio',
  wav: 'audio',
  m4a: 'audio',
  woff2: 'font',
}
const MIME_KIND: Record<string, MediaKind> = {
  'image/png': 'image',
  'image/jpeg': 'image',
  'image/webp': 'image',
  'audio/mpeg': 'audio',
  'audio/ogg': 'audio',
  'audio/wav': 'audio',
  'audio/x-wav': 'audio',
  'audio/wave': 'audio',
  'audio/mp4': 'audio',
  'audio/x-m4a': 'audio',
  'font/woff2': 'font',
}

/** `accept` ipucu (filtre yalnız kolaylıktır; asıl doğrulama `checkUpload` ve sunucudadır). */
export const ACCEPT: Record<MediaKind | '', string> = {
  image: '.png,.jpg,.jpeg,.webp',
  audio: '.mp3,.ogg,.wav,.m4a',
  font: '.woff2',
  '': '.png,.jpg,.jpeg,.webp,.mp3,.ogg,.wav,.m4a,.woff2',
}

/** Dosya adı uzantısından ve (varsa) MIME türünden medya türü; SVG ve bilinmeyen tür null. */
export function detectKind(file: { name: string; type: string }): MediaKind | null {
  const ext = file.name.includes('.') ? (file.name.split('.').pop() ?? '').toLowerCase() : ''
  const byExt = EXT_KIND[ext]
  if (byExt === undefined) return null
  // MIME doluysa uzantıyla çelişemez (ör. `.png` adlı `image/svg+xml`).
  if (file.type !== '') {
    const byMime = MIME_KIND[file.type.toLowerCase()]
    if (byMime !== byExt) return null
  }
  return byExt
}

export type UploadCheck = { ok: true; kind: MediaKind } | { ok: false; code: 'unsupported_media_type' | 'file_too_large' | 'file_missing' }

/** Yükleme öncesi tür ve boyut kontrolü. `only` verilirse (seçici) yalnız o tür kabul edilir. */
export function checkUpload(file: { name: string; type: string; size: number }, only?: MediaKind): UploadCheck {
  if (file.size === 0) return { ok: false, code: 'file_missing' }
  const kind = detectKind(file)
  if (kind === null || (only !== undefined && kind !== only)) return { ok: false, code: 'unsupported_media_type' }
  if (file.size > MAX_BYTES[kind]) return { ok: false, code: 'file_too_large' }
  return { ok: true, kind }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${String(n)} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KiB`
  if (n < 1024 ** 3) return `${(n / (1024 * 1024)).toFixed(1)} MiB`
  return `${(n / 1024 ** 3).toFixed(1)} GiB`
}
