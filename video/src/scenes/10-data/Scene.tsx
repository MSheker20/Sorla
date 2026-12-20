import {C, F, stamp} from '../../theme';
import {Chip, Pop, Split, useEnter} from '../../ui';
import type {BaseText} from '../types';

export type DataText = BaseText & {eyebrow: string; title: string; cols: string[]; rows: string[][]; files: string[]};

const Row = ({cells, delay, head = false}: {cells: string[]; delay: number; head?: boolean}) => {
  const p = useEnter(delay);
  return (
    <div style={{display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', opacity: p, transform: `translateX(${(1 - p) * 30}px)`, background: head ? C.paper2 : C.paper, borderBottom: `2px solid ${C.line}`}}>
      {cells.map((c, i) => (
        <div key={i} style={{padding: '18px 22px', fontFamily: head ? F.mono : F.sans, fontWeight: head ? 500 : 600, fontSize: head ? 24 : 32, color: head ? C.muted : C.ink, borderLeft: i ? `2px solid ${C.line}` : undefined}}>{c}</div>
      ))}
    </div>
  );
};

export const Data = ({t}: {t: DataText}) => (
  <Split eyebrow={t.eyebrow} title={t.title}>
    <div style={{display: 'flex', flexDirection: 'column', gap: 44, alignItems: 'center'}}>
      <Pop delay={4}>
        <div style={{...stamp(), width: 820, overflow: 'hidden', padding: 0}}>
          <Row cells={t.cols} delay={6} head />
          {t.rows.map((r, i) => <Row key={i} cells={r} delay={14 + i * 8} />)}
        </div>
      </Pop>
      <div style={{display: 'flex', gap: 18}}>
        {t.files.map((f, i) => (
          <Pop key={f} delay={52 + i * 8}>
            <Chip accent={i === 2} style={{fontFamily: F.mono, fontWeight: 500}}>{f}</Chip>
          </Pop>
        ))}
      </div>
    </div>
  </Split>
);
