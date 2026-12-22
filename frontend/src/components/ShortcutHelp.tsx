import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from './Dialog'
import { SHORTCUT_GROUPS, type ShortcutContext } from './shortcutMap'

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]') !== null
}

export interface CurrentShortcut {
  keys: string[]
  label: string
}

interface ShortcutHelpProps {
  context: ShortcutContext
  /** Verilirse yalnız şu an çalışan tuşlar en üstte açık durur, tam harita katlı gelir. */
  current?: readonly CurrentShortcut[]
  /** Verilirse pencereyi açan görünür `?` düğmesi de çizilir. */
  triggerClassName?: string
}

/** `?` ile açılan kısayol haritası; `context` bölümü üstte açık, diğerleri katlı (DESIGN §5.5). */
export function ShortcutHelp({ context, current, triggerClassName }: ShortcutHelpProps): JSX.Element | null {
  const { t: typedT } = useTranslation('common')
  // Anahtarlar harita verisinden gelir (dinamik); tipli kaynak dizisi bunu kabul etmez.
  const t = typedT as unknown as (key: string) => string
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return
      e.preventDefault()
      setOpen((v) => !v)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [])

  const trigger =
    triggerClassName === undefined ? null : (
      <button
        type="button"
        className={triggerClassName}
        aria-label={t('shortcuts.title')}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true)
        }}
      >
        ?
      </button>
    )
  if (!open) return trigger
  const groups = [...SHORTCUT_GROUPS].sort((a, b) => Number(b.id === context) - Number(a.id === context))
  const keyLabel = (k: string): string => (k.startsWith('@') ? t(`shortcuts.keys.${k.slice(1)}`) : k)
  const rows = (list: readonly { keys: readonly string[]; text: string }[]): JSX.Element => (
    <dl className="mt-2 grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-2">
      {list.map((r) => (
        <div key={r.text} className="contents">
          <dt className="flex flex-wrap gap-1">
            {r.keys.map((k) => (
              <kbd key={k} className="rounded-1 border-(length:--bw-1) border-edge px-1 font-mono text-sm">
                {keyLabel(k)}
              </kbd>
            ))}
          </dt>
          <dd className="text-sm">{r.text}</dd>
        </div>
      ))}
    </dl>
  )
  return (
    <>
    {trigger}
    <Dialog
      title={t('shortcuts.title')}
      onClose={() => {
        setOpen(false)
      }}
      className="max-w-2xl"
    >
      {current !== undefined && (
        <section aria-label={t('shortcuts.current')}>
          <h3 className="text-md font-bold">{t('shortcuts.current')}</h3>
          {rows(current.map((r) => ({ keys: r.keys, text: r.label })))}
        </section>
      )}
      {groups.map((g) => (
        <details key={g.id} open={current === undefined && (g.id === context || g.id === 'global')}>
          <summary className="min-h-11 cursor-pointer text-sm font-bold uppercase tracking-wide text-ink-muted">
            {t(`shortcuts.group.${g.id}`)}
          </summary>
          {rows(g.rows.map((r) => ({ keys: r.keys, text: t(`shortcuts.rows.${r.id}`) })))}
        </details>
      ))}
      <button
        type="button"
        className="inline-flex min-h-11 items-center justify-center self-end rounded-1 border-(length:--bw-1) border-edge px-4 text-sm font-semibold hover:bg-hover"
        onClick={() => {
          setOpen(false)
        }}
      >
        {t('shortcuts.close')}
      </button>
    </Dialog>
    </>
  )
}
