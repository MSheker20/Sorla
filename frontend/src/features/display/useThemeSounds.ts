import { useCallback, useEffect, useRef, useState } from 'react'

import type { DisplayState } from '@/api/types'
import { safeAssetUrl } from '@/lib/theme'

import { audioEngine } from './audioEngine'
import { ceilSeconds, CLOSING_MS } from './derive'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { detectSlots, slotAssetKey, snapshotOf, type DisplaySound, type SoundSnapshot } from './soundSlots'

/** Aynı anda en çok bu kadar ses çalar; yenisi en eskiyi keser (DESIGN §7.2). */
const MAX_VOICES = 2
/** Bu süre içindeki "answer" artışları tek sese birleşir. */
const ANSWER_MERGE_MS = 250

export interface ThemeSounds {
  /** Tarayıcı otomatik oynatmayı engelledi: "sesi aç" düğmesi gösterilir. */
  blocked: boolean
  unlock: () => void
}

/**
 * Temanın yüklenen `sound_*` dosyalarını display olaylarına bağlar; yüklenmemiş yuvada varsayılan
 * "Damga" sentez paketi çalar (Başlat katmanı geçildiyse; DESIGN §7.1). İlk durum ve geriye dönük geçişler çalmaz.
 * `offline`: display'in kendi akışı koptuğunda bir kez.
 */
export function useThemeSounds(state: DisplayState, offline: boolean, receivedAt: number): ThemeSounds {
  const [blocked, setBlocked] = useState(false)
  const assetsRef = useRef<Record<string, string>>({})
  const voices = useRef<HTMLAudioElement[]>([])
  const lastAnswer = useRef(0)
  const reduced = useReducedMotion()
  const reducedRef = useRef(reduced)
  useEffect(() => {
    reducedRef.current = reduced
  })

  useEffect(() => {
    assetsRef.current = state.theme?.assets ?? {}
  })

  const play = useCallback((slot: DisplaySound): void => {
    const url = safeAssetUrl(assetsRef.current[slotAssetKey(slot)])
    if (slot === 'answer') {
      const now = Date.now()
      if (now - lastAnswer.current < ANSWER_MERGE_MS) return
      lastAnswer.current = now
    }
    // Tema yuvası boşsa varsayılan sentez paketi; Başlat öncesi sessiz.
    if (url === null) {
      audioEngine.play(slot, reducedRef.current)
      return
    }
    let audio: HTMLAudioElement
    try {
      audio = new Audio(url)
    } catch {
      return
    }
    voices.current = voices.current.filter((a) => !a.ended && !a.paused)
    while (voices.current.length >= MAX_VOICES) voices.current.shift()?.pause()
    voices.current.push(audio)
    let result: Promise<void> | undefined
    try {
      result = audio.play()
    } catch {
      return
    }
    // Eski tarayıcılar/jsdom `undefined` döndürebilir.
    void Promise.resolve(result).catch((err: unknown) => {
      if (err instanceof DOMException && err.name === 'NotAllowedError') setBlocked(true)
    })
  }, [])

  // Ekran kapanınca (ya da tanıtım durdurulunca) çalan dosyalar susar.
  useEffect(
    () => () => {
      voices.current.forEach((a) => {
        a.pause()
      })
      voices.current = []
    },
    [],
  )

  // Durum geçişleri.
  const prevRef = useRef<SoundSnapshot | null>(null)
  useEffect(() => {
    const next = snapshotOf(state)
    const prev = prevRef.current
    if (next !== null && (prev === null || next.version >= prev.version)) prevRef.current = next
    else if (next === null) prevRef.current = null
    for (const slot of detectSlots(prev, next)) play(slot)
  }, [state, play])

  // Display'in kendi akışı koptu: yükselen kenarda bir kez.
  const wasOffline = useRef(offline)
  useEffect(() => {
    if (offline && !wasOffline.current) play('offline')
    wasOffline.current = offline
  }, [offline, play])

  // Son 5 saniyede her saniye "tick"; süre sıfıra ulaşınca "tick-end". Süre sunucudan gelen kalan süreden akar.
  const status = state.session?.status
  const remaining = state.session?.remaining_ms ?? null
  useEffect(() => {
    if (status !== 'answering' || remaining === null) return undefined
    let lastSecond = ceilSeconds(remaining)
    const timer = setInterval(() => {
      const left = Math.max(0, remaining - (Date.now() - receivedAt))
      const sec = ceilSeconds(left)
      if (sec === lastSecond) return
      lastSecond = sec
      if (sec === 0) play('tick-end')
      else if (left <= CLOSING_MS) play('tick')
    }, 100)
    return () => {
      clearInterval(timer)
    }
  }, [status, remaining, receivedAt, play])

  const unlock = useCallback(() => {
    void audioEngine.start()
    setBlocked(false)
  }, [])

  return { blocked, unlock }
}
