import {interpolate, useCurrentFrame} from 'remotion';
import {C, F, stamp} from '../../theme';
import {Chip, OptionKey, Pop, Split, useEnter} from '../../ui';
import type {BaseText} from '../types';

export type HostText = BaseText & {eyebrow: string; title: string; sub: string; reveal: string; paired: string; answers: string};

const PRESS = 100;
const CORRECT = 1;

export const Host = ({t}: {t: HostText}) => {
  const frame = useCurrentFrame();
  const left = interpolate(frame, [10, PRESS], [1, 0.05], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const revealed = frame >= PRESS;
  const press = frame >= PRESS - 4 && frame < PRESS + 4;
  const check = useEnter(PRESS, 12);
  const R = 70;
  return (
    <Split eyebrow={t.eyebrow} title={t.title} sub={t.sub}>
      <div style={{display: 'flex', alignItems: 'center', gap: 56}}>
        <Pop delay={4}>
          <div style={{...stamp(), width: 560, padding: 32, display: 'flex', flexDirection: 'column', gap: 22}}>
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
              <div style={{fontFamily: F.mono, fontSize: 24, color: C.muted}}>{t.answers}</div>
              <svg width={2 * R + 12} height={2 * R + 12}>
                <circle cx={R + 6} cy={R + 6} r={R} stroke={C.line} strokeWidth={10} fill="none" />
                <circle cx={R + 6} cy={R + 6} r={R} stroke={C.accent} strokeWidth={10} fill="none" strokeDasharray={2 * Math.PI * R} strokeDashoffset={2 * Math.PI * R * (1 - left)} transform={`rotate(-90 ${R + 6} ${R + 6})`} strokeLinecap="round" />
                <text x={R + 6} y={R + 22} textAnchor="middle" fontFamily={F.sans} fontWeight={800} fontSize={48} fill={C.ink}>{Math.ceil(left * 20)}</text>
              </svg>
            </div>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} style={{position: 'relative', opacity: revealed && i !== CORRECT ? 0.35 : 1}}>
                <OptionKey i={i} size={72} style={{width: '100%', outline: revealed && i === CORRECT ? `6px solid ${C.ok}` : undefined, outlineOffset: 4}} />
                {i === CORRECT ? <div style={{position: 'absolute', right: 20, top: 12, fontSize: 44, color: C.paper, fontWeight: 900, fontFamily: F.sans, transform: `scale(${check})`}}>✓</div> : null}
              </div>
            ))}
          </div>
        </Pop>
        <Pop delay={14}>
          <div style={{width: 300, height: 560, borderRadius: 44, border: `4px solid ${C.ink}`, background: C.paper2, boxShadow: `8px 8px 0 0 ${C.ink}`, padding: 28, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'center'}}>
            <Chip style={{fontSize: 22, padding: '8px 18px'}}>{t.paired}</Chip>
            <div style={{width: '100%', height: 200, borderRadius: 16, border: `3px solid ${C.ink}`, background: revealed ? C.ok : C.accent, color: C.paper, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', fontFamily: F.sans, fontWeight: 800, fontSize: 40, padding: 16, boxShadow: press ? `1px 1px 0 0 ${C.ink}` : `6px 6px 0 0 ${C.ink}`, transform: press ? 'translate(5px, 5px)' : undefined}}>
              {revealed ? '✓' : t.reveal}
            </div>
          </div>
        </Pop>
      </div>
    </Split>
  );
};
