import {interpolate, useCurrentFrame} from 'remotion';
import {C, F, optColor, stamp} from '../../theme';
import {Pop, Split, useEnter} from '../../ui';
import type {BaseText} from '../types';

export type ThisOrThatText = BaseText & {eyebrow: string; title: string; a: string; b: string; votes: string; champion: string};

const FINAL = [14, 6];
const WIN_AT = 110;

const Entry = ({side, name, votes, label, winner, delay}: {side: 0 | 1; name: string; votes: number; label: string; winner: boolean; delay: number}) => {
  const frame = useCurrentFrame();
  const shown = Math.round(interpolate(frame, [40, 100], [0, votes], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}));
  const won = frame >= WIN_AT;
  return (
    <Pop delay={delay}>
      <div style={{...stamp(), width: 380, padding: 28, display: 'flex', flexDirection: 'column', gap: 24, opacity: won && !winner ? 0.4 : 1}}>
        <div style={{height: 220, borderRadius: 10, background: optColor(side), border: `3px solid ${C.ink}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: F.sans, fontWeight: 900, fontSize: 120, color: C.paper}}>{'AB'[side]}</div>
        <div style={{fontFamily: F.sans, fontWeight: 800, fontSize: 54, color: C.ink}}>{name}</div>
        <div style={{height: 26, borderRadius: 13, background: C.paper2, border: `2px solid ${C.ink}`, overflow: 'hidden'}}>
          <div style={{height: '100%', width: `${(shown / 20) * 100}%`, background: optColor(side)}} />
        </div>
        <div style={{fontFamily: F.mono, fontSize: 28, color: C.muted}}>{shown} {label}</div>
      </div>
    </Pop>
  );
};

export const ThisOrThat = ({t}: {t: ThisOrThatText}) => {
  const stampIn = useEnter(WIN_AT, 10);
  return (
    <Split eyebrow={t.eyebrow} title={t.title}>
      <div style={{position: 'relative', display: 'flex', alignItems: 'center', gap: 40}}>
        <Entry side={0} name={t.a} votes={FINAL[0]} label={t.votes} winner delay={6} />
        <div style={{fontFamily: F.sans, fontWeight: 900, fontSize: 64, color: C.accent}}>vs</div>
        <Entry side={1} name={t.b} votes={FINAL[1]} label={t.votes} winner={false} delay={12} />
        <div style={{position: 'absolute', left: 60, top: -40, opacity: stampIn, transform: `rotate(-8deg) scale(${interpolate(stampIn, [0, 1], [2, 1])})`, background: C.accent, color: C.paper, border: `4px solid ${C.ink}`, borderRadius: 12, padding: '14px 36px', fontFamily: F.sans, fontWeight: 900, fontSize: 52, textTransform: 'uppercase', boxShadow: `6px 6px 0 0 ${C.ink}`}}>
          {t.champion}
        </div>
      </div>
    </Split>
  );
};
