import { createContext } from 'react'

import { isThemeStyle, type ThemeStyle } from '.'

type Shapes = readonly [string, string, string, string, string, string]

/** Stil başına A–F şekilleri, 24×24 (DESIGN §3.1.5). Bir stilin altı şekli siluetten ayırt edilir; renkler options.css'te. */
export const OPTION_SHAPES: Partial<Record<ThemeStyle, Shapes>> & { stamp: Shapes } = {
  stamp: [
    'M12 3 L22 20 H2 Z', // ▲
    'M12 2 L22 12 L12 22 L2 12 Z', // ◆
    'M12 2 a10 10 0 1 0 0.01 0 Z', // ●
    'M3 3 H21 V21 H3 Z', // ■
    'M12 2 L14.9 8.6 L22 9.3 L16.6 14 L18.2 21 L12 17.3 L5.8 21 L7.4 14 L2 9.3 L9.1 8.6 Z', // ★
    'M9 2 H15 V9 H22 V15 H15 V22 H9 V15 H2 V9 H9 Z', // ✚
  ],
  minimal: [
    'M1 17a11 11 0 0 1 22 0Z', // yarım daire
    'M8 2h8v20H8Z', // dik çubuk
    'M12 2a10 10 0 1 0 .01 0ZM12 7.5a4.5 4.5 0 1 1-.01 0Z', // halka
    'M3 3h18A18 18 0 0 1 3 21Z', // çeyrek daire
    'M3 2h9l9 10-9 10H3l9-10Z', // ok ucu
    'M2 4h20v6H2ZM2 14h20v6H2Z', // iki şerit
  ],
  chalk: [
    'M12 7c-1-3 1-5 4-6 0 3-1 5-3 5.6 2-1 8-.6 8 5.9 0 5-3.5 9.5-6.5 9.5-1 0-1.5-.5-2.5-.5s-1.5.5-2.5.5C6.5 22 3 17.5 3 12.5 3 6 9 5.5 12 7Z', // elma
    'M2 22l1.5-6.5L15 4l5 5L8.5 20.5ZM16.2 2.8l1.6-1.6c.6-.6 1.4-.6 2 0l3 3c.6.6.6 1.4 0 2l-1.6 1.6Z', // kalem
    'M1 4c4-1.5 8-1 10.3 1v16C9 19 5 18.5 1 20ZM23 4c-4-1.5-8-1-10.3 1v16C15 19 19 18.5 23 20Z', // kitap
    'M12 1.5a2 2 0 0 1 2 2c3.5 1 5 4 5 7.5 0 4 1 5.5 3 7.5H2c2-2 3-3.5 3-7.5 0-3.5 1.5-6.5 5-7.5a2 2 0 0 1 2-2ZM9 20h6a3 3 0 0 1-6 0Z', // zil
    'M12 1a8 8 0 0 1 5 14.2c-.8.7-1 1.3-1 2.3H8c0-1-.2-1.6-1-2.3A8 8 0 0 1 12 1ZM8 19h8v1.5H8ZM9.5 21.5h5a2.5 2 0 0 1-5 0Z', // ampul
    'M12 1.5c.8 0 2 5.5 2.7 6.3.8.7 7.3.7 7.8 1.7.4 1-5 4-5.3 5-.3 1.1 2 6.6 1.2 7.2-.9.6-5.4-3-6.4-3s-5.5 3.6-6.4 3c-.8-.6 1.5-6.1 1.2-7.2-.3-1-5.7-4-5.3-5 .5-1 7-1 7.8-1.7C10 7 11.2 1.5 12 1.5Z', // yıldız
  ],
}

/** Şıkların çizildiği stil. Ekran kökleri oyunun temasından verir; verilmeyen yerde (soru editörü) Sorla şekilleri. */
export const OptionStyleContext = createContext<unknown>('stamp')

export function shapesOf(style: unknown): Shapes {
  return (isThemeStyle(style) ? OPTION_SHAPES[style] : undefined) ?? OPTION_SHAPES.stamp
}
