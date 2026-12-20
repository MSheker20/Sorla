import {Composition, Folder} from 'remotion';
import {FPS, Promo, totalFrames} from './Promo';

export const RemotionRoot = () => (
  <>
    <Folder name="Ana">
      <Composition id="Sorla-TR" component={Promo} durationInFrames={totalFrames('tr', 'main')} fps={FPS} width={1920} height={1080} defaultProps={{lang: 'tr' as const, cut: 'main' as const}} />
      <Composition id="Sorla-EN" component={Promo} durationInFrames={totalFrames('en', 'main')} fps={FPS} width={1920} height={1080} defaultProps={{lang: 'en' as const, cut: 'main' as const}} />
    </Folder>
    <Folder name="Ayrinti">
      <Composition id="Sorla-TR-Ayrinti" component={Promo} durationInFrames={totalFrames('tr', 'full')} fps={FPS} width={1920} height={1080} defaultProps={{lang: 'tr' as const, cut: 'full' as const}} />
      <Composition id="Sorla-EN-Ayrinti" component={Promo} durationInFrames={totalFrames('en', 'full')} fps={FPS} width={1920} height={1080} defaultProps={{lang: 'en' as const, cut: 'full' as const}} />
    </Folder>
  </>
);
