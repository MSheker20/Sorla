import { useCallback, useEffect, useRef, useState } from 'react'

import type { DisplayQuestion } from '@/api/types'

import { createAudioQueue, type AudioQueue } from './audioQueue'

/** Sorunun sesi, sonra şıkların sesleri (sırayla). */
export function collectTracks(question: DisplayQuestion | undefined): string[] {
  if (question === undefined) return []
  const tracks: string[] = []
  if (question.audio_url !== undefined && question.audio_url !== '') tracks.push(question.audio_url)
  for (const option of question.options) {
    if (option.audio_url !== undefined && option.audio_url !== '') tracks.push(option.audio_url)
  }
  return tracks
}

export interface QuestionAudio {
  /** Tarayıcı otomatik oynatmayı engelledi: "sesi aç" düğmesi gösterilir. */
  blocked: boolean
  unlock: () => void
}

/**
 * `question_shown`'a girişte bir kez çalar; durum değişince ya da sökülünce durur.
 * Yeniden bağlanmada geriye dönük çalınmaz: yalnız bu durumda açılan sayfa çalar.
 */
export function useQuestionAudio(sqId: string | undefined, status: string, tracks: readonly string[]): QuestionAudio {
  const [blocked, setBlocked] = useState(false)
  const queueRef = useRef<AudioQueue | null>(null)
  const tracksKey = tracks.join('\n')
  const active = status === 'question_shown' && sqId !== undefined && tracksKey !== ''

  useEffect(() => {
    if (!active) return undefined
    const queue = createAudioQueue(tracksKey.split('\n'), () => {
      setBlocked(true)
    })
    queueRef.current = queue
    queue.start()
    return () => {
      queue.stop()
      queueRef.current = null
      setBlocked(false)
    }
  }, [active, sqId, tracksKey])

  const unlock = useCallback(() => {
    setBlocked(false)
    queueRef.current?.resume()
  }, [])

  return { blocked: blocked && active, unlock }
}
