import { useEffect, useRef, useState } from 'react'

import type { StudioTheme } from '@/api/types'
import { SOUND_SLOTS, slotAssetKey, type SoundSlot } from '@/features/display/soundSlots'
import { synthesize } from '@/features/display/synth'

/** Son sesin çalması için tanınan süre (final yuvası ~4 sn). */
const TAIL_S = 4.5

/** Paketin yuva → URL eşlemi; `null` = Damga (yerleşik sentez). */
export type PackSounds = Partial<Record<SoundSlot, string>> | null

/** Sistem temasının ses varlıklarından önizleme eşlemi. */
export function packSounds(pack: StudioTheme): Partial<Record<SoundSlot, string>> {
  const out: Partial<Record<SoundSlot, string>> = {}
  for (const slot of SOUND_SLOTS) {
    const url = pack.assets[slotAssetKey(slot)]?.url
    if (url !== undefined) out[slot] = url
  }
  return out
}

type Ctor = new () => AudioContext

export type Sequence = readonly (readonly [SoundSlot, number])[]

export interface SoundPackPreview {
  playing: string | null
  /** `key` ile bir dizi çalar; aynı anahtara yeniden basmak durdurur. */
  toggle: (key: string, sounds: PackSounds, sequence: Sequence) => void
}

/** Tek seferde tek önizleme çalar; yenisi öncekini keser. */
export function useSoundPackPreview(): SoundPackPreview {
  const [playing, setPlaying] = useState<string | null>(null)
  const stopRef = useRef<() => void>(() => undefined)

  const stop = (): void => {
    stopRef.current()
    stopRef.current = () => undefined
    setPlaying(null)
  }

  useEffect(
    () => () => {
      stopRef.current()
    },
    [],
  )

  const toggle = (id: string, sounds: PackSounds, sequence: Sequence): void => {
    const again = playing === id
    stop()
    if (again) return
    const timers: number[] = []
    const audios: HTMLAudioElement[] = []
    let ctx: AudioContext | null = null
    if (sounds === null) {
      const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor }
      const C = w.AudioContext ?? w.webkitAudioContext
      if (C === undefined) return
      ctx = new C()
      const out = ctx.createGain()
      out.gain.value = 0.8
      out.connect(ctx.destination)
      const t0 = ctx.currentTime + 0.05
      for (const [slot, at] of sequence) synthesize(ctx, out, slot, t0 + at, { reduced: false })
    } else {
      for (const [slot, at] of sequence) {
        const url = sounds[slot]
        if (url === undefined) continue
        timers.push(
          window.setTimeout(() => {
            const a = new Audio(url)
            audios.push(a)
            void a.play().catch(() => undefined)
          }, at * 1000),
        )
      }
    }
    const opened = ctx
    const lastAt = Math.max(0, ...sequence.map(([, at]) => at))
    timers.push(window.setTimeout(stop, (lastAt + TAIL_S) * 1000))
    stopRef.current = () => {
      timers.forEach((t) => {
        window.clearTimeout(t)
      })
      audios.forEach((a) => {
        a.pause()
      })
      void opened?.close().catch(() => undefined)
    }
    setPlaying(id)
  }

  return { playing, toggle }
}
