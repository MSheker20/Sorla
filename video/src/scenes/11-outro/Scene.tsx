import {C, F} from '../../theme';
import {Centered, Chip, Headline, LogoMark, Pop, useEnter} from '../../ui';
import type {BaseText} from '../types';

export type OutroText = BaseText & {tagline: string; url: string; langs: string[]};

export const Outro = ({t}: {t: OutroText}) => {
  const word = useEnter(4);
  return (
    <Centered>
      <div style={{display: 'flex', alignItems: 'center', gap: 32}}>
        <Pop>
          <LogoMark size={150} />
        </Pop>
        <div style={{fontFamily: F.logo, fontWeight: 700, fontSize: 180, color: C.ink, opacity: word, filter: `blur(${(1 - word) * 10}px)`}}>Sorla</div>
      </div>
      <Headline text={t.tagline} delay={12} size={80} align="center" />
      <div style={{display: 'flex', gap: 20, marginTop: 16}}>
        <Pop delay={30}>
          <Chip accent style={{fontFamily: F.mono, fontWeight: 500, fontSize: 40, padding: '16px 40px'}}>{t.url}</Chip>
        </Pop>
        {t.langs.map((l, i) => (
          <Pop key={l} delay={38 + i * 4}>
            <Chip style={{fontSize: 40, padding: '16px 32px'}}>{l}</Chip>
          </Pop>
        ))}
      </div>
    </Centered>
  );
};
