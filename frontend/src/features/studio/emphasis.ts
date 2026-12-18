import type { KeyboardEvent } from 'react'

import { toggleEmphasis, type Emphasis } from '@/lib/richText'

type Field = HTMLInputElement | HTMLTextAreaElement

export function applyEmphasis(el: Field, kind: Emphasis, onChange: (value: string) => void): void {
  const next = toggleEmphasis(el.value, el.selectionStart ?? 0, el.selectionEnd ?? 0, kind)
  if (next.value === el.value) return
  onChange(next.value)
  // Denetimli alan yeni değeri çizdikten sonra seçim aynı kelimelere döner.
  requestAnimationFrame(() => {
    el.focus()
    el.setSelectionRange(next.start, next.end)
  })
}

/** Ctrl/⌘+B ve Ctrl/⌘+I: seçili kelimeleri kalın/italik yapar. */
export function emphasisKeys(e: KeyboardEvent<Field>, onChange: (value: string) => void): void {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
  const kind = e.key.toLowerCase() === 'b' ? 'bold' : e.key.toLowerCase() === 'i' ? 'italic' : null
  if (kind === null) return
  e.preventDefault()
  applyEmphasis(e.currentTarget, kind, onChange)
}
