import {interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {Centered, Headline, TeamMark, Wordmark, useEnter} from '../../ui';
import type {BaseText} from '../types';

export type IntroText = BaseText & {tagline: string};

const ORBIT = [0, 3, 6, 9, 12, 15, 2, 7];

const Orbiter = ({team, k}: {team: number; k: number}) => {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const p = useEnter(10 + k * 2, 14);
  const a = (k / ORBIT.length) * Math.PI * 2 + frame * 0.006;
  return (
    <div style={{position: 'absolute', left: width / 2 + Math.cos(a) * width * 0.4 - 40, top: height / 2 + Math.sin(a) * height * 0.37 - 40, opacity: p, transform: `scale(${p}) rotate(${frame * (k % 2 ? 0.4 : -0.4)}deg)`}}>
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
      <div style={{marginBottom: 24, opacity: word, transform: `scale(${interpolate(logo, [0, 1], [0.7, 1])}) rotate(${interpolate(logo, [0, 1], [-6, 0])}deg)`, filter: `blur(${(1 - word) * 10}px)`}}>
        <Wordmark size={220} />
      </div>
      <Headline text={t.tagline} delay={18} size={88} align="center" />
    </Centered>
  );
};
