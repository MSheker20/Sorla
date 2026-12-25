import type { DisplaySound } from './soundSlots'

/**
 * "Damga" varsayılan ses paketi (DESIGN §7.1): dosya yok, Web Audio ile sentezlenir.
 * Karakter: mekanik, kuru, kısa; melodik jingle yok. Her tasarım `ctx.currentTime` anından
 * başlayıp `out` düğümüne bağlanır ve toplam süreyi (sn) döndürür.
 */

export interface SynthOptions {
  /** `prefers-reduced-motion`: final 1.6 s, stage 300 ms (DESIGN §7.3). */
  reduced: boolean
}

type Wave = OscillatorType

/** Zarflı tek osilatör: 3 ms atak, üstel sönüm. */
function tone(
  ctx: AudioContext,
  out: AudioNode,
  wave: Wave,
  freq: number,
  at: number,
  dur: number,
  peak: number,
  endFreq?: number,
): void {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = wave
  osc.frequency.setValueAtTime(freq, at)
  if (endFreq !== undefined) osc.frequency.exponentialRampToValueAtTime(endFreq, at + dur)
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.linearRampToValueAtTime(peak, at + 0.003)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  osc.connect(gain).connect(out)
  osc.start(at)
  osc.stop(at + dur + 0.02)
}

/** Süzgeçli gürültü patlaması; `sweepTo` verilirse süzgeç frekansı süpürülür. */
function noise(
  ctx: AudioContext,
  out: AudioNode,
  kind: BiquadFilterType,
  freq: number,
  at: number,
  dur: number,
  peak: number,
  q = 1,
  sweepTo?: number,
): void {
  const frames = Math.max(1, Math.ceil(ctx.sampleRate * (dur + 0.02)))
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < frames; i += 1) data[i] = Math.random() * 2 - 1
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const filter = ctx.createBiquadFilter()
  filter.type = kind
  filter.Q.value = q
  filter.frequency.setValueAtTime(freq, at)
  if (sweepTo !== undefined) filter.frequency.linearRampToValueAtTime(sweepTo, at + dur)
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.linearRampToValueAtTime(peak, at + 0.002)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  src.connect(filter).connect(gain).connect(out)
  src.start(at)
  src.stop(at + dur + 0.02)
}

/** Tok "damga": alçak sinüs + kısa gürültü. */
function stamp(ctx: AudioContext, out: AudioNode, freq: number, at: number, dur: number, peak: number): void {
  tone(ctx, out, 'sine', freq, at, dur, peak)
  noise(ctx, out, 'lowpass', 900, at, 0.015, peak * 0.5)
}

type Design = (ctx: AudioContext, out: AudioNode, t: number, o: SynthOptions) => number

const DESIGNS: Record<DisplaySound, Design> = {
  join(ctx, out, t) {
    noise(ctx, out, 'bandpass', 3000, t, 0.015, 0.45, 2)
    tone(ctx, out, 'square', 220, t, 0.04, 0.12)
    return 0.07
  },
  question(ctx, out, t) {
    tone(ctx, out, 'sine', 880, t, 0.03, 0.4)
    tone(ctx, out, 'sine', 1175, t + 0.07, 0.03, 0.4)
    return 0.14
  },
  start(ctx, out, t) {
    tone(ctx, out, 'sine', 110, t, 0.09, 0.8, 90)
    noise(ctx, out, 'lowpass', 1200, t, 0.015, 0.3)
    return 0.12
  },
  tick(ctx, out, t) {
    tone(ctx, out, 'triangle', 1800, t, 0.018, 0.35)
    return 0.025
  },
  'tick-end'(ctx, out, t) {
    tone(ctx, out, 'sine', 1200, t, 0.12, 0.4)
    return 0.14
  },
  lock(ctx, out, t) {
    tone(ctx, out, 'sine', 140, t, 0.09, 0.75)
    tone(ctx, out, 'sine', 140, t + 0.17, 0.09, 0.75)
    return 0.26
  },
  answer(ctx, out, t) {
    tone(ctx, out, 'sine', 160, t, 0.05, 0.3)
    return 0.06
  },
  correct(ctx, out, t) {
    tone(ctx, out, 'sine', 523.25, t, 0.09, 0.45)
    tone(ctx, out, 'sine', 783.99, t + 0.09, 0.16, 0.45)
    return 0.28
  },
  wrong(ctx, out, t) {
    tone(ctx, out, 'sine', 110, t, 0.18, 0.7, 100)
    return 0.22
  },
  board(ctx, out, t) {
    for (let i = 0; i < 5; i += 1) noise(ctx, out, 'highpass', 2500, t + i * 0.05, 0.012, 0.4, 1)
    return 0.26
  },
  stage(ctx, out, t, o) {
    const sweep = o.reduced ? 0.2 : 0.4
    noise(ctx, out, 'highpass', 800, t, sweep, 0.22, 1, 3000)
    stamp(ctx, out, 110, t + sweep, o.reduced ? 0.1 : 0.28, 0.7)
    return o.reduced ? 0.3 : 0.7
  },
  final(ctx, out, t, o) {
    const total = o.reduced ? 1.6 : 3.8
    stamp(ctx, out, 523.25, t, 0.2, 0.6)
    stamp(ctx, out, 659.25, t + 0.5, 0.2, 0.6)
    stamp(ctx, out, 783.99, t + 1, 0.22, 0.65)
    // 1. damganın ortasında uzun sönüm.
    tone(ctx, out, 'sine', 783.99, t + 1.05, total - 1.05, 0.3)
    return total
  },
  // Büyük final: perde iner ve yere oturur; yarış sıklaşan tıklarla kalkar; sıra açılışı tek ağır damgadır.
  curtain(ctx, out, t, o) {
    const drop = o.reduced ? 0.2 : 1
    noise(ctx, out, 'lowpass', 1400, t, drop, 0.3, 1, 250)
    stamp(ctx, out, 82.41, t + drop, 0.45, 0.8)
    return drop + 0.5
  },
  race(ctx, out, t, o) {
    const ticks = o.reduced ? [0] : [0, 0.3, 0.55, 0.75, 0.9, 1]
    for (const [i, at] of ticks.entries()) tone(ctx, out, 'triangle', 330 + i * 66, t + at, 0.06, 0.35)
    const end = ticks.at(-1) ?? 0
    stamp(ctx, out, 130.81, t + end + 0.15, 0.3, 0.7)
    return end + 0.5
  },
  place(ctx, out, t) {
    stamp(ctx, out, 110, t, 0.3, 0.8)
    tone(ctx, out, 'sine', 392, t + 0.12, 0.45, 0.35)
    return 0.6
  },
  offline(ctx, out, t) {
    tone(ctx, out, 'sine', 440, t, 0.1, 0.35)
    tone(ctx, out, 'sine', 330, t + 0.15, 0.1, 0.35)
    return 0.3
  },
}

/** `slot` sesini `at` anından başlatır; toplam süreyi (sn) verir. */
export function synthesize(ctx: AudioContext, out: AudioNode, slot: DisplaySound, at: number, options: SynthOptions): number {
  return DESIGNS[slot](ctx, out, at, options)
}
