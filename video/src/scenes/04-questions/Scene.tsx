import {C, F, stamp} from '../../theme';
import {Chip, OptionKey, Pop, Split} from '../../ui';
import type {BaseText} from '../types';

export type QuestionsText = BaseText & {eyebrow: string; title: string; question: string; options: string[]; types: string[]; media: string};

export const Questions = ({t}: {t: QuestionsText}) => (
  <Split eyebrow={t.eyebrow} title={t.title}>
    <div style={{position: 'relative', width: 900, height: 760}}>
      <Pop delay={6} style={{position: 'absolute', left: 0, top: 40}}>
        <div style={{...stamp(), width: 760, padding: 36, display: 'flex', flexDirection: 'column', gap: 28}}>
          <div style={{fontFamily: F.sans, fontWeight: 800, fontSize: 46, lineHeight: 1.15, color: C.ink}}>{t.question}</div>
          <div style={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18}}>
            {t.options.map((o, i) => (
              <Pop key={o} delay={14 + i * 4}>
                <OptionKey i={i} size={84} label={o} />
              </Pop>
            ))}
          </div>
          <div style={{fontFamily: F.mono, fontSize: 26, color: C.muted}}>{t.media}</div>
        </div>
      </Pop>
      <Pop delay={34} style={{position: 'absolute', right: 0, top: 230}}>
        <div style={{width: 260, height: 480, borderRadius: 40, border: `4px solid ${C.ink}`, background: C.paper2, boxShadow: `8px 8px 0 0 ${C.ink}`, padding: 24, display: 'grid', gridTemplateRows: 'repeat(4, 1fr)', gap: 14}}>
          {[0, 1, 2, 3].map((i) => <OptionKey key={i} i={i} size={90} style={{height: '100%'}} />)}
        </div>
      </Pop>
      <div style={{position: 'absolute', left: 0, bottom: 0, display: 'flex', gap: 18}}>
        {t.types.map((ty, i) => (
          <Pop key={ty} delay={48 + i * 5}>
            <Chip accent={i === 0}>{ty}</Chip>
          </Pop>
        ))}
      </div>
    </div>
  </Split>
);
