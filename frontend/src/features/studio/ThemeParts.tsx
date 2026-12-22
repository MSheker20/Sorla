import { useId, useMemo, ViewTransition, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import type { ContrastFailure, Theme } from '@/api/types'
import { buildThemeCss, themeLogoUrl } from '@/lib/theme'

import { checkContrast, suggestFix, validColors, type Check, type ColorKey, type ColorValues, type RawColors } from './contrastLogic'
import { studioText } from './errorText'
import { btnSecondary, errorCls, helpCls, headingCls } from './ui'

/**
 * Canlı önizleme: tema CSS'i `lib/theme.buildThemeCss` ile üretilir (aynı allowlist) ve YALNIZ bu kutuya
 * kapsamlanır; global `applyTheme` kullanılmaz, stüdyo teması değişmez.
 */
export function ThemePreview({ theme, morphName }: { theme: Theme; morphName?: string | undefined }): JSX.Element {
  const { t } = useTranslation('studio')
  const rawId = useId()
  const cls = `tp-${rawId.replace(/[^a-zA-Z0-9]/g, '')}`
  const css = useMemo(() => buildThemeCss(theme).replace(':root{', `.${cls}{`), [theme, cls])
  const logo = themeLogoUrl(theme)
  return (
    <section aria-labelledby={`${cls}-h`} className="flex flex-col gap-2">
      <h3 id={`${cls}-h`} className={headingCls}>
        {t('theme.preview')}
      </h3>
      {css === '' && <p className={helpCls}>{t('theme.preview_invalid')}</p>}
      <style>{css}</style>
      <ViewTransition {...(morphName === undefined ? {} : { name: morphName })} share="morph" default="none">
        <div
          className={`${cls} flex flex-col gap-3 rounded-2 border-(length:--bw-1) border-line bg-paper p-4 text-ink`}
          style={{ fontFamily: 'var(--f-sans)' }}
          role="img"
          aria-label={t('theme.preview_label')}
        >
          {logo !== null && <img src={logo} alt="" className="h-10 w-auto max-w-40 self-start object-contain" />}
          <p className="text-sm font-bold text-accent-2">{t('theme.preview_stage')}</p>
          <p className="text-lg font-bold">{t('theme.preview_question')}</p>
          <div className="rounded-1 border-(length:--bw-1) border-line bg-paper-2 p-3">
            <p className="font-semibold">{t('theme.preview_option')}</p>
            <p className="text-sm text-ink-muted">{t('theme.preview_muted')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-1 bg-accent px-4 py-2 text-sm font-semibold text-on-accent">{t('theme.preview_button')}</span>
            <span className="rounded-1 border-(length:--bw-2) border-accent-2 px-3 py-1 text-sm font-semibold">{t('theme.preview_chip')}</span>
          </div>
        </div>
      </ViewTransition>
    </section>
  )
}

interface ContrastReportProps {
  colors: RawColors
  onApply: (key: ColorKey, hex: string) => void
}

function swatch(hex: string): JSX.Element {
  // Renk örneği yalnız içeriktir (kullanıcının girdiği doğrulanmış hex); metin değeri de yanında yazılıdır.
  return <span aria-hidden="true" className="inline-block size-4 rounded-1 border-(length:--bw-1) border-line align-middle" style={{ backgroundColor: hex }} />
}

/** DESIGN §4.3: S1–S3 (sunucu zorunlu) ve K önerileri; önce/sonra değerli "öneri düzelt". Kaydı engellemez. */
export function ContrastReport({ colors, onApply }: ContrastReportProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const valid: ColorValues | null = validColors(colors)
  const checks: Check[] = useMemo(() => (valid === null ? [] : checkContrast(valid)), [valid])
  if (valid === null) {
    return (
      <section aria-labelledby="contrast-h" className="flex flex-col gap-2">
        <h3 id="contrast-h" className={headingCls}>
          {t('theme.contrast.title')}
        </h3>
        <p className={helpCls}>{t('theme.contrast.need_valid')}</p>
      </section>
    )
  }

  // Aynı renk için tek öneri: önce zorunlu (S) sonra öneri (K) hataları.
  const order = [...checks].sort((a, b) => Number(b.level === 'required') - Number(a.level === 'required'))
  const fixes = new Map<ColorKey, { check: Check; to: string | null }>()
  for (const c of order) {
    if (c.pass || c.fix === undefined || fixes.has(c.fix.key)) continue
    fixes.set(c.fix.key, { check: c, to: suggestFix(valid[c.fix.key], c.fix.constraints) })
  }
  const requiredFailing = checks.some((c) => c.level === 'required' && !c.pass)

  const label = (c: Check): string => {
    if (c.pair === undefined) return studioText(i18n, `theme.contrast.rule.${c.id.toLowerCase()}`)
    const [fg, bg] = c.pair
    return `${c.id} · ${studioText(i18n, `theme.color.${fg}`)} / ${studioText(i18n, `theme.color.${bg}`)}`
  }

  return (
    <section aria-labelledby="contrast-h" className="flex flex-col gap-3">
      <h3 id="contrast-h" className={headingCls}>
        {t('theme.contrast.title')}
      </h3>
      {requiredFailing && (
        <p role="alert" className={errorCls}>
          {t('theme.contrast.required_fail')}
        </p>
      )}
      <ul className="flex flex-col gap-1">
        {checks.map((c, i) => (
          <li key={`${c.id}-${String(i)}`} className="flex flex-wrap items-baseline gap-x-3 text-sm">
            <span className="font-semibold">{label(c)}</span>
            {c.ratio !== undefined && c.min !== undefined && (
              <span className="font-mono">
                {c.ratio.toFixed(2)} : 1 ({t('theme.contrast.min', { min: c.min })})
              </span>
            )}
            {c.value !== undefined && <span className="font-mono">{c.value.toFixed(2)}</span>}
            <span className={c.pass ? 'text-ok' : c.level === 'required' ? 'font-bold text-bad' : 'font-bold text-warn'}>
              <span aria-hidden="true">{c.pass ? '✓ ' : c.level === 'required' ? '✗ ' : '! '}</span>
              {c.pass ? t('theme.contrast.pass') : c.level === 'required' ? t('theme.contrast.fail') : t('theme.contrast.warn')}
            </span>
          </li>
        ))}
      </ul>
      {fixes.size > 0 && (
        <ul className="flex flex-col gap-2" aria-label={t('theme.contrast.suggestions')}>
          {[...fixes.entries()].map(([key, { to }]) => {
            const from = valid[key]
            const name = studioText(i18n, `theme.color.${key}`)
            return (
              <li key={key} className="flex flex-wrap items-center gap-3 rounded-1 border-(length:--bw-1) border-line p-2 text-sm">
                {to === null ? (
                  <span>{t('theme.contrast.no_suggestion', { name })}</span>
                ) : (
                  <>
                    <span>
                      {t('theme.contrast.suggest', { name })} {swatch(from)} <span className="font-mono">{from}</span> → {swatch(to)}{' '}
                      <span className="font-mono">{to}</span>
                    </span>
                    <button
                      type="button"
                      className={btnSecondary}
                      aria-label={t('theme.contrast.apply_named', { name, to })}
                      onClick={() => {
                        onApply(key, to)
                      }}
                    >
                      {t('theme.contrast.apply')}
                    </button>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** Sunucu 400 `theme_contrast_too_low` ayrıntıları: hangi kural, hangi çift, oran/eşik. */
export function ServerContrastFailures({ failures }: { failures: ContrastFailure[] }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  return (
    <ul className="flex flex-col gap-1" aria-label={t('theme.contrast.server_title')}>
      {failures.map((f) => (
        <li key={`${f.rule}-${f.pair.join('-')}`} className={errorCls}>
          {f.rule} · {studioText(i18n, `theme.color.${f.pair[0]}`)} / {studioText(i18n, `theme.color.${f.pair[1]}`)}:{' '}
          <span className="font-mono">
            {f.ratio.toFixed(2)} : 1 ({t('theme.contrast.min', { min: f.min })})
          </span>
        </li>
      ))}
    </ul>
  )
}
