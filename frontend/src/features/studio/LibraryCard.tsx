import { ViewTransition, type CSSProperties, type JSX, type MouseEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { Icon } from '@/components/Icon'

import { btnIcon } from './ui'

interface Props {
  title: string
  to: string
  tint: string
  cover: ReactNode
  /** Kapağın sağ alt köşesindeki yuvarlak Oyna/Devam düğmesi. */
  play?: ReactNode
  detail: ReactNode
  footer: ReactNode
  /** ⋯ düğmesi ve sağ tık aynı menüyü açar; verilmezse düğme de yoktur (Keşfet). */
  onMenu?: (e: MouseEvent) => void
  /** Düzenleyicideki başlıkla paylaşılan geçişin adı. */
  morph?: string
}

/** Quiz ve yarışma kütüphanesinin kartı (DESIGN §5.4). */
export function LibraryCard({ title, to, tint, cover, play, detail, footer, onMenu, morph }: Props): JSX.Element {
  const { t } = useTranslation('studio')
  const heading = (
    <h2 className="line-clamp-2 leading-snug font-bold">
      {/* Bağlantı bütün kartı kaplar; Oyna ve ⋯ üstünde kalır. */}
      <Link to={to} className="after:absolute after:inset-0 after:rounded-[inherit]">
        {title}
      </Link>
    </h2>
  )
  return (
    <li
      data-library-card
      onContextMenu={onMenu}
      // Yükselme `top` ile: `translate` içindeki sabit konumlu pencereyi karta hapseder.
      className="group relative flex flex-col rounded-2 border-(length:--bw-2) border-edge card-fade p-2 top-0 transition-[top] duration-(--dur-fast) hover:-top-0.5"
      style={{ '--tint': tint } as CSSProperties}
    >
      <div className="rounded-1">{cover}</div>
      {play !== undefined && <div className="relative h-0">{play}</div>}
      <div className={`flex items-start gap-1 pl-2 ${play === undefined ? 'pt-3 pr-2' : 'pt-6.5'}`}>
        <div className="min-w-0 flex-1">
          {morph === undefined ? (
            heading
          ) : (
            <ViewTransition name={morph} share="morph-title" default="none">
              {heading}
            </ViewTransition>
          )}
          <div className="text-sm text-ink-muted">{detail}</div>
        </div>
        {onMenu !== undefined && (
          <button type="button" className={`${btnIcon} relative -mt-2 shrink-0 border-transparent`} aria-label={t('quizzes.more', { title })} aria-haspopup="menu" onClick={onMenu}>
            <Icon name="dots" />
          </button>
        )}
      </div>
      <p className="mt-auto flex flex-wrap items-center gap-1.5 px-2 pt-3 pb-1 text-sm text-ink-muted">{footer}</p>
    </li>
  )
}

interface RoundPlayProps {
  /** Doluysa açık oyun vardır: düğme "Devam" olur. */
  openGameId: string | null
  label: string
  name: string
  disabled?: boolean
  onClick: () => void
}

/** Kart kapağının köşesindeki yuvarlak düğme; yazısı üzerine gelince (dokunmatikte hep) açılır. */
export function RoundPlay({ openGameId, label, name, disabled, onClick }: RoundPlayProps): JSX.Element {
  return (
    <button
      type="button"
      data-play
      className={`absolute right-3 z-10 inline-flex h-13 -translate-y-1/2 items-center overflow-hidden rounded-pill font-bold shadow-[0_0_0_4px_var(--c-paper),0_8px_20px_#00000040] transition-[scale] duration-(--dur-fast) hover:scale-105 active:scale-95 ${openGameId === null ? 'bg-accent text-on-accent' : 'bg-ink text-paper'}`}
      disabled={disabled}
      aria-label={`${label}: ${name}`}
      onClick={onClick}
    >
      <span className="grid w-13 place-items-center">
        <Icon name={openGameId === null ? 'player-play' : 'player-track-next'} className="size-6" />
      </span>
      <span className="max-w-0 whitespace-nowrap opacity-0 transition-[max-width,opacity,padding] duration-(--dur-base) group-hover:max-w-24 group-hover:pr-5 group-hover:opacity-100 in-focus-visible:max-w-24 in-focus-visible:pr-5 in-focus-visible:opacity-100 [@media(hover:none)]:max-w-24 [@media(hover:none)]:pr-5 [@media(hover:none)]:opacity-100">
        {label}
      </span>
    </button>
  )
}

/** Kütüphane sayfalarının çerçevesiz arama kutusu. */
export function SearchField({ id, label, value, onChange, shortcut, maxLength }: { id: string; label: string; value: string; onChange: (v: string) => void; shortcut?: string; maxLength?: number }): JSX.Element {
  return (
    <div className="relative w-full max-w-85 flex-1 basis-60 max-sm:order-last max-sm:max-w-none max-sm:basis-full">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <Icon name="search" className="pointer-events-none absolute top-3 left-4 size-5 text-ink-muted" />
      <input
        id={id}
        type="search"
        {...(shortcut !== undefined ? { 'aria-keyshortcuts': shortcut } : {})}
        placeholder={label}
        className="min-h-11 w-full rounded-pill bg-paper-2 pr-4 pl-11 text-md placeholder:text-ink-muted"
        value={value}
        autoComplete="off"
        maxLength={maxLength}
        onChange={(e) => {
          onChange(e.target.value)
        }}
      />
    </div>
  )
}

export const OpenDot = (): JSX.Element => <span aria-hidden="true" className="size-2.25 shrink-0 rounded-full bg-ok" />
