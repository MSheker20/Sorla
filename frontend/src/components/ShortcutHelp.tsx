import { useEffect, useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from './Dialog'
import { SHORTCUT_GROUPS, type ShortcutContext } from './shortcutMap'

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]') !== null
}

/** `?` ile açılan kısayol haritası; `context` bölümü üstte açık, diğerleri katlı (DESIGN §5.5). */
export function ShortcutHelp({ context }: { context: ShortcutContext }): JSX.Element | null {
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

  if (!open) return null
  const groups = [...SHORTCUT_GROUPS].sort((a, b) => Number(b.id === context) - Number(a.id === context))
  const keyLabel = (k: string): string => (k.startsWith('@') ? t(`shortcuts.keys.${k.slice(1)}`) : k)
  return (
    <Dialog
      title={t('shortcuts.title')}
      onClose={() => {
        setOpen(false)
      }}
      className="max-w-2xl"
    >
      {groups.map((g) => (
        <details key={g.id} open={g.id === context || g.id === 'global'}>
          <summary className="min-h-11 cursor-pointer text-sm font-bold uppercase tracking-wide text-ink-muted">
            {t(`shortcuts.group.${g.id}`)}
          </summary>
          <dl className="mt-2 grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-2">
            {g.rows.map((r) => (
              <div key={r.id} className="contents">
                <dt className="flex flex-wrap gap-1">
                  {r.keys.map((k) => (
                    <kbd key={k} className="rounded-1 border-(length:--bw-1) border-ink px-1 font-mono text-sm">
                      {keyLabel(k)}
                    </kbd>
                  ))}
                </dt>
                <dd className="text-sm">{t(`shortcuts.rows.${r.id}`)}</dd>
              </div>
            ))}
          </dl>
        </details>
      ))}
      <button
        type="button"
        className="inline-flex min-h-11 items-center justify-center self-end rounded-1 border-(length:--bw-1) border-ink px-4 text-sm font-semibold hover:bg-paper-2"
        onClick={() => {
          setOpen(false)
        }}
      >
        {t('shortcuts.close')}
      </button>
    </Dialog>
  )
}
