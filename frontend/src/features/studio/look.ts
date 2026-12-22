import { useSyncExternalStore } from 'react'

/** Stüdyo görünüm tercihleri: yalnız bu tarayıcıda durur, sunucuya gitmez. */
export const LOOKS = ['light', 'dark', 'system'] as const
export type Look = (typeof LOOKS)[number]

const LOOK_KEY = 'sorla.studio.look'
const MENU_KEY = 'sorla.studio.menu'
const listeners = new Set<() => void>()

const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

function save(key: string, value: string): void {
  localStorage.setItem(key, value)
  listeners.forEach((fn) => {
    fn()
  })
}

/** Seçim yoksa cihazın görünümü izlenir. */
export function useLook(): Look {
  const v = useSyncExternalStore(subscribe, () => localStorage.getItem(LOOK_KEY))
  return LOOKS.find((x) => x === v) ?? 'system'
}

export const setLook = (look: Look): void => {
  save(LOOK_KEY, look)
}

/** Menü küçük mü; kullanıcı hiç seçmediyse `null` (sayfaya göre karar verilir). */
export function useMenuCollapsed(): boolean | null {
  const v = useSyncExternalStore(subscribe, () => localStorage.getItem(MENU_KEY))
  return v === null ? null : v === 'small'
}

export const setMenuCollapsed = (small: boolean): void => {
  save(MENU_KEY, small ? 'small' : 'full')
}
