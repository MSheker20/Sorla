import {C, F} from '../../theme';
import {Chip, Pop, Split, TeamMark, useEnter} from '../../ui';
import type {BaseText} from '../types';

export type CompetitionText = BaseText & {eyebrow: string; title: string; sub: string; stages: string[]; tiebreak: string};

const COLUMNS = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  [1, 4, 5, 8, 10, 11],
  [4, 8, 11],
];

const Column = ({stage, teams, delay}: {stage: string; teams: number[]; delay: number}) => {
  const p = useEnter(delay);
  return (
    <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 24, opacity: p, transform: `translateX(${(1 - p) * 40}px)`}}>
      <div style={{fontFamily: F.mono, fontSize: 28, color: C.muted, textTransform: 'uppercase'}}>{stage}</div>
      <div style={{display: 'grid', gridTemplateColumns: teams.length > 6 ? 'repeat(2, 72px)' : '72px', gap: 16}}>
        {teams.map((team, i) => (
          <Pop key={team} delay={delay + i * 2}>
            <TeamMark i={team} size={72} />
          </Pop>
        ))}
      </div>
    </div>
  );
};

export const Competition = ({t}: {t: CompetitionText}) => (
  <Split eyebrow={t.eyebrow} title={t.title} sub={t.sub}>
    <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 48}}>
      <div style={{display: 'flex', alignItems: 'center', gap: 56}}>
        {COLUMNS.map((teams, i) => [
          i > 0 ? <Arrow key={`a${i}`} delay={8 + i * 26} /> : null,
          <Column key={t.stages[i]} stage={t.stages[i]} teams={teams} delay={8 + i * 28} />,
        ])}
      </div>
      <Pop delay={96}>
        <Chip accent>{t.tiebreak}</Chip>
      </Pop>
    </div>
  </Split>
);

const Arrow = ({delay}: {delay: number}) => {
  const p = useEnter(delay);
  return <div style={{width: 80 * p, height: 6, borderRadius: 3, background: C.ink, marginTop: 50}} />;
};
