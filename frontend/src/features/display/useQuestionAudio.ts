import { useCallback, useEffect, useRef, useState } from 'react'

import type { DisplayQuestion } from '@/api/types'
import { safeAssetUrl } from '@/lib/theme'

import { createAudioQueue, type AudioQueue, type Track } from './audioQueue'

/** Sorunun ekranda olduğu durumlar: host sesi bunlarda çalar/durdurur (PC §4.3 `set_audio_playing`). */
const LIVE = ['question_shown', 'answering', 'paused', 'locked', 'revealed']

/** Sorunun sesi (aralığıyla), sonra şıkların sesleri (sırayla). */
export function collectTracks(question: DisplayQuestion | undefined): Track[] {
  if (question === undefined) return []
  const tracks: Track[] = []
  // Her URL tema varlıklarıyla aynı kuralla süzülür (aynı köken, güvenli karakter, gezinme yok).
  const add = (raw: string | undefined, start?: number, end?: number): void => {
    const url = safeAssetUrl(raw)
    if (url !== null) tracks.push({ url, start, end })
  }
  add(question.audio_url, question.audio?.start_sec, question.audio?.end_sec)
  for (const option of question.options) add(option.audio_url)
  return tracks
}

export interface QuestionAudio {
  /** Tarayıcı otomatik oynatmayı engelledi: "sesi aç" düğmesi gösterilir. */
  blocked: boolean
  unlock: () => void
}

/**
 * Host'un çal/durdur durumunu izler; soru ekrandan kalkınca ya da sökülünce durur.
 * Yeniden yüklenen sayfa geriye dönük çalmaz: süre başladıktan sonra açılırsa host'un yeni "çal"ını bekler.
 */
export function useQuestionAudio(sqId: string | undefined, status: string, tracks: readonly Track[], playing: boolean): QuestionAudio {
  const [blocked, setBlocked] = useState(false)
  const queueRef = useRef<AudioQueue | null>(null)
  const staleRef = useRef(LIVE.includes(status) && status !== 'question_shown' ? sqId : undefined)
  const tracksKey = JSON.stringify(tracks)
  const live = LIVE.includes(status) && sqId !== undefined && tracks.length > 0

  useEffect(() => {
    if (!live) return undefined
    const queue = createAudioQueue(JSON.parse(tracksKey) as Track[], () => {
      setBlocked(true)
    })
    queueRef.current = queue
    return () => {
      queue.stop()
      queueRef.current = null
      setBlocked(false)
    }
  }, [live, sqId, tracksKey])

  useEffect(() => {
    if (!live) return
    if (!playing) {
      staleRef.current = undefined
      queueRef.current?.pause()
    } else if (staleRef.current !== sqId) queueRef.current?.play()
  }, [live, sqId, tracksKey, playing])

  const unlock = useCallback(() => {
    setBlocked(false)
    queueRef.current?.play()
  }, [])

  return { blocked: blocked && live && playing, unlock }
}
