import {F} from '../../theme';
import {Centered, Chip, Headline, Pop, Wordmark, useEnter, useVertical} from '../../ui';
import type {BaseText} from '../types';

export type OutroText = BaseText & {tagline: string; url: string; langs: string[]};

export const Outro = ({t}: {t: OutroText}) => {
  const word = useEnter(4);
  const v = useVertical();
  const langs = t.langs.map((l, i) => (
    <Pop key={l} delay={38 + i * 4}>
      <Chip style={{fontSize: 40, padding: '16px 32px'}}>{l}</Chip>
    </Pop>
  ));
  return (
    <Centered>
      <Pop>
        <div style={{marginBottom: 20, opacity: word}}>
          <Wordmark size={170} />
        </div>
      </Pop>
      <Headline text={t.tagline} delay={12} size={80} align="center" />
      {/* Dikeyde URL tek başına, diller altta yan yana. */}
      <div style={{display: 'flex', flexDirection: v ? 'column' : 'row', alignItems: 'center', gap: 20, marginTop: 16}}>
        <Pop delay={30}>
          <Chip accent style={{fontFamily: F.mono, fontWeight: 500, fontSize: 40, padding: '16px 40px'}}>{t.url}</Chip>
        </Pop>
        {v ? <div style={{display: 'flex', gap: 20}}>{langs}</div> : langs}
      </div>
    </Centered>
  );
};
