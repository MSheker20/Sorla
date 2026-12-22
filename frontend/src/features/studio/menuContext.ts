import { createContext, useContext, type MouseEvent } from 'react'

import type { IconName } from '@/components/Icon'

export interface MenuItem {
  label: string
  icon: IconName
  /** Öne çıkan (vurgu renginde simge) ya da yıkıcı (kırmızı) işlem. */
  tone?: 'main' | 'danger'
  /** Üstüne ayraç çizer. */
  group?: boolean
  onSelect: () => void
  disabled?: boolean
  /** Doluysa işlem önce menü içinde onay ister (yıkıcı işlemler). */
  confirm?: { message: string; yes: string }
}

/** `detail` doluysa menü `label` ve `detail` satırlarından oluşan bir başlıkla açılır; `tint` köşe ışığının rengidir. */
export type OpenMenu = (e: MouseEvent, label: string, items: MenuItem[], head?: { detail: string; tint?: string | undefined }) => void

/** Sağlayıcı yoksa tarayıcının kendi menüsü açılır. */
export const ContextMenuContext = createContext<OpenMenu>(() => undefined)

export function useContextMenu(): OpenMenu {
  return useContext(ContextMenuContext)
}

/**
 * Tarayıcı menüsü kalmalı mı: Shift+sağ tık, metin alanları, diyaloglar ve seçili metin (kopyalama).
 * Klavyeyle (Shift+F10) açılışta `button` 2 değildir; Shift orada kısayolun parçasıdır.
 */
export function keepsNativeMenu(e: MouseEvent): boolean {
  if (e.shiftKey && e.button === 2) return true
  if (!(e.target instanceof Element)) return true
  if (e.target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], audio, video, iframe') !== null) return true
  return (window.getSelection()?.toString() ?? '') !== ''
}

/** Yeni sekme: `noopener` verilmez, yoksa sessionStorage'daki oturum taşınmaz ve sekme giriş ister (aynı köken). */
export function openTab(url: string): void {
  window.open(url, '_blank')
}
