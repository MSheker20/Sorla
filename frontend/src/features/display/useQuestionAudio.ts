import { useCallback, useEffect, useRef, useState } from 'react'

import type { DisplayQuestion } from '@/api/types'
import { safeAssetUrl } from '@/lib/theme'

import { createAudioQueue, type AudioQueue, type NowPlaying, type Track } from './audioQueue'

/** Sorunun ekranda olduğu durumlar: host sesi bunlarda çalar/durdurur (PC §4.3 `set_audio_playing`). */
const LIVE = ['question_shown', 'answering', 'paused', 'locked', 'revealed']

/** Host'un seçtiği ses (`audio.track`); seçim yoksa sorunun sesi, sonra şıkların sesleri sırayla. */
export function collectTracks(question: DisplayQuestion | undefined): Track[] {
  if (question === undefined) return []
  const tracks: Track[] = []
  const chosen = question.audio?.track
  // Her URL tema varlıklarıyla aynı kuralla süzülür (aynı köken, güvenli karakter, gezinme yok).
  const add = (n: number, key: string, raw: string | undefined, start?: number, end?: number): void => {
    const url = safeAssetUrl(raw)
    if (url !== null && (chosen === undefined || chosen === n)) tracks.push({ key, url, start, end })
  }
  add(0, 'question', question.audio_url, question.audio?.start_sec, question.audio?.end_sec)
  question.options.forEach((option, i) => {
    add(i + 1, option.id, option.audio_url, option.audio_start_sec, option.audio_end_sec)
  })
  return tracks
}

export interface QuestionAudio {
  /** Tarayıcı otomatik oynatmayı engelledi: "sesi aç" düğmesi gösterilir. */
  blocked: boolean
  unlock: () => void
  /** O an duyulan ses (ekrandaki gösterge). */
  now: NowPlaying | null
}

/**
 * Host'un çal/durdur durumunu izler; soru ekrandan kalkınca ya da sökülünce durur. `choice` host'un seçtiği sestir:
 * değişince yeni ses baştan başlar.
 * Yeniden yüklenen sayfa geriye dönük çalmaz: süre başladıktan sonra açılırsa host'un yeni "çal"ını bekler.
 */
export function useQuestionAudio(sqId: string | undefined, status: string, tracks: readonly Track[], playing: boolean, choice?: number): QuestionAudio {
  const [blocked, setBlocked] = useState(false)
  const [now, setNow] = useState<NowPlaying | null>(null)
  const queueRef = useRef<AudioQueue | null>(null)
  const id = sqId === undefined ? undefined : `${sqId}|${String(choice)}`
  const staleRef = useRef(LIVE.includes(status) && status !== 'question_shown' ? id : undefined)
  const tracksKey = JSON.stringify(tracks)
  const live = LIVE.includes(status) && id !== undefined && tracks.length > 0

  useEffect(() => {
    if (!live) return undefined
    const queue = createAudioQueue([], () => {
      setBlocked(true)
    }, setNow)
    queueRef.current = queue
    return () => {
      queue.stop()
      queueRef.current = null
      setBlocked(false)
    }
  }, [live, id])

  // Süreyle gelen şıkların sesleri çalan soru sesini kesmeden kuyruğa eklenir.
  useEffect(() => {
    queueRef.current?.setTracks(JSON.parse(tracksKey) as Track[])
  }, [live, id, tracksKey])

  useEffect(() => {
    if (!live) return
    if (!playing) {
      staleRef.current = undefined
      queueRef.current?.pause()
    } else if (staleRef.current !== id) queueRef.current?.play()
  }, [live, id, playing])

  const unlock = useCallback(() => {
    setBlocked(false)
    queueRef.current?.play()
  }, [])

  return { blocked: blocked && live && playing, unlock, now }
}
