import { useContext, useEffect, useState } from 'react'
import { UNSAFE_DataRouterContext as DataRouterContext, useNavigation, useSearchParams } from 'react-router'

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
  // `leaving` ekrana geç yansır (React geçişi); süre dolduğunda yönlendiricinin o anki durumuna da bakılır.
  const router = useContext(DataRouterContext)?.router
  useEffect(() => {
    if (input === q || leaving) return undefined
    const id = setTimeout(() => {
      if (router?.state.navigation.state !== 'idle') return
      const next = new URLSearchParams(params)
      if (input.trim() === '') next.delete('q')
      else next.set('q', input.trim())
      setParams(next, { replace: true })
    }, 300)
    return () => {
      clearTimeout(id)
    }
  }, [input, q, leaving, params, router, setParams])
  return { q, input, setInput }
}
