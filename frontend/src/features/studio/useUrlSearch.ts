import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'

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
  useEffect(() => {
    if (input === q) return undefined
    const id = setTimeout(() => {
      const next = new URLSearchParams(params)
      if (input.trim() === '') next.delete('q')
      else next.set('q', input.trim())
      setParams(next, { replace: true })
    }, 300)
    return () => {
      clearTimeout(id)
    }
  }, [input, q, params, setParams])
  return { q, input, setInput }
}
