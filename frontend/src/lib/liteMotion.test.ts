import { afterEach, expect, it } from 'vitest'

import { detectLiteMotion } from './liteMotion'

afterEach(() => {
  Reflect.deleteProperty(navigator, 'deviceMemory')
  delete document.documentElement.dataset.motion
})

it.each([
  [2, 'lite'],
  [4, undefined],
  [undefined, undefined], // Safari ve Firefox belleği bildirmez
])('bellek %s GB ise data-motion %s', (memory, expected) => {
  if (memory !== undefined) Object.defineProperty(navigator, 'deviceMemory', { value: memory, configurable: true })
  detectLiteMotion()
  expect(document.documentElement.dataset.motion).toBe(expected)
})
