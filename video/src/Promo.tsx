import {Audio} from '@remotion/media';
import {TransitionSeries, linearTiming} from '@remotion/transitions';
import {fade} from '@remotion/transitions/fade';
import {AbsoluteFill, Sequence, staticFile} from 'remotion';
import manifest from '../public/voice/manifest.json';
import {SCENES} from './scenes';
import type {Lang, SceneDef} from './scenes/types';
import './theme';

export const FPS = 30;
const TRANSITION = 12;
/** Ses sahneden biraz sonra başlar, bitince kısa bir nefes payı kalır. */
const VOICE_DELAY = 8;
const TAIL = 6;

type Voice = {seconds: number; file: string};
const voiceOf = (lang: Lang, id: string): Voice | undefined => (manifest as Record<Lang, Record<string, Voice>>)[lang][id];

export const sceneFrames = (s: SceneDef, lang: Lang) => {
  const v = voiceOf(lang, s.id);
  return v ? Math.ceil(v.seconds * FPS) + VOICE_DELAY + TAIL + TRANSITION : Math.ceil(s.text[lang].seconds * FPS);
};

export const totalFrames = (lang: Lang) => SCENES.reduce((sum, s) => sum + sceneFrames(s, lang), 0) - TRANSITION * (SCENES.length - 1);

export const Promo = ({lang}: {lang: Lang}) => (
  // lang: büyük harf dönüşümü Türkçe kurala uysun (şampiyon → ŞAMPİYON, şimşek → ŞİMŞEK).
  <AbsoluteFill lang={lang}>
  <TransitionSeries>
    {SCENES.map((s, i) => {
      const v = voiceOf(lang, s.id);
      return [
        i > 0 ? <TransitionSeries.Transition key={`${s.id}-t`} presentation={fade()} timing={linearTiming({durationInFrames: TRANSITION})} /> : null,
        <TransitionSeries.Sequence key={s.id} name={s.id} durationInFrames={sceneFrames(s, lang)}>
          <s.Component t={s.text[lang]} />
          {v ? (
            <Sequence from={VOICE_DELAY} name={`${s.id} ses`} layout="none">
              <Audio src={staticFile(v.file)} />
            </Sequence>
          ) : null}
        </TransitionSeries.Sequence>,
      ];
    })}
  </TransitionSeries>
  </AbsoluteFill>
);
