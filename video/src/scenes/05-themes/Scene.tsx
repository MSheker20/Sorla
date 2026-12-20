import {interpolate, useCurrentFrame} from 'remotion';
import {C, F} from '../../theme';
import {Chip, LogoMark, Pop, Split} from '../../ui';
import type {BaseText} from '../types';

export type ThemesText = BaseText & {eyebrow: string; title: string; sub: string; sample: string; themes: string[]; soundLabel: string};

const PALETTES = [
  {bg: C.paper, ink: C.ink, accent: C.accent, font: F.sans},
  {bg: 'oklch(0.19 0.018 85)', ink: 'oklch(0.94 0.015 85)', accent: 'oklch(0.72 0.17 45)', font: F.logo},
  {bg: 'oklch(0.93 0.045 165)', ink: 'oklch(0.22 0.03 170)', accent: 'oklch(0.5 0.15 167)', font: F.mono},
];
const STEP = 42;

export const Themes = ({t}: {t: ThemesText}) => {
  const frame = useCurrentFrame();
  const k = Math.min(PALETTES.length - 1, Math.max(0, Math.floor((frame - 10) / STEP)));
  const p = PALETTES[k];
  const swap = interpolate((frame - 10) % STEP, [0, 8], [0.92, 1], {extrapolateRight: 'clamp'});
  return (
    <Split eyebrow={t.eyebrow} title={t.title} sub={t.sub}>
      <div style={{display: 'flex', flexDirection: 'column', gap: 40, alignItems: 'center'}}>
        <Pop delay={4}>
          <div style={{width: 860, height: 484, borderRadius: 16, border: `3px solid ${C.ink}`, boxShadow: `10px 10px 0 0 ${C.ink}`, background: p.bg, color: p.ink, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 28, transform: `scale(${swap})`}}>
            <LogoMark size={110} />
            <div style={{fontFamily: p.font, fontWeight: 700, fontSize: 76, letterSpacing: '-0.02em'}}>{t.sample}</div>
            <div style={{width: 260, height: 14, borderRadius: 7, background: p.accent}} />
          </div>
        </Pop>
        <div style={{display: 'flex', gap: 18, alignItems: 'center'}}>
          {t.themes.map((name, i) => (
            <Chip key={name} accent={i === k}>{name}</Chip>
          ))}
          <div style={{width: 24}} />
          <Equalizer label={t.soundLabel} />
        </div>
      </div>
    </Split>
  );
};

const Equalizer = ({label}: {label: string}) => {
  const frame = useCurrentFrame();
  return (
    <div style={{display: 'flex', alignItems: 'flex-end', gap: 6, height: 56}}>
      {[0, 1, 2, 3, 4].map((b) => (
        <div key={b} style={{width: 10, borderRadius: 5, background: C.accent, height: 14 + Math.abs(Math.sin(frame * 0.25 + b * 1.3)) * 42}} />
      ))}
      <span style={{fontFamily: F.sans, fontWeight: 700, fontSize: 30, color: C.ink, marginLeft: 12, alignSelf: 'center'}}>{label}</span>
    </div>
  );
};
