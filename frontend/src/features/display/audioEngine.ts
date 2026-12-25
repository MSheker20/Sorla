import { useSyncExternalStore } from 'react'

import type { DisplaySound } from './soundSlots'
import { synthesize } from './synth'

/** Aynı anda en çok bu kadar ses; yenisi en eskiyi 30 ms'de keser (DESIGN §7.2). */
export const MAX_VOICES = 2
const CUT_MS = 0.03
/** Tepe sınırı: ana kazanç + sınırlayıcı (projeksiyon salonu; ses düzeyi sistem sesindedir). */
const MASTER_GAIN = 0.8

interface Voice {
  gain: GainNode
  endsAt: number
  slot: DisplaySound
}

type ContextCtor = new () => AudioContext

function contextCtor(): ContextCtor | null {
  const w = window as unknown as { AudioContext?: ContextCtor; webkitAudioContext?: ContextCtor }
  return w.AudioContext ?? w.webkitAudioContext ?? null
}

/**
 * Display için tek `AudioContext` + ana kazanç düğümü. `start()` bir kullanıcı hareketinden
 * çağrılana kadar sessizdir (otomatik oynatma kilidi). Modül düzeyinde tek örnek: sayfa yenilenince sıfırlanır.
 */
class AudioEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private voices: Voice[] = []
  private started = false
  private listeners = new Set<() => void>()

  readonly subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  readonly isStarted = (): boolean => this.started

  /** Kullanıcı hareketi içinde çağrılır; bağlam açılamazsa `false` (görsel akış sürer). */
  async start(): Promise<boolean> {
    if (this.started) return true
    const Ctor = contextCtor()
    if (Ctor === null) return false
    try {
      const ctx = new Ctor()
      if (ctx.state === 'suspended') await ctx.resume()
      const limiter = ctx.createDynamicsCompressor()
      limiter.threshold.value = -6
      limiter.knee.value = 0
      limiter.ratio.value = 20
      limiter.attack.value = 0.002
      limiter.release.value = 0.1
      const master = ctx.createGain()
      master.gain.value = MASTER_GAIN
      master.connect(limiter).connect(ctx.destination)
      this.ctx = ctx
      this.master = master
    } catch {
      return false
    }
    this.started = true
    this.listeners.forEach((fn) => {
      fn()
    })
    return true
  }

  /** Yuvayı sentezler. Başlatılmadıysa sessizdir. */
  play(slot: DisplaySound, reduced: boolean): void {
    const ctx = this.ctx
    const master = this.master
    if (!this.started || ctx === null || master === null) return
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
    const now = ctx.currentTime
    this.voices = this.voices.filter((v) => v.endsAt > now)
    if (slot === 'tick' || slot === 'tick-end') {
      // Tik başkasını kesmez; yer yoksa atlanır.
      if (this.voices.length >= MAX_VOICES) return
    } else {
      while (this.voices.length >= MAX_VOICES) {
        const oldest = this.voices.shift()
        if (oldest !== undefined) this.cut(oldest, now)
      }
    }
    const gain = ctx.createGain()
    gain.connect(master)
    let duration: number
    try {
      duration = synthesize(ctx, gain, slot, now + 0.005, { reduced })
    } catch {
      gain.disconnect()
      return
    }
    this.voices.push({ gain, endsAt: now + 0.005 + duration, slot })
  }

  private cut(voice: Voice, now: number): void {
    voice.gain.gain.cancelScheduledValues(now)
    voice.gain.gain.setValueAtTime(voice.gain.gain.value, now)
    voice.gain.gain.linearRampToValueAtTime(0, now + CUT_MS)
  }

  /** Motoru kapatır ve susturur (tanıtım sahnesi, testler). */
  reset(): void {
    void this.ctx?.close().catch(() => undefined)
    this.ctx = null
    this.master = null
    this.voices = []
    this.started = false
    this.listeners.forEach((fn) => {
      fn()
    })
  }
}

export const audioEngine = new AudioEngine()

/** Ses motoru açıldı mı (Başlat katmanı geçildi mi). */
export function useAudioStarted(): boolean {
  return useSyncExternalStore(audioEngine.subscribe, audioEngine.isStarted, () => false)
}
