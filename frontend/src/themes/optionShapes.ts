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
  cyberpunk: [
    'M14.5 1 3 13.5h7L8 23 21 9.5h-7.5Z', // şimşek
    'M12 1 2.5 6.5v11L12 23l9.5-5.5v-11ZM12 6.5l4.7 2.7v5.6L12 17.5l-4.7-2.7V9.2Z', // altıgen halka
    'M12 4.5a7.5 7.5 0 1 0 .01 0ZM12 8a4 4 0 1 1-.01 0ZM10.5 0v5.5h3V0ZM10.5 18.5V24h3v-5.5ZM0 10.5v3h5.5v-3ZM18.5 10.5v3H24v-3Z', // nişangâh
    'M2 2h14l6 6v14H8l-6-6Z', // köşesi kesik kare
    'M2 12 12 2l10 10h-5.5L12 7.5 7.5 12ZM2 21l10-10 10 10h-5.5L12 16.5 7.5 21Z', // çift ok
    'M3 2h18L14 12l7 10H3l7-10Z', // kum saati
  ],
  arcade: [
    'M2 2h6v2h-6ZM16 2h6v2h-6ZM0 4h10v2h-10ZM14 4h10v2h-10ZM0 6h24v2h-24ZM0 8h24v2h-24ZM0 10h24v2h-24ZM2 12h20v2h-20ZM4 14h16v2h-16ZM6 16h12v2h-12ZM8 18h8v2h-8ZM10 20h4v2h-4Z', // kalp
    'M6 2h12v2h-12ZM4 4h16v2h-16ZM2 6h20v2h-20ZM0 8h24v2h-24ZM10 10h4v2h-4ZM2 12h8v2h-8ZM14 12h8v2h-8ZM4 14h6v2h-6ZM14 14h6v2h-6ZM6 16h4v2h-4ZM14 16h4v2h-4ZM8 18h2v2h-2ZM14 18h2v2h-2ZM10 20h4v2h-4Z', // elmas taşı
    'M6 0h12v2h-12ZM4 2h16v2h-16ZM2 4h8v2h-8ZM14 4h8v2h-8ZM0 6h8v2h-8ZM16 6h8v2h-8ZM0 8h6v2h-6ZM10 8h4v2h-4ZM18 8h6v2h-6ZM0 10h6v2h-6ZM10 10h12v2h-12ZM0 12h6v2h-6ZM10 12h12v2h-12ZM0 14h6v2h-6ZM10 14h4v2h-4ZM18 14h6v2h-6ZM0 16h8v2h-8ZM16 16h8v2h-8ZM2 18h8v2h-8ZM14 18h8v2h-8ZM4 20h16v2h-16ZM6 22h12v2h-12Z', // jeton
    'M0 2h2v2h-2ZM10 2h4v2h-4ZM22 2h2v2h-2ZM0 4h2v2h-2ZM10 4h4v2h-4ZM22 4h2v2h-2ZM0 6h4v2h-4ZM8 6h8v2h-8ZM20 6h4v2h-4ZM0 8h4v2h-4ZM8 8h8v2h-8ZM20 8h4v2h-4ZM0 10h24v2h-24ZM0 12h24v2h-24ZM0 14h24v2h-24ZM0 16h24v2h-24ZM0 20h24v2h-24ZM0 22h24v2h-24Z', // taç
    'M6 0h12v2h-12ZM2 2h20v2h-20ZM2 4h20v2h-20ZM0 6h24v2h-24ZM0 8h4v2h-4ZM8 8h8v2h-8ZM20 8h4v2h-4ZM0 10h4v2h-4ZM8 10h8v2h-8ZM20 10h4v2h-4ZM0 12h24v2h-24ZM0 14h24v2h-24ZM0 16h24v2h-24ZM0 18h24v2h-24ZM0 20h4v2h-4ZM6 20h6v2h-6ZM14 20h6v2h-6ZM22 20h2v2h-2ZM0 22h2v2h-2ZM8 22h2v2h-2ZM16 22h2v2h-2ZM22 22h2v2h-2Z', // hayalet
    'M8 0h8v2h-8ZM8 2h8v2h-8ZM8 4h2v2h-2ZM14 4h2v2h-2ZM8 6h8v2h-8ZM0 8h24v2h-24ZM0 10h4v2h-4ZM6 10h4v2h-4ZM14 10h4v2h-4ZM20 10h4v2h-4ZM0 12h4v2h-4ZM6 12h4v2h-4ZM14 12h4v2h-4ZM20 12h4v2h-4ZM0 14h24v2h-24ZM8 16h8v2h-8ZM8 18h2v2h-2ZM14 18h2v2h-2ZM8 20h8v2h-8ZM8 22h8v2h-8Z', // yön tuşu
  ],
  studio: [
    'M12 1a4.5 4.5 0 0 1 4.5 4.5v6a4.5 4.5 0 0 1-9 0v-6A4.5 4.5 0 0 1 12 1ZM3.5 11H6a6 6 0 0 0 12 0h2.5a8.5 8.5 0 0 1-7.2 8.4V21H17v2H7v-2h3.7v-1.6A8.5 8.5 0 0 1 3.5 11Z', // mikrofon
    'M1 6h14v4.5L23 6v12l-8-4.5V18H1Z', // kamera
    'M1 5h22v4.5a2.5 2.5 0 0 0 0 5V19H1v-4.5a2.5 2.5 0 0 0 0-5Z', // bilet
    'M8 2l13-1v15.5a4 3.5 0 1 1-3-3.4V6L11 6.6v12.9a4 3.5 0 1 1-3-3.4Z', // nota
    'M2 10h20v12H2ZM1.5 5.5 20.6 1l1 4L2.5 9.5Z', // klaket
    'M8 1h8l1.5 8h-11ZM5.5 10.5h13L23 23H1Z', // spot
  ],
  space: [
    'M12 5a7 7 0 0 1 6.6 4.7c3.3.4 5.4 1.3 5.4 2.6 0 1.800-4.200 3.200-6.500 3.700A7 7 0 0 1 6.500 16C4.200 15.500 0 14.100 0 12.300 0 11 2.100 10.100 5.400 9.700A7 7 0 0 1 12 5Z', // halkalı gezegen
    'M12 0c4 3 5.500 7 5.500 11v5l4 4v3l-6-2h-7l-6 2v-3l4-4v-5C6.500 7 8 3 12 0Z', // roket
    'M15.500 1.500A11 11 0 1 0 22.500 16 9 9 0 0 1 15.500 1.500Z', // hilal
    'M12 0c1 7.500 4.500 11 12 12-7.500 1-11 4.500-12 12-1-7.500-4.500-11-12-12 7.500-1 11-4.500 12-12Z', // dört uçlu yıldız
    'M16.500 10a6.500 6.500 0 1 1-6.300 5L1 1l13 9.500a6.500 6.500 0 0 1 2.500-.5Z', // kuyruklu yıldız
    'M12 4a6 6 0 0 1 6 5.500c3.500.6 6 1.900 6 3.500 0 2.200-5.400 4-12 4S0 15.200 0 13c0-1.600 2.500-2.900 6-3.500A6 6 0 0 1 12 4ZM5 18.500h3L6 22H3ZM16 18.500h3l2 3.500h-3Z', // uçan daire
  ],
}

/** Şıkların çizildiği stil. Ekran kökleri oyunun temasından verir; verilmeyen yerde (soru editörü) Sorla şekilleri. */
export const OptionStyleContext = createContext<unknown>('stamp')

export function shapesOf(style: unknown): Shapes {
  return (isThemeStyle(style) ? OPTION_SHAPES[style] : undefined) ?? OPTION_SHAPES.stamp
}
