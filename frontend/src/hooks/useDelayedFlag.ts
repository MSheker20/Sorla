import { useEffect, useState } from 'react'

/** `value` kesintisiz `delayMs` boyunca true kalırsa true olur; kısa titreşimlerde bant çakmaz. */
export function useDelayedFlag(value: boolean, delayMs: number): boolean {
  const [flag, setFlag] = useState(false)
  useEffect(() => {
    if (!value) {
      const id = setTimeout(() => {
        setFlag(false)
      }, 0)
      return () => {
        clearTimeout(id)
      }
    }
    const id = setTimeout(() => {
      setFlag(true)
    }, delayMs)
    return () => {
      clearTimeout(id)
    }
  }, [value, delayMs])
  return flag && value
}
