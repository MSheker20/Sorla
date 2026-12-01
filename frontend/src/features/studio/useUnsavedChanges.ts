import { useEffect, useState } from 'react'
import { useBlocker, type Blocker } from 'react-router'

/**
 * Kirli form varken rota değişimini engeller (react-router `useBlocker`) ve sekme kapatma/yenilemede
 * tarayıcı uyarısını açar. Dönen `blocker`, `UnsavedChangesPrompt` ile gösterilir.
 */
export function useUnsavedChanges(dirty: boolean): Blocker {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)

  useEffect(() => {
    if (!dirty) return undefined
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [dirty])

  // Engel açıkken form kirli olmaktan çıkarsa (kayıt) bekleyen geçiş serbest bırakılır.
  useEffect(() => {
    if (!dirty && blocker.state === 'blocked') blocker.proceed()
  }, [dirty, blocker])

  return blocker
}

/** Değerlerin ilk görüntüdeki hâlinden farkını bildirir (JSON karşılaştırması; `reset` yeni taban çizgisi koyar). */
export function useDirty(values: unknown): { dirty: boolean; reset: (next?: unknown) => void } {
  const json = JSON.stringify(values)
  const [base, setBase] = useState(json)
  return {
    dirty: json !== base,
    reset: (next) => {
      setBase(next === undefined ? json : JSON.stringify(next))
    },
  }
}
