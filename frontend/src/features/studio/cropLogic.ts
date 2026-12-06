/**
 * Görsel kırpma (PC §3.10, S41): kırpma ve şekil istemcide canvas ile görsele işlenir, sonuç yeni bir
 * medya varlığı olarak yüklenir; orijinal kütüphanede kalır. Şekil saydam köşelerle (alfa) taşınır,
 * bu yüzden gösterim yerleri ve sunucu değişmez.
 */
export type CropShape = 'circle' | 'rounded' | 'square'
export type CropAspect = '1:1' | '4:3' | '16:9'

export const CROP_SHAPES: readonly CropShape[] = ['circle', 'rounded', 'square']
export const CROP_ASPECTS: readonly CropAspect[] = ['1:1', '4:3', '16:9']
export const MAX_ZOOM = 4
/** Çıktının uzun kenarı (sunucu sınırı 4096; ekranlar için yeterli ve 5 MiB altında kalır). */
export const MAX_OUT_EDGE = 1600
/** Yumuşak köşe yarıçapı, kısa kenarın oranı olarak. */
const ROUNDED_RATIO = 0.18

export interface CropState {
  zoom: number
  /** Kırpma merkezi, görsel boyutuna göre 0–1. */
  cx: number
  cy: number
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export function aspectRatio(shape: CropShape, aspect: CropAspect): number {
  if (shape === 'circle') return 1
  const [w, h] = aspect.split(':').map(Number)
  return (w ?? 1) / (h ?? 1)
}

/** Görselden alınacak kaynak dikdörtgen: oranı korur, görselin dışına taşmaz. */
export function cropRect(imgW: number, imgH: number, ratio: number, s: CropState): Rect {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, s.zoom))
  const fitW = imgW / imgH > ratio ? imgH * ratio : imgW
  const w = fitW / zoom
  const h = w / ratio
  const x = Math.min(imgW - w, Math.max(0, s.cx * imgW - w / 2))
  const y = Math.min(imgH - h, Math.max(0, s.cy * imgH - h / 2))
  return { x, y, w, h }
}

/** Kırpma alanını görsel pikseli cinsinden kaydırır; merkez görünür sınırlar içinde tutulur. */
export function pan(imgW: number, imgH: number, ratio: number, s: CropState, dx: number, dy: number): CropState {
  const r = cropRect(imgW, imgH, ratio, s)
  const moved = cropRect(imgW, imgH, ratio, { ...s, cx: (r.x + r.w / 2 + dx) / imgW, cy: (r.y + r.h / 2 + dy) / imgH })
  return { ...s, cx: (moved.x + moved.w / 2) / imgW, cy: (moved.y + moved.h / 2) / imgH }
}

/** Çıktı boyutu: kaynaktan büyütmez, uzun kenar `maxEdge` ile sınırlı. */
export function outputSize(r: Rect, maxEdge = MAX_OUT_EDGE): { w: number; h: number } {
  const scale = Math.min(1, maxEdge / Math.max(r.w, r.h))
  return { w: Math.max(1, Math.round(r.w * scale)), h: Math.max(1, Math.round(r.h * scale)) }
}

/** Seçili kırpmayı ve şekli `w×h` tuvale çizer; şekil dışı saydam kalır. */
export function drawCrop(ctx: CanvasRenderingContext2D, img: CanvasImageSource, r: Rect, shape: CropShape, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h)
  ctx.save()
  ctx.beginPath()
  if (shape === 'circle') ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2)
  else if (shape === 'rounded') ctx.roundRect(0, 0, w, h, Math.min(w, h) * ROUNDED_RATIO)
  else ctx.rect(0, 0, w, h)
  ctx.clip()
  ctx.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, w, h)
  ctx.restore()
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, type, quality)
  })
}

/**
 * Kırpılmış dosyayı üretir. Saydamlık için WebP (destekleyen tarayıcı; sunucu PNG'ye çevirir), yoksa PNG.
 * `maxBytes` aşılırsa boyut küçültülerek yeniden denenir; sığmazsa null.
 */
export async function exportCrop(img: CanvasImageSource, r: Rect, shape: CropShape, baseName: string, maxBytes: number): Promise<File | null> {
  const canvas = document.createElement('canvas')
  let edge = MAX_OUT_EDGE
  while (edge >= 64) {
    const { w, h } = outputSize(r, edge)
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (ctx === null) return null
    drawCrop(ctx, img, r, shape, w, h)
    const blob = await toBlob(canvas, 'image/webp', 0.9)
    if (blob !== null && blob.size <= maxBytes) {
      const ext = blob.type === 'image/webp' ? 'webp' : 'png'
      return new File([blob], `${baseName.replace(/\.[^.]*$/, '').slice(0, 100)}-${shape}.${ext}`, { type: blob.type })
    }
    edge = Math.floor(edge * 0.7)
  }
  return null
}
