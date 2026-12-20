import {interpolate, useCurrentFrame} from 'remotion';
import {C, F} from '../../theme';
import {Centered, Headline, LogoMark, TeamMark, useEnter} from '../../ui';
import type {BaseText} from '../types';

export type IntroText = BaseText & {tagline: string};

const ORBIT = [0, 3, 6, 9, 12, 15, 2, 7];

const Orbiter = ({team, k}: {team: number; k: number}) => {
  const frame = useCurrentFrame();
  const p = useEnter(10 + k * 2, 14);
  const a = (k / ORBIT.length) * Math.PI * 2 + frame * 0.006;
  return (
    <div style={{position: 'absolute', left: 960 + Math.cos(a) * 760 - 40, top: 540 + Math.sin(a) * 400 - 40, opacity: p, transform: `scale(${p}) rotate(${frame * (k % 2 ? 0.4 : -0.4)}deg)`}}>
      <TeamMark i={team} size={80} />
    </div>
  );
};

export const Intro = ({t}: {t: IntroText}) => {
  const logo = useEnter(0, 12);
  const word = useEnter(6);
  return (
    <Centered>
      {ORBIT.map((team, k) => <Orbiter key={team} team={team} k={k} />)}
      <div style={{display: 'flex', alignItems: 'center', gap: 40}}>
        <div style={{transform: `scale(${logo}) rotate(${interpolate(logo, [0, 1], [-30, 0])}deg)`}}>
          <LogoMark size={200} />
        </div>
        <div style={{fontFamily: F.logo, fontWeight: 700, fontSize: 240, color: C.ink, letterSpacing: '-0.02em', opacity: word, transform: `translateX(${(1 - word) * -40}px)`, filter: `blur(${(1 - word) * 10}px)`}}>Sorla</div>
      </div>
      <Headline text={t.tagline} delay={18} size={88} align="center" />
    </Centered>
  );
};
