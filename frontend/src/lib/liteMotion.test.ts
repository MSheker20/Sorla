import { expect, it } from 'vitest'

import { isSlow } from './liteMotion'

it('hafif mod ortanca kareye bakar: tek uzun kare yetmez, sürekli 30 fps yeter', () => {
  const smooth = Array.from({ length: 90 }, () => 16.7)
  expect(isSlow([...smooth, 400, 250])).toBe(false)
  expect(isSlow(smooth.map(() => 33.3))).toBe(true)
  expect(isSlow([])).toBe(false)
})
