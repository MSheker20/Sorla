import {C, F, stamp} from '../../theme';
import {Pop, Split} from '../../ui';
import type {BaseText} from '../types';

export type DataText = BaseText & {eyebrow: string; title: string; file: string};

export const Data = ({t}: {t: DataText}) => (
  <Split eyebrow={t.eyebrow} title={t.title}>
    <Pop delay={4}>
      <div style={{...stamp(), display: 'flex', alignItems: 'center', gap: 36, padding: '48px 64px'}}>
        <svg width="120" height="140" viewBox="0 0 24 28" fill="none" stroke={C.ink} strokeWidth="1.6" strokeLinejoin="round">
          <path d="M3 2h12l6 6v18H3z" fill={C.paper2} />
          <path d="M15 2v6h6" />
          <path d="M8 17l3 3 5-6" stroke={C.accent} strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        <div style={{fontFamily: F.mono, fontWeight: 500, fontSize: 48, color: C.ink}}>{t.file}</div>
      </div>
    </Pop>
  </Split>
);
