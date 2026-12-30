import { useCallback, useEffect, useRef, useState } from 'react'

import { isApiError } from '@/api/client'

const AUTOSAVE_MS = 800
/** "Kaydedildi" bu kadar görünür, sonra `idle`. */
const SAVED_MS = 3000

export type AutosaveStatus = 'idle' | 'dirty' | 'invalid' | 'saving' | 'saved' | 'error'

interface Autosave {
  status: AutosaveStatus
  dirty: boolean
  errorCode: string | null
  /** Bekleyen değişikliği beklemeden yazar (alandan çıkış, Enter, yeniden dene, sayfadan ayrılma). */
  flush: () => void
}

/**
 * Yazma durunca kaydeder. `signature` istek gövdesinin metnidir: gövdeyi değiştirmeyen düzenleme (sondaki boşluk) kayıt sayılmaz.
 * Kayıtlar sırayla gider; kayıt sürerken gelen değişiklik bitince yazılır. Geçersiz form yazılmaz.
 */
export function useAutosave(signature: string, invalid: boolean, save: () => Promise<void>): Autosave {
  // null: sunucudaki hâl bilinmiyor (yazma hatası); eski değere dönülse de yeniden yazılır.
  const [savedSig, setSavedSig] = useState<string | null>(signature)
  const [saving, setSaving] = useState(false)
  const [fresh, setFresh] = useState(false)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const latest = useRef({ signature, invalid, save })
  const saved = useRef<string | null>(signature)
  const running = useRef(false)

  const flush = useCallback((): void => {
    const run = async (): Promise<void> => {
      if (running.current) return
      running.current = true
      try {
        while (latest.current.signature !== saved.current && !latest.current.invalid) {
          const now = latest.current
          setSaving(true)
          setErrorCode(null)
          await now.save()
          saved.current = now.signature
          setSavedSig(now.signature)
          setFresh(true)
        }
      } catch (err) {
        saved.current = null
        setSavedSig(null)
        setErrorCode(isApiError(err) ? err.code : 'unknown')
      } finally {
        running.current = false
        setSaving(false)
      }
    }
    void run()
  }, [])

  useEffect(() => {
    latest.current = { signature, invalid, save }
  })
  useEffect(() => {
    if (signature === saved.current) return undefined
    const timer = setTimeout(flush, AUTOSAVE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [signature, flush])

  const dirty = signature !== savedSig
  const status = saving ? 'saving' : dirty && invalid ? 'invalid' : errorCode !== null ? 'error' : dirty ? 'dirty' : fresh ? 'saved' : 'idle'
  useEffect(() => {
    if (status !== 'saved') return undefined
    const timer = setTimeout(() => {
      setFresh(false)
    }, SAVED_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [status])
  return { status, dirty, errorCode, flush }
}
