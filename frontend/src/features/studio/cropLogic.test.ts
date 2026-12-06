import { describe, expect, it } from 'vitest'

import { aspectRatio, cropRect, outputSize, pan } from './cropLogic'

describe('cropLogic', () => {
  it('daire her zaman 1:1', () => {
    expect(aspectRatio('circle', '16:9')).toBe(1)
    expect(aspectRatio('rounded', '16:9')).toBeCloseTo(16 / 9)
  })

  it('yakınlaştırma 1 iken oranı koruyan en büyük alanı ortadan alır', () => {
    expect(cropRect(400, 200, 1, { zoom: 1, cx: 0.5, cy: 0.5 })).toEqual({ x: 100, y: 0, w: 200, h: 200 })
    expect(cropRect(200, 400, 16 / 9, { zoom: 1, cx: 0.5, cy: 0.5 })).toEqual({ x: 0, y: 143.75, w: 200, h: 112.5 })
  })

  it('alan görselin dışına taşmaz; merkez kıyıya kıstırılır', () => {
    const r = cropRect(400, 200, 1, { zoom: 2, cx: 0, cy: 1 })
    expect(r).toEqual({ x: 0, y: 100, w: 100, h: 100 })
    const p = pan(400, 200, 1, { zoom: 2, cx: 0.5, cy: 0.5 }, -10_000, 0)
    expect(cropRect(400, 200, 1, p).x).toBe(0)
  })

  it('çıktı büyütmez ve uzun kenar sınırlanır', () => {
    expect(outputSize({ x: 0, y: 0, w: 300, h: 200 })).toEqual({ w: 300, h: 200 })
    expect(outputSize({ x: 0, y: 0, w: 4000, h: 2000 }, 1600)).toEqual({ w: 1600, h: 800 })
  })
})
