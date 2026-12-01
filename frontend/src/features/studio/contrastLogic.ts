import { THEME_COLOR_TOKENS, isHexColor, parseThemeColors, relativeLuminance } from '@/lib/theme'

/**
 * Tema kontrast raporu ve "öneri düzelt" hesabı (DESIGN §4.3). Yalnız istemcide çalışır; sunucu
 * yalnız S1–S3'ü doğrular ve renk düzeltmez. Hex doğrulaması/ayrıştırması `lib/theme` ile ortaktır.
 */

export type ColorKey = keyof typeof THEME_COLOR_TOKENS
export const COLOR_KEYS = Object.keys(THEME_COLOR_TOKENS) as ColorKey[]
export type ColorValues = Record<ColorKey, string>

/** Studio'nun düzenlerken tuttuğu ham değerler (geçersiz hex içerebilir). */
export type RawColors = Record<ColorKey, string>

export const MIN_REQUIRED = 4.5
const FIX_STEP = 0.01
const FIX_MAX_STEPS = 40

// ---- Renk uzayları (OKLab/OKLCH; Björn Ottosson) ----

type Vec3 = [number, number, number]

function toLinear(v: number): number {
  const c = v / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function fromLinear(c: number): number {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.max(c, 0) ** (1 / 2.4) - 0.055
  return Math.round(Math.min(1, Math.max(0, v)) * 255)
}

export function hexToOklab(hex: string): Vec3 {
  const n = Number.parseInt(hex.slice(1), 16)
  const r = toLinear((n >> 16) & 255)
  const g = toLinear((n >> 8) & 255)
  const b = toLinear(n & 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

export function oklabToHex([L, a, b]: Vec3): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  const r = fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
  const g = fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
  const bl = fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)
  const h = (x: number): string => x.toString(16).padStart(2, '0')
  return `#${h(r)}${h(g)}${h(bl)}`
}

export function hexToOklch(hex: string): Vec3 {
  const [L, a, b] = hexToOklab(hex)
  return [L, Math.hypot(a, b), Math.atan2(b, a)]
}

function oklchToHex(L: number, C: number, h: number): string {
  return oklabToHex([L, C * Math.cos(h), C * Math.sin(h)])
}

/** WCAG 2.x kontrast oranı (≥ 1). Geçersiz hex için 1. */
export function contrastRatio(a: string, b: string): number {
  if (!isHexColor(a) || !isHexColor(b)) return 1
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** Türetilmiş `--c-ink-muted`: oklab'ta %70 metin + %30 zemin (`color-mix(in oklab, …)` ile aynı). */
export function mutedColor(text: string, background: string): string {
  const t = hexToOklab(text)
  const b = hexToOklab(background)
  return oklabToHex([0, 1, 2].map((i) => 0.7 * (t[i] ?? 0) + 0.3 * (b[i] ?? 0)) as Vec3)
}

// ---- Denetimler ----

export type CheckId = 'S1' | 'S2' | 'S3' | 'K1' | 'K3' | 'K4' | 'K5' | 'K6'
export type CheckLevel = 'required' | 'advice'

export interface Constraint {
  /** Aday renk için ilgili oran. */
  ratio: (candidate: string) => number
  min: number
}

export interface Check {
  id: CheckId
  level: CheckLevel
  /** Oran denetimlerinde ön plan/arka plan anahtarları (`muted` türetilmiş metin rengidir). */
  pair?: [string, string]
  ratio?: number
  min?: number
  /** Oran dışı denetimler (K5, K6) için ölçülen değer. */
  value?: number
  pass: boolean
  /** Başarısızsa düzeltilecek renk ve sağlanacak kısıtlar. */
  fix?: { key: ColorKey; constraints: Constraint[] }
}

function ratioCheck(
  id: CheckId,
  level: CheckLevel,
  c: ColorValues,
  fg: ColorKey | 'muted',
  bg: ColorKey,
  min: number,
  fixKey: ColorKey | null,
  constraints: Constraint[],
): Check {
  const fgHex = fg === 'muted' ? mutedColor(c.text, c.background) : c[fg]
  const ratio = contrastRatio(fgHex, c[bg])
  const pass = ratio >= min
  const check: Check = { id, level, pair: [fg, bg], ratio, min, pass }
  if (!pass && fixKey !== null) check.fix = { key: fixKey, constraints }
  return check
}

/** DESIGN §4.3 denetim listesi. `colors` altı anahtarın tümü geçerli hex olmalıdır. */
export function checkContrast(c: ColorValues): Check[] {
  const vsBg = (other: string, min: number): Constraint => ({ ratio: (x) => contrastRatio(x, other), min })
  const textFix: Constraint[] = [vsBg(c.background, MIN_REQUIRED), vsBg(c.surface, MIN_REQUIRED)]
  const onPrimaryFix: Constraint[] = [vsBg(c.primary, MIN_REQUIRED)]
  const primaryFix: Constraint[] = [
    vsBg(c.background, MIN_REQUIRED),
    vsBg(c.surface, MIN_REQUIRED),
    // Birincil rengi kaydırırken S3'ü bozmamalı.
    { ratio: (x) => contrastRatio(c.on_primary, x), min: MIN_REQUIRED },
  ]
  const text7Fix: Constraint[] = [
    vsBg(c.background, 7),
    vsBg(c.surface, MIN_REQUIRED),
    { ratio: (x) => contrastRatio(mutedColor(x, c.background), c.background), min: MIN_REQUIRED },
  ]
  const L = hexToOklch(c.background)[0]
  const bgChroma = hexToOklch(c.background)[1]
  const primaryChroma = hexToOklch(c.primary)[1]
  return [
    ratioCheck('S1', 'required', c, 'text', 'background', MIN_REQUIRED, 'text', textFix),
    ratioCheck('S2', 'required', c, 'text', 'surface', MIN_REQUIRED, 'text', textFix),
    ratioCheck('S3', 'required', c, 'on_primary', 'primary', MIN_REQUIRED, 'on_primary', onPrimaryFix),
    ratioCheck('K1', 'advice', c, 'primary', 'background', MIN_REQUIRED, 'primary', primaryFix),
    ratioCheck('K1', 'advice', c, 'primary', 'surface', MIN_REQUIRED, 'primary', primaryFix),
    ratioCheck('K3', 'advice', c, 'primary', 'background', 3, 'primary', [vsBg(c.background, 3)]),
    ratioCheck('K3', 'advice', c, 'accent', 'background', 3, 'accent', [vsBg(c.background, 3)]),
    ratioCheck('K4', 'advice', c, 'text', 'background', 7, 'text', text7Fix),
    ratioCheck('K4', 'advice', c, 'muted', 'background', MIN_REQUIRED, 'text', text7Fix),
    { id: 'K5', level: 'advice', value: L, pass: L >= 0.92 || L <= 0.22 },
    { id: 'K6', level: 'advice', value: Math.max(bgChroma, primaryChroma), pass: bgChroma <= 0.04 && primaryChroma <= 0.2 },
  ]
}

/**
 * "Öneri düzelt": hue ve kroma sabit, OKLCH L 0.01 adımla (en çok 40 adım) iki yönde kaydırılır;
 * tüm kısıtları sağlayan en küçük kaydırma döner, yoksa null ("öneri yok"). Yalnız bir değer üretir.
 */
export function suggestFix(current: string, constraints: readonly Constraint[]): string | null {
  const [L, C, h] = hexToOklch(current)
  for (let step = 1; step <= FIX_MAX_STEPS; step += 1) {
    for (const dir of [-1, 1]) {
      const l = L + dir * FIX_STEP * step
      if (l < 0 || l > 1) continue
      const candidate = oklchToHex(l, C, h)
      if (constraints.every((k) => k.ratio(candidate) >= k.min)) return candidate
    }
  }
  return null
}

/** Ham değerler altı anahtarın tümü geçerli hex ise doğrulanmış (küçük harf) renk kümesi, değilse null. */
export function validColors(raw: RawColors): ColorValues | null {
  return parseThemeColors(raw)
}
