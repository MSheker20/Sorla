import {Audio, Video} from '@remotion/media';
import {Sequence, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {C, F} from '../../theme';
import {Chip, Pop, Split} from '../../ui';
import type {BaseText, Lang} from '../types';

/** `themes` sırası STYLES ile aynıdır; `lang` hangi dildeki ekran kaydının oynayacağını seçer. */
export type ThemesText = BaseText & {lang: Lang; eyebrow: string; title: string; sub: string; themes: string[]; soundLabel: string};

/** Kayıtlar gerçek display ekranındandır: scripts/capture-themes.mjs. */
const STYLES = ['minimal', 'chalk', 'cyberpunk', 'arcade', 'studio', 'space'];
/** İlk tema, sahne geçişinin ortasında başlar. */
const START = 6;

export const Themes = ({t}: {t: ThemesText}) => {
  const frame = useCurrentFrame();
  const {durationInFrames} = useVideoConfig();
  const from = (i: number) => START + Math.round((i * (durationInFrames - START)) / STYLES.length);
  const k = Math.max(0, STYLES.filter((_, i) => frame >= from(i)).length - 1);
  return (
    <Split eyebrow={t.eyebrow} title={t.title} sub={t.sub}>
      <div style={{display: 'flex', flexDirection: 'column', gap: 40, alignItems: 'center'}}>
        <Pop delay={4}>
          <div style={{position: 'relative', width: 860, height: 484, borderRadius: 16, overflow: 'hidden', border: `3px solid ${C.ink}`, boxShadow: `10px 10px 0 0 ${C.ink}`, background: C.ink}}>
            {STYLES.map((style, i) => (
              <Sequence key={style} from={i === 0 ? 0 : from(i)} durationInFrames={from(i + 1) - (i === 0 ? 0 : from(i))} name={style}>
                <Video src={staticFile(`themes/${t.lang}/${style}.mp4`)} muted style={{width: '100%', height: '100%'}} />
              </Sequence>
            ))}
          </div>
        </Pop>
        {STYLES.map((style, i) => (
          // Temanın kendi "soru açıldı" sesi, seslendirmenin altında; bir sonraki temada kesilmez.
          <Sequence key={style} from={from(i)} layout="none" name={`${style} sesi`}>
            <Audio src={staticFile(`themes/sound/${style}.mp3`)} volume={0.35} />
          </Sequence>
        ))}
        <div style={{display: 'flex', flexWrap: 'wrap', gap: 18, justifyContent: 'center', width: 860}}>
          {t.themes.map((name, i) => (
            <Chip key={name} accent={i === k}>{name}</Chip>
          ))}
        </div>
        <Equalizer label={t.soundLabel} />
      </div>
    </Split>
  );
};

const Equalizer = ({label}: {label: string}) => {
  const frame = useCurrentFrame();
  return (
    <div style={{display: 'flex', alignItems: 'flex-end', gap: 6, height: 56}}>
      {[0, 1, 2, 3, 4].map((b) => (
        <div key={b} style={{width: 10, borderRadius: 5, background: C.accent, height: 14 + Math.abs(Math.sin(frame * 0.25 + b * 1.3)) * 42}} />
      ))}
      <span style={{fontFamily: F.sans, fontWeight: 700, fontSize: 30, color: C.ink, marginLeft: 12, alignSelf: 'center'}}>{label}</span>
    </div>
  );
};
