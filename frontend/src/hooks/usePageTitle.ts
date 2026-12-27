import { useEffect } from 'react'

/** Sekme adı: "<sayfa> · Sorla"; ad verilmezse yalnız "Sorla". Sayfa başına bir kez çağrılır; sıradaki sayfa kendi adını yazar. */
export function usePageTitle(...parts: readonly (string | undefined)[]): void {
  const title = [...parts.filter((part) => part !== undefined && part !== ''), 'Sorla'].join(' · ')
  useEffect(() => {
    document.title = title
  }, [title])
}
