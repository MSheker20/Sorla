import {loadFont} from '@remotion/fonts';
import {staticFile} from 'remotion';
import {teamHue} from '../../frontend/src/components/team/hues';

/** Sorla tokenları (frontend/src/index.css, açık "Kâğıt" tema). Videoda sabit renk yalnız burada yazılır. */
export const C = {
  paper: 'oklch(0.955 0.018 85)',
  paper2: 'oklch(0.92 0.022 85)',
  ink: 'oklch(0.2 0.012 70)',
  muted: 'oklch(0.45 0.02 75)',
  line: 'oklch(0.78 0.02 85)',
  accent: 'oklch(0.55 0.19 38)',
  ok: 'oklch(0.46 0.13 155)',
} as const;

/** Şık kimliği A–F (DESIGN §3.1.5). */
const OPT_HUES = [240, 48, 167, 335, 268, 76];
export const optColor = (i: number) => `oklch(0.5 0.15 ${OPT_HUES[i % OPT_HUES.length]})`;
export const teamColor = (i: number) => `oklch(${i % 2 === 0 ? 0.58 : 0.46} 0.15 ${teamHue(i % 20)})`;

export const F = {
  sans: 'Archivo',
  logo: 'Fredoka',
  mono: 'Plex Mono',
} as const;

export const stamp = (size = 8) => ({
  background: C.paper,
  border: `3px solid ${C.ink}`,
  borderRadius: 12,
  boxShadow: `${size}px ${size}px 0 0 ${C.ink}`,
});

const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

// loadFont render'ı font inene kadar bekletir (delayRender).
for (const [family, file, range, weight] of [
  [F.sans, 'archivo-latin-wght-normal.woff2', LATIN, '100 900'],
  [F.sans, 'archivo-latin-ext-wght-normal.woff2', LATIN_EXT, '100 900'],
  [F.logo, 'fredoka-latin-700-normal.woff2', LATIN, '700'],
  [F.mono, 'ibm-plex-mono-latin-500-normal.woff2', LATIN, '500'],
  [F.mono, 'ibm-plex-mono-latin-ext-500-normal.woff2', LATIN_EXT, '500'],
] as const) {
  loadFont({family, url: staticFile(`fonts/${file}`), unicodeRange: range, weight});
}
