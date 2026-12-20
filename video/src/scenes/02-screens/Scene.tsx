import {C, F, optColor, stamp} from '../../theme';
import {Pop, Split} from '../../ui';
import type {BaseText} from '../types';

export type ScreensText = BaseText & {eyebrow: string; title: string; screens: {name: string; desc: string}[]};

/** Her ekran için küçük, soyut bir arayüz çizimi. */
const Glyph = ({i}: {i: number}) => {
  const bar = (w: string, c: string = C.line) => <div style={{height: 14, width: w, borderRadius: 7, background: c}} />;
  return (
    <div style={{height: 150, borderRadius: 8, background: C.paper2, border: `2px solid ${C.ink}`, padding: 18, display: 'flex', flexDirection: 'column', gap: 12, justifyContent: 'center'}}>
      {i === 0 ? [bar('80%', C.ink), bar('60%'), bar('70%')] : null}
      {i === 1 ? (
        <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10}}>
          {[0, 1, 2, 3].map((o) => <div key={o} style={{height: 46, borderRadius: 6, background: optColor(o)}} />)}
        </div>
      ) : null}
      {i === 2 ? [bar('50%', C.accent), bar('90%'), bar('40%')] : null}
      {i === 3 ? (
        <div style={{display: 'flex', gap: 10, justifyContent: 'center'}}>
          {[0, 1, 2, 3].map((o) => <div key={o} style={{width: 40, height: 90, borderRadius: 6, background: optColor(o)}} />)}
        </div>
      ) : null}
    </div>
  );
};

export const Screens = ({t}: {t: ScreensText}) => (
  <Split eyebrow={t.eyebrow} title={t.title}>
    <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 44, width: 860}}>
      {t.screens.map((s, i) => (
        <Pop key={s.name} delay={10 + i * 7}>
          <div style={{...stamp(), padding: 28, display: 'flex', flexDirection: 'column', gap: 18}}>
            <Glyph i={i} />
            <div style={{fontFamily: F.sans, fontWeight: 800, fontSize: 44, color: C.ink}}>{s.name}</div>
            <div style={{fontFamily: F.sans, fontSize: 30, color: C.muted, marginTop: -10}}>{s.desc}</div>
          </div>
        </Pop>
      ))}
    </div>
  </Split>
);
