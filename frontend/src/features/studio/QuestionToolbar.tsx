import { useEffect, useId, useRef, useState, type JSX, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon, type IconName } from '@/components/Icon'

import { btnIcon, btnSecondary, errorCls } from './ui'

export type Panel = 'time' | 'points' | 'media' | 'theme' | 'more'

export interface ToolButton {
  id: Panel
  icon: IconName
  label: string
  /** Etiket yalnız değeri gösteriyorsa ("20 sn") erişilebilir ad. */
  name?: string
  /** Telefonda gösterilen kısa etiket. */
  short?: string
  warn?: boolean
}

/** Panele ait sayılan yerler: buralara basmak açık paneli kapatmaz (soru değiştirirken panel açık kalır). */
export const KEEP_PANEL = 'data-keep-panel'

const TOOL =
  'flex h-11.5 items-center gap-2 rounded-pill px-4 text-sm font-semibold whitespace-nowrap hover:bg-hover max-lg:px-3 max-md:h-13 max-md:min-w-0 max-md:flex-1 max-md:flex-col max-md:justify-center max-md:gap-0.5 max-md:rounded-2 max-md:px-0.5 max-md:text-[0.71875rem]'

interface Props {
  tools: readonly ToolButton[]
  panel: Panel | null
  onPanel: (panel: Panel | null) => void
  preview: boolean
  onPreview: (on: boolean) => void
  /** Açık panelin başlığı, başlık satırındaki ek düğmesi ve içeriği. */
  title: string
  extra?: ReactNode
  children?: ReactNode
}

