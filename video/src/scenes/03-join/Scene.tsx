import {interpolate, useCurrentFrame} from 'remotion';
import {C, F, stamp} from '../../theme';
import {Pop, Split, TeamMark} from '../../ui';
import type {BaseText} from '../types';

export type JoinText = BaseText & {eyebrow: string; title: string; sub: string; pin: string; pinLabel: string; teamsLabel: string};

const MARKS = 40;

export const Join = ({t}: {t: JoinText}) => {
  const frame = useCurrentFrame();
  const typed = Math.max(0, Math.min(t.pin.length, Math.floor((frame - 12) / 4)));
  const count = Math.round(interpolate(frame, [40, 130], [0, 100], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}));
  return (
    <Split eyebrow={t.eyebrow} title={t.title} sub={t.sub}>
      <div style={{display: 'flex', flexDirection: 'column', gap: 48, alignItems: 'center'}}>
        <Pop delay={6}>
          <div style={{...stamp(), padding: '28px 48px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12}}>
            <div style={{fontFamily: F.mono, fontSize: 28, color: C.muted, textTransform: 'uppercase', letterSpacing: '0.08em'}}>{t.pinLabel}</div>
            <div style={{display: 'flex', gap: 14}}>
              {t.pin.split('').map((d, i) => (
                <div key={i} style={{width: 92, height: 120, borderRadius: 10, border: `3px solid ${i < typed ? C.ink : C.line}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: F.sans, fontWeight: 800, fontSize: 80, color: C.ink, marginLeft: i === 3 ? 22 : 0}}>
                  {i < typed ? d : ''}
                </div>
              ))}
            </div>
          </div>
        </Pop>
        <div style={{display: 'grid', gridTemplateColumns: 'repeat(10, 64px)', gap: 18}}>
          {Array.from({length: MARKS}, (_, i) => (
            <Pop key={i} delay={40 + i * 2}>
              <TeamMark i={i} size={64} />
            </Pop>
          ))}
        </div>
        <div style={{fontFamily: F.sans, fontWeight: 800, fontSize: 64, color: C.ink}}>
          {count} <span style={{color: C.muted, fontWeight: 600, fontSize: 40}}>{t.teamsLabel}</span>
        </div>
      </div>
    </Split>
  );
};
