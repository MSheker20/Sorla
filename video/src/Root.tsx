import {Composition} from 'remotion';
import {FPS, Promo, totalFrames} from './Promo';

export const RemotionRoot = () => (
  <>
    <Composition id="Sorla-TR" component={Promo} durationInFrames={totalFrames('tr')} fps={FPS} width={1920} height={1080} defaultProps={{lang: 'tr' as const}} />
    <Composition id="Sorla-EN" component={Promo} durationInFrames={totalFrames('en')} fps={FPS} width={1920} height={1080} defaultProps={{lang: 'en' as const}} />
  </>
);
