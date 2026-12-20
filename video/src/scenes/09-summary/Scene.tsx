import {interpolate} from 'remotion';
import {C, F, stamp} from '../../theme';
import {Chip, Pop, Split, TeamMark, useEnter} from '../../ui';
import type {BaseText} from '../types';

export type SummaryText = BaseText & {
  eyebrow: string;
  title: string;
  stats: {label: string; value: string}[];
  card: {rank: string; team: string; score: string; share: string};
};

const CARD_AT = 96;

export const Summary = ({t}: {t: SummaryText}) => {
  const card = useEnter(CARD_AT, 16);
  return (
    <Split eyebrow={t.eyebrow} title={t.title}>
      <div style={{position: 'relative', width: 900, height: 720}}>
        <div style={{display: 'flex', flexDirection: 'column', gap: 28, width: 600}}>
          {t.stats.map((s, i) => (
            <Pop key={s.label} delay={8 + i * 22}>
              <div style={{...stamp(6), padding: '24px 32px', display: 'flex', flexDirection: 'column', gap: 6}}>
                <div style={{fontFamily: F.mono, fontSize: 26, color: C.accent, textTransform: 'uppercase', letterSpacing: '0.06em'}}>{s.label}</div>
                <div style={{fontFamily: F.sans, fontWeight: 800, fontSize: 52, color: C.ink}}>{s.value}</div>
              </div>
            </Pop>
          ))}
        </div>
        <div style={{position: 'absolute', right: 0, top: 120, opacity: card, transform: `translateY(${(1 - card) * 200}px) rotate(${interpolate(card, [0, 1], [-14, 6])}deg)`}}>
          <div style={{...stamp(10), width: 340, padding: 32, background: C.ink, color: C.paper, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18}}>
            <TeamMark i={4} size={110} />
            <div style={{fontFamily: F.sans, fontWeight: 900, fontSize: 96, lineHeight: 1}}>{t.card.rank}</div>
            <div style={{fontFamily: F.sans, fontWeight: 800, fontSize: 44}}>{t.card.team}</div>
            <div style={{fontFamily: F.mono, fontSize: 28, opacity: 0.8}}>{t.card.score}</div>
            <Chip accent style={{fontSize: 26, padding: '8px 22px'}}>{t.card.share}</Chip>
          </div>
        </div>
      </div>
    </Split>
  );
};
