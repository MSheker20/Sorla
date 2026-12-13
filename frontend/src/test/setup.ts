import '@testing-library/jest-dom/vitest'

import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'

import { loadStudioNamespace } from '@/i18n'
import { CURRENT, LAST_SEEN_KEY } from '@/lib/changelog'

await loadStudioNamespace()

// "Neler yeni" penceresi stüdyo testlerinin üstüne açılmasın; kendi testi anahtarı siler.
beforeEach(() => {
  localStorage.setItem(LAST_SEEN_KEY, CURRENT.version)
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})