/** Editörün altta sabit araç çubuğu (DESIGN §5.4); panel hemen üstünde açılır, dışarı basınca ya da Esc ile kapanır. */
export function QuestionToolbar({ tools, panel, onPanel, preview, onPreview, title, extra, children }: Props): JSX.Element {
  const { t } = useTranslation('studio')
  const uid = useId()
  const bar = useRef<HTMLDivElement>(null)
  // Soru değişince editör yeniden kurulur; zaten açık olan panel yeniden canlanmaz.
  const [initial] = useState(panel)

  useEffect(() => {
    if (panel === null) return undefined
    const outside = (e: PointerEvent): void => {
      if (e.target instanceof Element && e.target.closest(`[${KEEP_PANEL}], [role="dialog"], [role="menu"], [role="status"]`) === null) onPanel(null)
    }
    const escape = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"]') !== null) return
      bar.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus()
      onPanel(null)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [panel, onPanel])

  return (
    // Panel DOM'da çubuktan sonradır (Tab sırası), görünüşte üstünde.
    <div className="pointer-events-none fixed right-0 bottom-[calc(--spacing(4)+var(--safe-b))] left-(--side) z-(--z-sticky) flex flex-col-reverse items-center gap-2.5 px-4 transition-[left] duration-(--dur-fast) max-md:bottom-[calc(--spacing(2)+var(--safe-b))] max-md:px-2 *:pointer-events-auto print:hidden">
      <div
        ref={bar}
        role="group"
        aria-label={t('editor.settings')}
        data-keep-panel=""
        className="flex gap-0.5 rounded-[1.875rem] border-(length:--bw-1) border-edge bg-[linear-gradient(120deg,var(--c-nav),var(--c-paper)_80%)] p-1.5 shadow-(--shadow-stamp) max-md:w-full max-md:rounded-[1.5rem]"
      >
        {tools.map(({ id, icon, label, name, short, warn }) => (
          <button
            key={id}
            type="button"
            aria-label={name ?? label}
            aria-expanded={panel === id}
            aria-controls={panel === id ? `${uid}-panel` : undefined}
            className={`${TOOL} ${panel === id ? 'bg-ink text-paper hover:bg-ink' : warn === true ? 'text-warn' : ''}`}
            onClick={() => {
              onPanel(panel === id ? null : id)
            }}
          >
            <Icon name={warn === true ? 'alert-triangle' : icon} className="size-5" />
            <span className={`max-w-40 truncate max-md:max-w-full ${short === undefined ? '' : 'max-md:hidden'}`}>{label}</span>
            {short !== undefined && <span className="md:hidden">{short}</span>}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={preview}
          className={`${TOOL} relative md:ml-1.5 md:before:absolute md:before:inset-y-2.5 md:before:-left-1 md:before:border-l-(length:--bw-1) md:before:border-edge`}
          onClick={() => {
            onPreview(!preview)
          }}
        >
          <Icon name="device-tv" className={`size-5 ${preview ? 'text-accent' : ''}`} />
          <span className="max-md:max-w-full max-md:truncate">{t('question.preview')}</span>
        </button>
      </div>
      {panel !== null && (
        <section
          id={`${uid}-panel`}
          aria-label={title}
          data-keep-panel=""
          data-tool-panel=""
          className={`max-h-[min(62dvh,35rem)] max-w-full overflow-y-auto rounded-[1.5rem] border-(length:--bw-1) border-edge card-fade p-4.5 shadow-(--shadow-stamp) ${panel === 'theme' ? 'w-170' : 'w-117.5'} ${panel === initial ? '' : 'pop-up'}`}
        >
          <div className="mb-3 flex items-center gap-3">
            <h2 className="flex-1 text-md font-bold">{title}</h2>
            {extra}
            <button
              type="button"
              className={`${btnIcon} -my-1.5 -mr-2 border-transparent`}
              aria-label={t('common.close')}
              onClick={() => {
                bar.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus()
                onPanel(null)
              }}
            >
              <Icon name="x" />
            </button>
          </div>
          {children}
        </section>
      )}
    </div>
  )
}

interface RowProps {
  icon: IconName
  label: string
  /** Kapalıyken sağda görünen değer. */
  value: string
  open: boolean
  onToggle: () => void
  warn?: boolean
  children: ReactNode
}

/** Medya ve Daha fazla panellerinin satırı: basınca alanı hemen altında açılır. */
export function SettingRow({ icon, label, value, open, onToggle, warn = false, children }: RowProps): JSX.Element {
  const uid = useId()
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? uid : undefined}
        className={`flex min-h-12.5 w-full items-center gap-3 rounded-2 px-3 text-left font-semibold hover:bg-hover ${warn ? 'text-warn' : ''}`}
        onClick={onToggle}
      >
        <Icon name={warn ? 'alert-triangle' : icon} className="size-5" />
        <span className="shrink-0">{label}</span>
        <span className={`ml-auto truncate text-sm font-medium ${warn ? '' : 'text-ink-muted'}`}>{value}</span>
      </button>
      {open && (
        <div id={uid} className="flex flex-col gap-3 px-3 pt-1 pb-4">
          {children}
        </div>
      )}
    </div>
  )
}

/** Az sayıda seçenek: açılır liste yerine yan yana düğmeler. */
export function Choices<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }): JSX.Element {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={v === value}
          className={`${btnSecondary} px-3.5 aria-pressed:border-transparent aria-pressed:bg-ink aria-pressed:text-paper`}
          onClick={() => {
            onChange(v)
          }}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

/** "Sorulara uygula 1–5": açık panelin değerini bir soru aralığına yazar. */
export function RangeApply({ total, from: start, pending, onApply }: { total: number; from: number; pending: boolean; onApply: (first: number, last: number) => void }): JSX.Element {
  const { t } = useTranslation('studio')
  const uid = useId()
  const [from, setFrom] = useState(String(start))
  const [to, setTo] = useState(String(total))
  const [first, last] = [Number(from), Number(to)]
  const valid = Number.isInteger(first) && Number.isInteger(last) && first >= 1 && first <= last && last <= total
  const field = (id: string, label: string, value: string, onChange: (v: string) => void): JSX.Element => (
    <input
      id={`${uid}-${id}`}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      aria-label={label}
      aria-invalid={!valid}
      aria-describedby={valid ? undefined : `${uid}-msg`}
      className="h-11 w-15 rounded-1 border-(length:--bw-1) border-field-edge bg-field text-center aria-[invalid=true]:border-bad"
      value={value}
      onChange={(e) => {
        onChange(e.target.value)
      }}
    />
  )
  return (
    <div role="group" aria-label={t('range.title')} className="mt-4 border-t-(length:--bw-1) border-edge pt-3.5">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 text-sm font-semibold">{t('range.title')}</span>
        {field('from', t('range.from'), from, setFrom)}
        <span aria-hidden="true">–</span>
        {field('to', t('range.to'), to, setTo)}
        <button
          type="button"
          className={btnSecondary}
          disabled={!valid || pending}
          onClick={() => {
            onApply(first, last)
          }}
        >
          {t('range.apply')}
        </button>
      </div>
      {!valid && (
        <p id={`${uid}-msg`} className={`${errorCls} mt-2`}>
          {t('range.error', { total })}
        </p>
      )}
    </div>
  )
}
