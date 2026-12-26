import { useEffect, useState } from 'react'
import { useNavigation, useSearchParams } from 'react-router'

interface UrlSearch {
  q: string
  input: string
  setInput: (v: string) => void
}

/** Arama kutusu: yazma durunca aranır (300 ms); adres çubuğundaki `q` kaynaktır. */
export function useUrlSearch(): UrlSearch {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const [input, setInput] = useState(q)
  // Yazıp hemen bir karta tıklanınca bekleyen arama, açılmakta olan sayfayı iptal etmesin.
  const leaving = useNavigation().state !== 'idle'
  useEffect(() => {
    if (input === q || leaving) return undefined
    const id = setTimeout(() => {
      const next = new URLSearchParams(params)
      if (input.trim() === '') next.delete('q')
      else next.set('q', input.trim())
      setParams(next, { replace: true })
    }, 300)
    return () => {
      clearTimeout(id)
    }
  }, [input, q, leaving, params, setParams])
  return { q, input, setInput }
}
