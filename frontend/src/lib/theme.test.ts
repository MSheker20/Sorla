import { afterEach, describe, expect, it } from 'vitest'

import type { Theme } from '@/api/types'

import { applyTheme, buildThemeCss, clearTheme, parseThemeColors, safeAssetUrl, themeLogoUrl, themeMode } from './theme'

const COLORS = {
  background: '#101820',
  surface: '#1b2733',
  text: '#f2f2f2',
  primary: '#ffb000',
  on_primary: '#101820',
  accent: '#00a6a6',
}

function theme(over: Partial<Theme> = {}): Theme {
  return { colors: COLORS, font_family: 'system', style: 'stamp', assets: {}, ...over }
}

afterEach(() => {
  clearTheme()
})

describe('parseThemeColors', () => {
  it('altı anahtarın tümü geçerliyse küçük harfle döner', () => {
    expect(parseThemeColors({ ...COLORS, text: '#F2F2F2' })?.text).toBe('#f2f2f2')
  })
  it('eksik, geçersiz ya da CSS enjeksiyonlu değeri reddeder', () => {
    expect(parseThemeColors({ ...COLORS, text: 'red' })).toBeNull()
    expect(parseThemeColors({ ...COLORS, text: '#fff' })).toBeNull()
    expect(parseThemeColors({ ...COLORS, text: '#ffffff;} body{display:none' })).toBeNull()
    expect(parseThemeColors({ ...COLORS, surface: 'url(javascript:1)' })).toBeNull()
    const partial: Record<string, string> = { ...COLORS }
    delete partial.accent
    expect(parseThemeColors(partial)).toBeNull()
    expect(parseThemeColors(null)).toBeNull()
  })
})

describe('buildThemeCss', () => {
  it('scopes tokens to the supplied selector and keeps :root as the default', () => {
    const css = buildThemeCss(theme(), '[data-preview="q"]')
    expect(css).toContain('[data-preview="q"]{')
    expect(css).not.toContain(':root')
    expect(css).toContain('--c-paper:#101820')
    expect(buildThemeCss(theme())).toContain(':root{')
  })
  it('yalnız bilinen tokenları yazar ve bilinmeyen anahtarı yok sayar', () => {
    const css = buildThemeCss(theme({ colors: { ...COLORS, evil: '#000000', '--c-bad': '#ff0000' } }))
    expect(css).toContain('--c-paper:#101820')
    expect(css).toContain('--c-paper-2:#1b2733')
    expect(css).toContain('--c-ink:#f2f2f2')
    expect(css).toContain('--c-accent:#ffb000')
    expect(css).toContain('--c-on-accent:#101820')
    expect(css).toContain('--c-accent-2:#00a6a6')
    expect(css).toContain('color-mix(in oklab, var(--c-ink) 70%, var(--c-paper))')
    expect(css).not.toContain('evil')
    expect(css).not.toContain('--c-bad')
    expect(css).not.toContain('--c-ok')
  })
  it('koyu zeminde color-scheme dark, açık zeminde light', () => {
    expect(buildThemeCss(theme())).toContain('color-scheme:dark')
    expect(buildThemeCss(theme({ colors: { ...COLORS, background: '#f4efe6' } }))).toContain('color-scheme:light')
    expect(themeMode('#c0c0c0')).toBe('paper')
    expect(themeMode('#808080')).toBe('ink')
  })
  it('font_family allowlist: system_ui yazılır, bilinmeyen anahtar yazılmaz', () => {
    expect(buildThemeCss(theme({ font_family: 'system_ui' }))).toContain('--f-sans:system-ui, sans-serif')
    const css = buildThemeCss(theme({ font_family: "x;}body{background:url(//e.com)" }))
    expect(css).not.toContain('--f-sans')
    expect(css).not.toContain('e.com')
  })
  it('custom yazı tipi yalnız güvenli aynı kökenli yoldan @font-face üretir', () => {
    const ok = buildThemeCss(theme({ font_family: 'custom', assets: { font_regular: '/uploads/ab12.woff2', font_bold: '/uploads/cd34.woff2' } }))
    expect(ok).toContain("src:url('/uploads/ab12.woff2')")
    expect(ok).toContain("src:url('/uploads/cd34.woff2')")
    expect(ok).toContain("--f-sans:'Sorla Custom'")
    const bad = buildThemeCss(theme({ font_family: 'custom', assets: { font_regular: "https://evil.example/f.woff2" } }))
    expect(bad).not.toContain('@font-face')
    expect(bad).not.toContain('--f-sans')
  })
  it('tema yoksa ya da hiçbir şey geçerli değilse boş', () => {
    expect(buildThemeCss(null)).toBe('')
    expect(buildThemeCss(undefined)).toBe('')
    expect(buildThemeCss(theme({ colors: null }))).toBe('')
  })
})

describe('safeAssetUrl / themeLogoUrl', () => {
  it('göreli yol ve aynı köken kabul; diğer kökenli, protokol göreli, kaçışlı ve tırnaklı red', () => {
    expect(safeAssetUrl('/uploads/logo.png')).toBe('/uploads/logo.png')
    expect(safeAssetUrl(`${window.location.origin}/uploads/a.png?v=2`)).toBe('/uploads/a.png?v=2')
    expect(safeAssetUrl('https://evil.example/x.png')).toBeNull()
    expect(safeAssetUrl('//evil.example/x.png')).toBeNull()
    expect(safeAssetUrl('/uploads/../etc')).toBeNull()
    expect(safeAssetUrl("/uploads/a');}body{x:url('")).toBeNull()
    expect(safeAssetUrl('javascript:alert(1)')).toBeNull()
    expect(safeAssetUrl(42)).toBeNull()
  })
  it('logo temadan okunur', () => {
    expect(themeLogoUrl(theme({ assets: { logo: '/uploads/logo.png' } }))).toBe('/uploads/logo.png')
    expect(themeLogoUrl(theme())).toBeNull()
    expect(themeLogoUrl(null)).toBeNull()
  })
})

describe('applyTheme / clearTheme', () => {
  it('tek <style id=theme-overrides> yazar, tekrar çağrıda çoğaltmaz, clear kaldırır', () => {
    applyTheme(theme())
    applyTheme(theme())
    expect(document.querySelectorAll('#theme-overrides')).toHaveLength(1)
    expect(document.getElementById('theme-overrides')?.textContent).toContain('--c-paper:#101820')
    clearTheme()
    expect(document.getElementById('theme-overrides')).toBeNull()
  })
  it('geçersiz tema mevcut geçersiz kılmayı kaldırır', () => {
    applyTheme(theme())
    applyTheme(null)
    expect(document.getElementById('theme-overrides')).toBeNull()
  })
})

describe('safeAssetUrl kodlanmış gezinme', () => {
  it.each(['/uploads/%2e%2e/api/v1/x', '/uploads/.%2E/x', '/uploads/%2E./x', '/uploads/ab%2fcd', '/uploads/ab%5Ccd'])(
    '%s reddedilir',
    (raw) => {
      expect(safeAssetUrl(raw)).toBeNull()
    },
  )
  it('normal medya yolu kabul edilir', () => {
    expect(safeAssetUrl('/uploads/ab/0123456789abcdef0123456789abcdef.png')).toBe(
      '/uploads/ab/0123456789abcdef0123456789abcdef.png',
    )
  })
})

