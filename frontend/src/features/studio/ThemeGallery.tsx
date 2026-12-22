import { useEffect, useRef, useState, type JSX, type MouseEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { StudioTheme, Theme } from '@/api/types'
import { themeLogoUrl } from '@/lib/theme'

import { studioText } from './errorText'
import { itemStyle, itemTheme, SORLA_COLORS, sorlaColorOf, strongThemes, type GalleryItem, type SorlaColor } from './themeCatalog'
import { ThemeSample } from './ThemeSample'
import { helpCls } from './ui'

/** Sorla'nın yedi rengi: sol üst zemin, sağ alt ana renk. */
export function ColorDots({ value, onPick }: { value: SorlaColor; onPick: (c: SorlaColor) => void }): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  return (
    <div role="group" aria-label={t('theme.gallery.colors')} className="flex flex-wrap">
      {SORLA_COLORS.map((c) => {
        const name = studioText(i18n, `theme.color_name.${c.id}`)
        return (
          <button
            key={c.id}
            type="button"
            title={name}
            aria-label={name}
            aria-pressed={value.id === c.id}
            className="group grid size-[2rem] cursor-pointer place-items-center rounded-1"
            onClick={() => {
              onPick(c)
            }}
          >
            <span
              className="block size-[1.375rem] rounded-full border-(length:--bw-2) border-line outline-offset-2 outline-ink group-hover:border-ink group-aria-pressed:border-ink group-aria-pressed:outline-2"
              // Renk örneği yalnız içeriktir (tema verisi).
              style={{ background: `linear-gradient(135deg, ${c.colors.background} 50%, ${c.colors.primary} 50%)` }}
            />
          </button>
        )
      })}
    </div>
  )
}

/** Küçük, durgun önizleme; logo varsa ekrandaki yerinde. Görünür alana yaklaşmadan çizilmez. */
export function ThemeThumb({ theme }: { theme: Theme }): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = box.current
    if (el === null || near) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true)
      },
      { rootMargin: '200px' },
    )
    io.observe(el)
    return () => {
      io.disconnect()
    }
  }, [near])
  const logo = themeLogoUrl(theme)
  return (
    <div ref={box} className="relative aspect-video">
      {near && <ThemeSample theme={theme} still />}
      {near && logo !== null && <img src={logo} alt="" className="absolute top-[4.5%] left-[4.5%] h-[10%] max-w-[28%] object-contain object-left" />}
    </div>
  )
}

function Card({
  theme,
  name,
  sub,
  action,
  selected,
  onOpen,
  onContextMenu,
  children,
}: {
  theme: Theme
  name: string
  sub: string
  action: string
  selected: boolean
  onOpen: () => void
  onContextMenu?: (e: MouseEvent) => void
  children?: ReactNode
}): JSX.Element {
  return (
    <li
      className={`relative flex flex-col gap-3 rounded-2 border-(length:--bw-2) bg-paper-2 p-3 transition-[box-shadow,translate] duration-(--dur-fast) hover:-translate-y-0.5 hover:shadow-(--shadow-stamp) ${selected ? 'border-accent shadow-(--shadow-stamp-accent)' : 'border-edge'}`}
      onContextMenu={onContextMenu}
    >
      <ThemeThumb theme={theme} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {/* Kartın tamamı bu düğmedir; alttaki düğmeler üstünde kalır. */}
        <button
          type="button"
          aria-label={`${name}: ${action}`}
          aria-current={selected ? 'true' : undefined}
          className="cursor-pointer text-left text-md font-bold wrap-anywhere after:absolute after:inset-0 after:rounded-2 after:content-[''] focus-visible:outline-none focus-visible:after:outline-3 focus-visible:after:outline-offset-2 focus-visible:after:outline-focus"
          onClick={onOpen}
        >
          {selected && <span aria-hidden="true">✓ </span>}
          {name}
        </button>
        <p className={helpCls}>{sub}</p>
      </div>
      {children !== undefined && <div className="relative z-10 flex flex-wrap items-center gap-2 self-start">{children}</div>}
    </li>
  )
}

const GRID = 'grid list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3'

interface ThemeGalleryProps {
  themes: readonly StudioTheme[]
  /** Karta basınca ne olur (düğme adının ikinci yarısı). */
  action: string
  onOpen: (item: GalleryItem) => void
  isSelected?: (item: GalleryItem) => boolean
  /** Hesabın kartlarındaki düğmeler ve sağ tık menüsü. */
  mineActions?: (theme: StudioTheme) => ReactNode
  onMineMenu?: (e: MouseEvent, theme: StudioTheme) => void
}

/** Tema galerisi (DESIGN §5.4): "Temalarım" ve yedi hazır tema; her kart gerçek soru ekranının küçük hâlidir. */
export function ThemeGallery({ themes, action, onOpen, isSelected, mineActions, onMineMenu }: ThemeGalleryProps): JSX.Element {
  const { t, i18n } = useTranslation('studio')
  const [color, setColor] = useState<SorlaColor>(SORLA_COLORS[0])
  const mine = themes.filter((th) => !th.system)

  const look = (th: StudioTheme, item: GalleryItem): string => {
    const style = itemStyle(item)
    const name = studioText(i18n, `theme.style_name.${style}`)
    if (style !== 'stamp') return name
    const known = sorlaColorOf(th.colors)
    return `${name}, ${known === undefined ? t('theme.gallery.own_color') : studioText(i18n, `theme.color_name.${known.id}`)}`
  }
  const ready = (item: GalleryItem): JSX.Element => {
    const style = itemStyle(item)
    return (
      <Card
        key={style}
        theme={itemTheme(item)}
        name={studioText(i18n, `theme.style_name.${style}`)}
        sub={studioText(i18n, `theme.style_desc.${style}`)}
        action={action}
        selected={isSelected?.(item) ?? false}
        onOpen={() => {
          onOpen(item)
        }}
      >
        {item.kind === 'sorla' && <ColorDots value={item.color} onPick={setColor} />}
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="gallery-mine" className="flex flex-col gap-3">
        <h2 id="gallery-mine" className="text-lg font-bold">
          {t('theme.gallery.mine')}
        </h2>
        {mine.length === 0 ? (
          <p className={helpCls}>{t('theme.gallery.mine_empty')}</p>
        ) : (
          <ul className={GRID} aria-labelledby="gallery-mine">
            {mine.map((th) => {
              const item: GalleryItem = { kind: 'mine', theme: th }
              return (
                <Card
                  key={th.id}
                  theme={itemTheme(item)}
                  name={th.name}
                  sub={`${look(th, item)} · ${t('theme.usage', { count: th.usage_count })}`}
                  action={action}
                  selected={isSelected?.(item) ?? false}
                  onOpen={() => {
                    onOpen(item)
                  }}
                  {...(onMineMenu === undefined
                    ? {}
                    : {
                        onContextMenu: (e: MouseEvent) => {
                          onMineMenu(e, th)
                        },
                      })}
                >
                  {mineActions?.(th)}
                </Card>
              )
            })}
          </ul>
        )}
      </section>
      <section aria-labelledby="gallery-ready" className="flex flex-col gap-3">
        <h2 id="gallery-ready" className="text-lg font-bold">
          {t('theme.gallery.ready')}
        </h2>
        <ul className={GRID} aria-labelledby="gallery-ready">
          {ready({ kind: 'sorla', color })}
          {strongThemes(themes).map((th) => ready({ kind: 'strong', theme: th }))}
        </ul>
      </section>
    </div>
  )
}
