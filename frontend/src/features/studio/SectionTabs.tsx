import { useId, type JSX, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'

import { btnSecondary } from './ui'

export interface SectionTab {
  id: string
  label: string
  /** Sekmede düzeltilecek alan var: işaretin okunur karşılığı. */
  error?: string | undefined
  content: ReactNode
}

/**
 * Uzun düzenleme sayfalarını alt menülere böler (WAI-ARIA sekmeleri, ←/→/Home/End).
 * Seçili sekme `?bolum=` parametresindedir: yenilemede ve paylaşılan bağlantıda korunur.
 */
export function SectionTabs({ tabs, label }: { tabs: readonly SectionTab[]; label: string }): JSX.Element {
  const uid = useId()
  const [params, setParams] = useSearchParams()
  const first = tabs[0]?.id ?? ''
  const current = tabs.some((tab) => tab.id === params.get('bolum')) ? (params.get('bolum') ?? first) : first
  const select = (id: string): void => {
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        if (id === first) next.delete('bolum')
        else next.set('bolum', id)
        return next
      },
      { replace: true },
    )
  }
  const active = tabs.find((tab) => tab.id === current)
  return (
    <div className="flex flex-col gap-5">
      <div role="tablist" aria-label={label} className="flex flex-wrap gap-2">
        {tabs.map((tab, i) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${uid}-tab-${tab.id}`}
            aria-selected={tab.id === current}
            aria-controls={`${uid}-panel`}
            tabIndex={tab.id === current ? 0 : -1}
            className={`${btnSecondary} ${tab.id === current ? 'border-transparent! bg-ink! text-paper!' : ''} max-sm:px-3`}
            onClick={() => {
              select(tab.id)
            }}
            onKeyDown={(e) => {
              const n = tabs.length
              const to = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
              const next = tabs[to]
              if (next === undefined) return
              e.preventDefault()
              select(next.id)
              document.getElementById(`${uid}-tab-${next.id}`)?.focus()
            }}
          >
            {tab.label}
            {tab.error !== undefined && (
              <>
                <span aria-hidden="true">!</span>
                <span className="sr-only">({tab.error})</span>
              </>
            )}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${uid}-panel`} aria-labelledby={`${uid}-tab-${current}`} tabIndex={0} className="flex flex-col gap-6">
        {active?.content}
      </div>
    </div>
  )
}
