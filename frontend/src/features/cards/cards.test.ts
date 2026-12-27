import { describe, expect, it } from 'vitest'

import { CARD_MM, cardFileName, chunk, PAGE_MM, sheetLayout, type JoinCard } from './cardsLogic'
import { imagePdf } from './imagePdf'

const card = (over: Partial<JoinCard> = {}): JoinCard => ({ id: 't', number: 3, name: 'Iğdır Şahinleri', color: 'team-1', shape: 'circle', fill: 'solid', joinCode: 'abcd2345', ...over })

describe('kart düzeni', () => {
  it('iki düzen de A4 içinde kalır ve kenarda en az 10 mm bırakır', () => {
    for (const perPage of [8, 2] as const) {
      const { columns, scale } = sheetLayout(perPage)
      expect(CARD_MM.w * scale * columns).toBeLessThanOrEqual(PAGE_MM.w - 20)
      expect(CARD_MM.h * scale * (perPage / columns)).toBeLessThanOrEqual(PAGE_MM.h - 20)
    }
  })

  it('kartları sayfalara böler', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(chunk([], 8)).toEqual([])
  })

  it('dosya adı sıra numarası taşır; harfsiz ad yalnız numaradır', () => {
    expect(cardFileName(card())).toMatch(/^sorla-03-.*şahinleri\.png$/)
    expect(cardFileName(card({ name: '★★' }))).toBe('sorla-03.png')
  })
})

describe('imagePdf', () => {
  it('xref konumları nesnelerin gerçek yerini gösterir', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0x80, 0xff, 0xd9])
    const img = { jpeg, width: 10, height: 5, x: 10, y: 20, w: 95, h: 67 }
    const bytes = new Uint8Array(await imagePdf([[img, img], [img]], PAGE_MM).arrayBuffer())
    const pdf = Array.from(bytes, (b) => String.fromCharCode(b)).join('')
    const start = Number(/startxref\n(\d+)/.exec(pdf)?.[1])
    expect(pdf.slice(start, start + 4)).toBe('xref')
    const offsets = [...pdf.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]))
    // Katalog, sayfa ağacı, 2 sayfa, 2 içerik, 3 görsel.
    expect(offsets).toHaveLength(9)
    offsets.forEach((o, i) => { expect(pdf.slice(o).startsWith(`${String(i + 1)} 0 obj\n`)).toBe(true) })
    expect(pdf).toContain('/MediaBox [0 0 595.276 841.890]')
  })
})
