import { saveBlob } from '@/api/client'

/** Telefon/tablette dosya paylaşma menüsü var mı; bilgisayarda kart yalnız indirilir. */
export function canShareFile(file: File): boolean {
  try {
    return window.matchMedia('(pointer: coarse)').matches && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
  } catch {
    return false
  }
}

/** Paylaşma menüsünü açar; desteklenmiyorsa ya da açılamazsa dosyayı indirir. Kullanıcı vazgeçerse bir şey yapmaz. */
export async function shareOrSave(file: File): Promise<void> {
  if (canShareFile(file)) {
    try {
      await navigator.share({ files: [file] })
      return
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
    }
  }
  saveBlob(file, file.name)
}
