import '@testing-library/jest-dom/vitest'

import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'

import { loadNamespaces } from '@/i18n'
import { CURRENT, LAST_SEEN_KEY } from '@/lib/changelog'

// Tembel ad alanları bir kez yüklenir; testlerdeki her `createI18n()` örneği bunları alır.
await loadNamespaces(['studio', 'host', 'display'])

// "Neler yeni" penceresi stüdyo testlerinin üstüne açılmasın; kendi testi anahtarı siler.
beforeEach(() => {
  localStorage.setItem(LAST_SEEN_KEY, CURRENT.version)
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})
